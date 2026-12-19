"""Server-side guided checks. No camera images leave the current frame call."""
import hashlib
import threading
import time

import numpy as np

from face import session as engine
from face import liveness as live

ORDERS = (["CENTER", "BLINK", "TURN_LEFT", "TURN_RIGHT"],
          ["CENTER", "BLINK", "TURN_RIGHT", "TURN_LEFT"])


class Prompts:
    """Progress requires measured poses and an open–closed–open eye transition."""
    def __init__(self, actions, limits):
        if actions not in ORDERS:
            raise ValueError("Invalid prompts")
        self.actions = actions
        self.limits = limits
        self.index = 0
        self.center = 0
        self.baseline = None
        self.interrupt()

    def interrupt(self):
        self.hold = []
        self.closed_at = None
        self.open_count = 0
        self.reopened = 0

    def update(self, now, yaw, eyes, valid_count):
        action = self.actions[self.index]
        eyes = np.asarray(eyes)
        centered = abs(yaw) <= self.limits["center_yaw_abs_max"]
        if action == "BLINK":
            if not centered:
                self.interrupt()
                return False, "Face forward to blink."
            ratio = eyes / self.baseline
            if self.closed_at is None:
                if np.all(ratio >= .8):
                    self.open_count += 1
                elif self.open_count >= 2 and np.all(ratio <= .63):
                    self.closed_at = now
                    return True, "Open both eyes."
                return False, "Blink slowly with both eyes."
            if now - self.closed_at > 1.5:
                self.interrupt()
                return False, "Open your eyes, then blink again."
            self.reopened = self.reopened + 1 if np.all(ratio >= .8) else 0
            if self.reopened >= 2:
                self.index += 1
                self.interrupt()
                return True, "Blink detected."
            return True, "Open both eyes."

        if action == "CENTER":
            good = centered and np.all(eyes > .13)
            hint = "Look straight ahead with both eyes open."
        else:
            direction = 1 if action == "TURN_LEFT" else -1
            good = direction * (yaw - self.center) >= self.limits["minimum_yaw_transition_degrees"]
            hint = "Turn a little more to your " + ("left." if direction == 1 else "right.")
        if not good:
            self.interrupt()
            return False, hint
        self.hold.append((now, yaw, eyes))
        if len(self.hold) < 8 or now - self.hold[0][0] < .55 or (self.index == 3 and valid_count < 30):
            return True, "Hold this position."
        if action == "CENTER":
            self.center = float(np.median([item[1] for item in self.hold]))
            self.baseline = np.median([item[2] for item in self.hold], axis=0)
        self.index += 1
        self.interrupt()
        return True, "Position confirmed."


