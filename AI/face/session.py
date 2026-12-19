"""Versioned, single-claimant biometric pipeline. No per-person state survives a call."""
import base64
import hashlib
import io
import json
import logging
import math
import os
import threading
import time
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

from face import liveness as live
from face.verification import check_image_quality

ROOT = Path(__file__).resolve().parent
ENGINE = ROOT / "calibration/engine_v3.json"
LOCK = threading.Lock()
DURATION = 6
LIVE_VERSION = 'docshield-live-v4'
LIVE_SECONDS = 150
SAMPLE_PERIOD = 0.1
MAX_CLEAR_GAP = 0.45
MIN_CLEAR_FRAMES = 30
MIN_STAGE_FRAMES = 8
MAX_FRONTAL = 8
log = logging.getLogger("docshield.face")


def check_assets(config):
    pack = Path.home() / ".insightface/models/buffalo_s"
    for name in ("MiniFASNetV2.onnx", "face_landmarker.task", "det_500m.onnx", "w600k_mbf.onnx"):
        path = (pack if name.startswith(("det_", "w600")) else ROOT / "models") / name
        if name == "MiniFASNetV2.onnx":
            path = Path(os.environ.get("DOCSHIELD_LIVENESS_MODEL", path))
        if not path.is_file():
            raise ValueError(f"Missing model: {name}")
        if hashlib.sha256(path.read_bytes()).hexdigest() != config["weights"][name]:
            raise ValueError(f"Model integrity check failed: {name}")


@lru_cache(maxsize=1)
def initialize():
    try:
        config = json.loads(ENGINE.read_text())
        check_assets(config)
        from face.service import get_service
        svc = get_service()
        if svc.detector.app is None or "recognition" not in svc.embedder.app.models:
            raise ValueError("SCRFD or ArcFace failed to initialize")
        if svc.embedder.model_name != "buffalo_s" or svc.detector.model_name != "buffalo_s":
            raise ValueError("The pinned InsightFace buffalo_s pack is required")
        pad = live._get_pad_session()
        if pad is None or list(pad.get_inputs()[0].shape[1:]) != [3, 80, 80]:
            raise ValueError("MiniFASNetV2 input incompatible")
        blank = np.zeros((320, 320, 3), dtype=np.uint8)
        svc.detector.detect(blank)
        svc.liveness_detector.extract_landmarks_and_pose(blank)
        if svc.embedder.app.models["recognition"].get_feat(blank).size != 512:
            raise ValueError("ArcFace output incompatible")
        if pad.run(None, {pad.get_inputs()[0].name: np.zeros((1, 3, 80, 80), np.float32)})[0].shape != (1, 3):
            raise ValueError("MiniFASNetV2 output incompatible")
        return svc, config, None
    except Exception as exc:
        log.error("Biometric initialization failed (%s)", type(exc).__name__)
        return None, {}, str(exc) if isinstance(exc, ValueError) else "Model initialization failed. Check weights and dependencies."


def valid_limits(limits):
    bounds = {"center_yaw_abs_max": 25, "minimum_yaw_transition_degrees": 48,
              "minimum_track_cosine": 1, "maximum_spoof_probability": 1}
    return isinstance(limits, dict) and all(
        type(limits.get(key)) in (float, int) and 0 < limits[key] < upper
        for key, upper in bounds.items()
    )