class GuidedCheck:
    def __init__(self, actions):
        self.health = engine.readiness(streaming=True)
        self.svc, config, _ = engine.initialize()
        if self.health["mode"] == "unavailable":
            raise RuntimeError("Models unavailable")
        self.calibration = live._load_liveness_calibration()
        self.limits = self.calibration["thresholds"] if self.health["calibrated"] else config["research"]
        self.actions = actions
        self.started = time.monotonic()
        self.inference = 0
        self.reset()

    def reset(self):
        self.prompts = Prompts(self.actions, self.limits)
        self.frames = []
        self.frontal = []
        self.anchor = self.previous = self.last = self.last_yaw = None
        self.best = None
        self.blurred = 0
        self.digest = hashlib.sha256()
        self.terminal = False
        self.passive = "NOT_RUN"

    def feedback(self, good, hint):
        return dict(correct=bool(good), hint=hint, completed=self.prompts.index,
                    terminal=self.terminal, frames=len(self.frames))

    def feed(self, data):
        now = time.monotonic()
        if self.terminal or now - self.started >= engine.LIVE_SECONDS:
            raise ValueError("Session closed")
        if self.last is not None and now - self.last > engine.MAX_CLEAR_GAP:
            self.reset()
        frame = engine.decode_image(data)
        if max(frame.shape[:2]) > 1280 or not data.startswith(b"\xff\xd8"):
            raise ValueError("Invalid camera sample")
        if live._capture_issue(frame, {}):
            self.reset()
            return self.feedback(False, "Uncover the camera and use even lighting.")
        info, face = engine.quality(frame, self.svc, streaming=True)
        if face is None:
            if info.get("issue") == "MOTION_BLUR" and self.frames:
                self.blurred += 1
                self.prompts.interrupt()
                return self.feedback(False, "Move slowly and hold still.")
            self.reset()
            return self.feedback(False, info["reason"])
        yaw = info["yaw"]
        if self.last_yaw is not None and abs(yaw - self.last_yaw) > 32:
            self.reset()
            return self.feedback(False, "Turn smoothly. Start again facing forward.")
        vector = engine.embedding(frame, face, self.svc)
        if self.anchor is None:
            self.anchor = vector
        elif min(float(vector @ self.anchor), float(vector @ self.previous)) < self.limits["minimum_track_cosine"]:
            self.reset()
            return self.feedback(False, "Face continuity lost. Start again with one person.")
        score = live._presentation_attack_score(frame, face.bbox, self.calibration)
        if score is None or not np.isfinite(score):
            raise RuntimeError("PAD unavailable")
        self.previous, self.last, self.last_yaw = vector, now, yaw
        self.digest.update(hashlib.sha256(data).digest())
        self.frames.append(dict(yaw=yaw, score=score, cues=live._recapture_features(frame, face.bbox)))
        stage = self.prompts.index
        correct, hint = self.prompts.update(now, yaw, info["eyes"], len(self.frames))
        if stage == 0:
            if correct:
                rank = info["sharpness"] / (1 + (yaw/self.limits["center_yaw_abs_max"])**2)
                self.frontal.append((rank, vector))
                if self.best is None or rank > self.best[0]:
                    self.best = (rank, info)
            else:
                self.frontal.clear()
                self.best = None
        if self.prompts.index == len(self.actions):
            return self.check_presentation()
        return self.feedback(correct, hint)

    def check_presentation(self):
        self.spoof_score = float(np.percentile([f["score"] for f in self.frames], 90))
        issue = live._presentation_issue(self.frames, {})
        if self.blurred * 3 > len(self.frames) or len(self.frontal) < 3:
            self.reset()
            return self.feedback(False, "Too much blur. Face forward and move slowly.")
        if issue:
            self.reset()
            return self.feedback(False, issue[1])
        if self.health["calibrated"]:
            for key in self.frames[0]["cues"]:
                value = np.median([f["cues"][key] for f in self.frames])
                if (key == "face_texture_variance" and value < self.limits["minimum_" + key]) or (
                        key != "face_texture_variance" and value > self.limits["maximum_" + key]):
                    self.reset()
                    return self.feedback(False, "Possible print or display. Face the camera directly.")
        if self.spoof_score >= self.limits["maximum_spoof_probability"]:
            if not self.health["calibrated"]:
                self.reset()
                return self.feedback(False, "Passive check inconclusive. Use even light and start again.")
            self.passive = "ATTACK_SIGNAL"
            self.terminal = True
            return self.feedback(False, "Presentation requires human review.")
        self.passive = "LIVE_CLASS"
        self.terminal = True
        return self.feedback(True, "All prompts complete. Checking the document.")

    def finish(self, document):
        if not self.terminal:
            raise ValueError("Incomplete session")
        report = dict(engine=self.health["version"], face_model=self.health["face_model"],
                      calibration_version=self.health["calibration_version"], calibrated=self.health["calibrated"],
                      active="COMPLETED", passive=self.passive, spoof_score=self.spoof_score,
                      challenge_actions=self.actions, continuity="CONSISTENT", live_quality=self.best[1],
                      sampled_face_frames=len(self.frames), blurred_frames=self.blurred,
                      liveness="INCONCLUSIVE", comparison="NOT_RUN", similarity=None,
                      outcome="MANUAL_REVIEW_REQUIRED")
        start = time.monotonic()

        def finish(code, reason):
            report.update(reason_code=code, reason=reason,
                          inference_ms=round((self.inference + time.monotonic() - start) * 1000))
            return report

        if self.passive != "LIVE_CLASS":
            report.update(liveness="SPOOF_DETECTED", outcome="SUSPECTED_SPOOF")
            return finish("PAD_SIGNAL", "Presentation attack signal. Request human review.")
        image = engine.decode_image(document)
        doc, portrait = engine.quality(image, self.svc, document=True)
        report["doc_quality"] = doc
        if portrait is None:
            return finish("DOCUMENT_QUALITY", doc["reason"])
        return engine.compare_portraits(image, portrait, self.svc, self.frontal, report, self.limits, finish)


# One worker for the local demo. A private Node-generated key never reaches the browser.
_sessions = {}


def discard(key):
    with engine.LOCK:
        state = _sessions.pop(key, None)
        if state:
            state[1].cancel()


def sample(key, actions, data):
    with engine.LOCK:
        if key not in _sessions:
            if len(_sessions) >= 16:
                raise RuntimeError("Busy")
            check = GuidedCheck(actions)
            timer = threading.Timer(engine.LIVE_SECONDS + 15, discard, args=(key,))
            timer.daemon = True
            _sessions[key] = (check, timer)
            timer.start()
        check = _sessions[key][0]
        start = time.monotonic()
        result = check.feed(data)
        check.inference += time.monotonic() - start
        if check.terminal:
            result["digest"] = check.digest.hexdigest()
        return result


def finish(key, document):
    with engine.LOCK:
        check, timer = _sessions.pop(key)
        timer.cancel()
        return check.finish(document)