def readiness(streaming=False):
    svc, config, error = initialize()
    calibration = live._load_liveness_calibration()
    calibrated = live.liveness_calibrated(calibration)
    result = dict(calibrated=calibrated, version=LIVE_VERSION if streaming else config.get("version"), mode="unavailable",
                  calibration_version=calibration.get("version"), models_ready=svc is not None,
                  duration_seconds=LIVE_SECONDS if streaming else DURATION, face_model="buffalo_s" if svc else None)
    if error:
        return dict(result, calibrated=False, reason=error)
    model = calibration.get("model")
    expected = {"sha256": config["weights"]["MiniFASNetV2.onnx"],
                "real_class_index": 1, "input_size": 80, "crop_scale": 2.7}
    if (config.get("version") != "docshield-video-v3" or not calibration.get("version")
            or not isinstance(model, dict) or any(model.get(k) != v for k, v in expected.items())):
        return dict(result, calibrated=False, reason="Missing or incompatible liveness configuration.")
    if calibrated:
        limits = calibration["thresholds"]
        if (valid_limits(limits) and limits["maximum_screen_border_score"] <= 1
                and calibration.get("dataset")
                and calibration.get("engine") in (result["version"], LIVE_VERSION, config.get("version"))
                and all(type(limits.get(k)) in (float, int) and 0 < limits[k] < 1
                        for k in ("minimum_track_cosine", "match_cosine", "mismatch_cosine"))
                and limits["mismatch_cosine"] < limits["match_cosine"]):
            return dict(result, mode="ready")
        return dict(result, calibrated=False, reason="The validated profile must specify the engine, dataset and comparison thresholds.")
    if (calibration.get("status") == "uncalibrated" and calibration.get("thresholds") == {}
            and valid_limits(config.get("research"))):
        return dict(result, mode="research", reason="No validated calibration. Human review is mandatory.")
    return dict(result, reason="Invalid liveness calibration.")


def decode_image(data):
    if data.startswith(b"%PDF"):
        import pypdfium2 as pdf
        with pdf.PdfDocument(data) as document:
            page = document[0]
            scale = min(2.5, 2400 / max(page.get_size()))
            return cv2.cvtColor(np.array(page.render(scale=scale).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR)
    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > 24_000_000 or max(image.size) > 10000:
            raise ValueError("Image dimensions exceed the processing limit.")
        return cv2.cvtColor(np.array(ImageOps.exif_transpose(image).convert("RGB")), cv2.COLOR_RGB2BGR)


def eye_ratios(points, width, height):
    """Bilateral eye aspect ratios in pixel coordinates."""
    def distance(i, j):
        return math.hypot((points[i].x-points[j].x)*width, (points[i].y-points[j].y)*height)

    def ratio(a,b,c,d,e,f):
        return (distance(b,f)+distance(c,e))/(2*max(distance(a,d), 1e-6))

    return (ratio(33,160,158,133,153,144), ratio(362,385,387,263,373,380))


def quality(image, svc, document=False, preview=False, streaming=False):
    h, w = image.shape[:2]
    faces = svc.detector.detect(image, crop_faces=False)
    info = {"count": len(faces), "ok": False}
    if len(faces) != 1:
        info["reason"] = "No face detected." if not faces else "Multiple faces detected."
        return info, None
    face = faces[0]
    x, y, right, bottom = face.bbox
    info["box"] = [x / w, y / h, (right-x) / w, (bottom-y) / h]
    if min(x, y, w-right, h-bottom) < 0 or face.landmarks is None or not np.isfinite(face.landmarks).all():
        return dict(info, reason="Keep the entire face visible."), None
    metrics = check_image_quality(image, face, min_face_dim=40 if document else max(64, int(h*.22)),
                                  min_brightness=30, max_brightness=230)
    info.update(metrics.to_dict())
    # Only isolated motion blur in a recording is recoverable. Still check
    # landmark count, pose and obstruction on those frames before dropping them.
    if not metrics.is_valid and (document or preview or not metrics.blurred):
        return dict(info, reason=metrics.rejection_reason), None
    if not document:
        count, pose, points = svc.liveness_detector.extract_landmarks_and_pose(image)
        if count != 1 or not pose or not pose.has_3d_transform or not points:
            return dict(info, count=max(count, len(faces)), reason="Keep one unobstructed face visible."), None
        if streaming:
            if len(points) < 388 or abs(pose.face_center[0]-.5) > .23 or abs(pose.face_center[1]-.5) > .24:
                return dict(info, reason="Keep your face inside the guide."), None
            info["eyes"] = eye_ratios(points, w, h)
            if not np.isfinite(info["eyes"]).all():
                return dict(info, reason="Keep both eyes visible."), None
        info["yaw"] = float(pose.yaw)
        info["landmarks"] = [[float(p.x), float(p.y)] for p in (points[i] for i in (33, 263, 1, 61, 291))]
        if not np.isfinite(info["landmarks"]).all() or not np.isfinite([pose.yaw, pose.roll, pose.pitch]).all():
            return dict(count=1, ok=False, reason="Unreliable landmark measurements."), None
        if abs(pose.roll) > 22 or abs(pose.pitch) > 28 or abs(pose.yaw) > (12 if preview else 48):
            return dict(info, reason="Face the camera and keep your head level."), None
        if preview and (abs(pose.face_center[0]-.5) > .18 or abs(pose.face_center[1]-.5) > .22):
            return dict(info, reason="Center your face inside the guide."), None
        # Reject low-information patches around both eyes and the mouth.
        radius = max(4, (right-x)//10)
        for px, py in face.landmarks[[0, 1, 3, 4]].astype(int):
            part = image[max(0, py-radius):py+radius, max(0, px-radius):px+radius]
            if not part.size or cv2.cvtColor(part, cv2.COLOR_BGR2GRAY).std() < 5:
                return dict(info, reason="Keep the eyes and mouth visible in even lighting."), None
        if metrics.blurred:
            return dict(info, issue="MOTION_BLUR", reason=metrics.rejection_reason), None
    if document and preview:
        crop = svc.detector.crop_face(image, face.bbox, .16)
        crop = cv2.resize(crop, (160, max(1, min(240, round(160*crop.shape[0]/crop.shape[1])))))
        info["portrait"] = "data:image/jpeg;base64," + base64.b64encode(cv2.imencode(".jpg", crop)[1]).decode()
    return dict(info, ok=True), face


def normalize(vector):
    vector = np.asarray(vector).reshape(-1)
    norm = np.linalg.norm(vector)
    if vector.size != 512 or not np.isfinite(norm) or norm <= 0:
        raise ValueError("Invalid embedding")
    return vector / norm


def embedding(image, face, svc):
    from insightface.utils.face_align import norm_crop
    aligned = norm_crop(image, landmark=face.landmarks, image_size=112)
    return normalize(svc.embedder.app.models["recognition"].get_feat(aligned))


def motion_failure(stages, actions, limits):
    """Return the first missed instruction. None samples interrupt a hold."""
    if len(stages) != 3:
        return "CENTER"
    forward = [yaw for yaw in stages[0] if yaw is not None]
    if not forward:
        return "CENTER"
    center = float(np.median(forward))
    if abs(center) > limits["center_yaw_abs_max"]:
        return "CENTER"
    previous = center
    for action, group in zip(actions, stages):
        run = longest = 0
        for yaw in group:
            if yaw is None:
                run = 0
                continue
            if abs(yaw - previous) > 32:
                return "JUMP"
            previous = yaw
            # A left turn moves the nose to image right in the unmirrored WebM.
            direction = 1 if action == "TURN_LEFT" else -1
            good = (abs(yaw) <= limits["center_yaw_abs_max"] if action == "CENTER" else
                    direction * (yaw-center) >= limits["minimum_yaw_transition_degrees"])
            run = run + 1 if good else 0
            longest = max(longest, run)
        if longest < 3:
            return action
    return None


def validate_motion(stages, actions, limits):
    return motion_failure(stages, actions, limits) is None


def aggregate_frontal(candidates):
    # Rank only by capture quality, never by similarity to the document.
    selected = sorted(candidates, key=lambda c: c[0], reverse=True)[:MAX_FRONTAL]
    vectors = np.stack([vector for _, vector in selected])
    return normalize(vectors.mean(axis=0)), len(selected)


def adequate_coverage(stages, valid_times, end):
    if len(valid_times) < MIN_CLEAR_FRAMES:
        return False
    if max(np.diff([0., *valid_times, end])) > MAX_CLEAR_GAP:
        return False
    for group in stages:
        valid = sum(yaw is not None for yaw in group)
        if valid < MIN_STAGE_FRAMES or valid * 4 < len(group) * 3:
            return False
    return True


def analyze(document, path, actions):
    start = time.perf_counter()
    health = readiness()
    svc, config, _ = initialize()
    calibrated = health["mode"] == "ready"
    report = dict(engine=health["version"], calibration_version=health["calibration_version"],
                  calibrated=calibrated, face_model=health["face_model"], sampled_face_frames=0,
                  blurred_frames=0, passive="NOT_RUN", active="NOT_RUN",
                  continuity="NOT_RUN", comparison="NOT_RUN", liveness="INCONCLUSIVE",
                  outcome="MANUAL_REVIEW_REQUIRED", similarity=None)

    def finish(code, reason):
        report.update(reason_code=code, reason=reason, inference_ms=round((time.perf_counter()-start)*1000))
        return report

    if health["mode"] == "unavailable":
        report.update(liveness="UNAVAILABLE", outcome="VERIFICATION_UNAVAILABLE")
        return finish("MODEL_UNAVAILABLE", health["reason"])
    if actions not in (["CENTER", "TURN_LEFT", "TURN_RIGHT"], ["CENTER", "TURN_RIGHT", "TURN_LEFT"]):
        return finish("INVALID_SEQUENCE", "Request a new challenge.")
    calibration = live._load_liveness_calibration()
    limits = calibration["thresholds"] if calibrated else config["research"]
    image = decode_image(document)
    doc, portrait = quality(image, svc, document=True)
    report["doc_quality"] = doc
    if portrait is None:
        return finish("DOCUMENT_QUALITY", doc["reason"])
    video = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
    try:
        if not video.isOpened() or video.get(3)*video.get(4) > 1920*1080:
            return finish("VIDEO_DECODE_FAILED", "Record a valid webcam video up to 1080p.")
        stamps = []
        while len(stamps) <= 360 and video.grab():
            stamps.append(video.get(cv2.CAP_PROP_POS_MSEC)/1000)
    finally:
        video.release()
    if not MIN_CLEAR_FRAMES <= len(stamps) <= 360 or not np.isfinite(stamps).all():
        return finish("FRAME_COUNT", "Record the full challenge without pausing.")
    stamps = np.asarray(stamps) - stamps[0]
    if not DURATION - .45 <= stamps[-1] <= DURATION + .5 or np.max(np.diff(stamps)) > .35 or np.min(np.diff(stamps)) < 0:
        return finish("CAPTURE_DURATION_INVALID", "Keep the camera active for the full six seconds.")

    indices = set(np.searchsorted(stamps, np.arange(0, stamps[-1], SAMPLE_PERIOD)).tolist())
    stages = [[], [], []]
    frames, vectors, frontal, valid_times = [], [], [], []
    best_quality = -1
    last_blur = None
    video = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
    try:
        for index, stamp in enumerate(stamps):
            if not video.grab():
                return finish("VIDEO_DECODE_FAILED", "The camera recording was interrupted.")
            if index not in indices:
                continue
            ok, frame = video.retrieve()
            if not ok or live._capture_issue(frame, {}):
                return finish("CAMERA_OBSTRUCTED", "Keep the camera uncovered and use even lighting.")
            stage = min(2, int(stamp * 3 / DURATION))
            info, face = quality(frame, svc)
            if face is None and info.get("issue") == "MOTION_BLUR":
                report["blurred_frames"] += 1
                stages[stage].append(None)
                last_blur = info
                continue
            if face is None:
                report["live_quality"] = info
                return finish("CAPTURE_QUALITY", info["reason"])
            yaw = info["yaw"]
            # At low frame rates, nonadjacent samples cannot form a continuous hold.
            if valid_times and stamp - valid_times[-1] > .22 and stages[stage] and stages[stage][-1] is not None:
                stages[stage].append(None)
            stages[stage].append(yaw)
            valid_times.append(stamp)
            if "live_quality" not in report:
                report["live_quality"] = info
            score = live._presentation_attack_score(frame, face.bbox, calibration)
            if score is None or not math.isfinite(score):
                report.update(liveness="UNAVAILABLE", outcome="VERIFICATION_UNAVAILABLE")
                return finish("PAD_UNAVAILABLE", "The anti-spoofing model failed to score a frame.")
            frames.append(dict(yaw=yaw, cues=live._recapture_features(frame, face.bbox), score=score))
            report["sampled_face_frames"] = len(frames)
            vector = embedding(frame, face, svc)
            if vectors and min(float(vector @ vectors[0]), float(vector @ vectors[-1])) < limits["minimum_track_cosine"]:
                report["continuity"] = "INCONCLUSIVE"
                return finish("TRACK_LOST", "Face continuity was lost. Keep the same person in view.")
            vectors.append(vector)
            if stage == 0 and abs(yaw) <= limits["center_yaw_abs_max"]:
                rank = info["sharpness"] / (1 + (yaw / limits["center_yaw_abs_max"])**2)
                frontal.append((rank, vector))
                if rank > best_quality:
                    best_quality = rank
                    report["live_quality"] = info
    finally:
        video.release()
    if not adequate_coverage(stages, valid_times, stamps[-1]):
        if last_blur:
            report["live_quality"] = last_blur
            return finish("SUSTAINED_BLUR", "Too many blurred frames. Use brighter light, turn slowly and hold each pose.")
        return finish("FRAME_COUNT", "Too few clear frames during a prompt. Keep the camera steady for all three steps.")
    report["continuity"] = "CONSISTENT"
    cues = {key: float(np.median([f["cues"][key] for f in frames])) for key in frames[0]["cues"]}
    report["spoof_cues"] = cues
    report["spoof_score"] = float(np.percentile([f["score"] for f in frames], 90))
    report["challenge_actions"] = actions
    missed = motion_failure(stages, actions, limits)
    report["active"] = "INCOMPLETE" if missed else "COMPLETED"
    report["passive"] = "LIVE_CLASS" if report["spoof_score"] < limits["maximum_spoof_probability"] else "ATTACK_SIGNAL"
    if report["passive"] == "ATTACK_SIGNAL":
        if calibrated:
            report.update(outcome="SUSPECTED_SPOOF", liveness="SPOOF_DETECTED")
        return finish("PAD_SIGNAL", "Anti-spoofing flagged the capture. Review the presentation in person.")
    issue = live._presentation_issue(frames, {})
    if issue:
        return finish(*issue)
    if calibrated:
        for key, value in cues.items():
            if (key == "face_texture_variance" and value < limits["minimum_" + key]) or (
                    key != "face_texture_variance" and value > limits["maximum_" + key]):
                return finish("RECAPTURE_SIGNAL", "Possible display or print artifact. Review the capture.")
    if missed or len(frontal) < 3:
        hint = {"TURN_LEFT": "Turn to your left and hold until the next prompt or the end.",
                "TURN_RIGHT": "Turn to your right and hold until the next prompt or the end.",
                "JUMP": "Turn smoothly between prompts and keep the camera stationary."}
        return finish("CHALLENGE_NOT_COMPLETED", hint.get(missed, "Look straight ahead for the full first prompt."))
    # Only this branch ever compares with the document. Track vectors stay in this request.
    return compare_portraits(image, portrait, svc, frontal, report, limits, finish)


def compare_portraits(image, portrait, svc, frontal, report, limits, finish):
    calibrated = report["calibrated"]
    template, used = aggregate_frontal(frontal)
    score = float(np.clip(embedding(image, portrait, svc) @ template, -1, 1))
    report.update(similarity=score, comparison="INCONCLUSIVE", aggregate_frames=used)
    if not calibrated:
        return finish("PROVISIONAL_SCORE", "Motion and anti-spoofing checks passed in research mode. Buffalo S compared the portraits. Human review is required without validated thresholds.")
    report.update(liveness="LIVE", threshold=limits["match_cosine"], mismatch_threshold=limits["mismatch_cosine"])
    if score >= limits["match_cosine"]:
        report.update(comparison="MATCH", outcome="VERIFIED")
        return finish("VERIFIED", "Liveness and portrait comparison passed.")
    if score <= limits["mismatch_cosine"]:
        report.update(comparison="NO_MATCH", outcome="FACE_MISMATCH")
        return finish("FACE_MISMATCH", "Portrait mismatch requires human review.")
    return finish("UNCERTAIN_COMPARISON", "Similarity lies between the decision thresholds.")
