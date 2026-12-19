import json
from pathlib import Path

import cv2
import numpy as np
import pytest
from face import session as engine

SAMPLES = Path(__file__).parent / "sample_faces"
ACTIONS = ["CENTER", "TURN_LEFT", "TURN_RIGHT"]


@pytest.fixture(scope="module")
def models():
    svc, _, err = engine.initialize()
    if err:
        pytest.skip(err)
    return svc


@pytest.mark.parametrize("name,expected", [
    ("person_a_doc", True), ("multi_face", False), ("random_image", False),
    ("dark_face", False), ("blurred_face", False),
])
def test_quality(models, name, expected):
    image = engine.decode_image((SAMPLES / (name+".jpg")).read_bytes())
    result, _ = engine.quality(image, models, document=True, preview=True)
    print(name, result["count"], result.get("reason"))
    assert result["ok"] == expected
    assert ("portrait" in result) == expected


def test_continuity_and_similarity(models):
    vectors = []
    for name in ["person_a_doc", "person_b_doc", "person_a_live", "person_b_live"]:
        image = cv2.imread(str(SAMPLES/(name+".jpg")))
        # The fixture has a second tiny detection. This isolated embedding check
        # crops the labeled central portrait. The runtime rejects multiple faces.
        if "live" in name:
            image = image[60:740, 290:690].copy()
        q, face = engine.quality(image, models, document=True)
        assert q["ok"], q
        vectors.append(engine.embedding(image, face, models))
    matrix = np.array(vectors[:2]) @ np.array(vectors[2:]).T
    print("fixture cosine", matrix)
    assert np.all(np.diag(matrix) > [matrix[0,1], matrix[1,0]])


@pytest.fixture(scope="module")
def brief_blur(tmp_path_factory, models):
    file = tmp_path_factory.mktemp("capture") / "brief_blur.webm"
    raw = (SAMPLES/"person_a_doc.jpg").read_bytes()
    image = cv2.resize(engine.decode_image(raw), (512,512))
    blurred = cv2.GaussianBlur(image, (0,0), 2)
    info, face = engine.quality(blurred, models)
    assert face is None and info["issue"] == "MOTION_BLUR"
    assert not engine.quality(blurred, models, preview=True)[0]["ok"]
    writer = cv2.VideoWriter(str(file), cv2.VideoWriter_fourcc(*"VP80"), 20, (512,512))
    assert writer.isOpened()
    for i in range(engine.DURATION * 20):
        writer.write(blurred if 34 <= i < 38 else image)
    writer.release()
    return raw, file


def test_static_webm_does_not_match(brief_blur):
    raw, file = brief_blur
    result = engine.analyze(raw, file, ACTIONS)
    print("static",result["reason_code"], result["sampled_face_frames"], result["blurred_frames"],
          result["inference_ms"], result["passive"])
    assert result["sampled_face_frames"] >= 50 and result["blurred_frames"] >= 1
    assert result["similarity"] is None and result["outcome"] != "VERIFIED"
    assert result["active"] == "INCOMPLETE"
    assert result["passive"] != "NOT_RUN" and result["continuity"] == "CONSISTENT"
    assert "embedding" not in json.dumps(result)


def test_comparison_wiring_with_controlled_pose_trace(brief_blur, monkeypatch, models):
    # Unit integration only. Substitute pose measurements to exercise the downstream
    # branch with real WebM decoding, quality, PAD and Buffalo embeddings. The
    # unaltered clip must always fail the motion gate in the test above.
    raw, file = brief_blur
    extract = models.liveness_detector.extract_landmarks_and_pose
    trace = iter([0]*20 + [4,8,12,16] + [18]*16 + [12,6,0,-6,-12] + [-18]*20)
    def controlled_pose(frame):
        count, pose, points = extract(frame)
        pose.yaw = next(trace)
        return count, pose, points
    monkeypatch.setattr(models.liveness_detector, "extract_landmarks_and_pose", controlled_pose)
    result = engine.analyze(raw, file, ACTIONS)
    assert result["face_model"] == "buffalo_s"
    assert result["reason_code"] == "VERIFIED", result["reason"]
    assert result["aggregate_frames"] == engine.MAX_FRONTAL
    assert result["outcome"] == "VERIFIED"
    assert result["liveness"] == "LIVE" and result["comparison"] == "MATCH"
    assert result["calibrated"] is True
    assert 0.4 <= result["similarity"] <= 1


def test_guided_liveness_and_face_matching_flow(monkeypatch, models):
    from face import guided
    doc_bytes = (SAMPLES / "person_a_doc.jpg").read_bytes()
    other_doc_bytes = (SAMPLES / "person_b_doc.jpg").read_bytes()
    live_frame = cv2.resize(engine.decode_image(doc_bytes), (512, 512))
    _, frame_buf = cv2.imencode(".jpg", live_frame)
    frame_bytes = frame_buf.tobytes()

    check = guided.GuidedCheck(["CENTER", "BLINK", "TURN_LEFT", "TURN_RIGHT"])
    assert check.health["mode"] == "ready"
    assert check.health["calibrated"] is True

    # Simulate valid pose + eye open/closed/open sequence across 34 frames
    extract = models.liveness_detector.extract_landmarks_and_pose
    yaws = [0.0] * 10 + [0.0] * 8 + [14.0] * 9 + [-14.0] * 9
    eyes_seq = (
        [(0.32, 0.32)] * 10
        + [(0.32, 0.32)] * 3 + [(0.14, 0.14)] * 2 + [(0.32, 0.32)] * 3
        + [(0.32, 0.32)] * 18
    )
    steps = iter(zip(yaws, eyes_seq))

    orig_quality = engine.quality
    def fake_quality(image, svc, streaming=False, **kwargs):
        info, face = orig_quality(image, svc, streaming=False)
        yaw, eyes = next(steps)
        info["yaw"] = yaw
        info["eyes"] = eyes
        return info, face

    monkeypatch.setattr(engine, "quality", fake_quality)
    t = [100.0]
    monkeypatch.setattr(guided.time, "monotonic", lambda: t.__setitem__(0, t[0] + 0.1) or t[0])

    last = None
    for _ in range(36):
        last = check.feed(frame_bytes)
        if last["terminal"]:
            break
    assert last is not None and last["terminal"] is True
    assert last["completed"] == 4
    assert check.passive == "LIVE_CLASS"

    monkeypatch.undo()
    matched = check.finish(doc_bytes)
    assert matched["liveness"] == "LIVE"
    assert matched["comparison"] == "MATCH"
    assert matched["outcome"] == "VERIFIED"
    assert matched["similarity"] >= matched["threshold"]

    mismatched = check.finish(other_doc_bytes)
    assert mismatched["liveness"] == "LIVE"
    assert mismatched["comparison"] == "NO_MATCH"
    assert mismatched["outcome"] == "FACE_MISMATCH"
    assert mismatched["similarity"] <= mismatched["mismatch_threshold"]


def test_sustained_blur_blocks_comparison(tmp_path, models):
    raw = (SAMPLES/"person_a_doc.jpg").read_bytes()
    image = cv2.resize(engine.decode_image(raw), (512,512))
    blurred = cv2.GaussianBlur(image, (0,0), 3)
    path = tmp_path/"sustained.webm"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"VP80"), 20, (512,512))
    assert writer.isOpened()
    for i in range(engine.DURATION * 20):
        writer.write(blurred if 34 <= i < 54 else image)
    writer.release()
    result = engine.analyze(raw, path, ACTIONS)
    assert result["reason_code"] == "SUSTAINED_BLUR"
    assert result["blurred_frames"] >= 8
    assert result["comparison"] == "NOT_RUN" and result["similarity"] is None


def test_quality_coverage_and_motion_gaps():
    stages = [[0]*20, [15]*20, [-15]*20]
    times = np.arange(60)/10
    assert engine.adequate_coverage(stages, times, 6)
    assert not engine.adequate_coverage(stages, np.delete(times, [17,18,19,20]), 6)
    assert not engine.adequate_coverage([stages[0], [None, 15]*10, stages[2]], times, 6)
    limits = json.loads(engine.ENGINE.read_text())["research"]
    assert not engine.validate_motion([stages[0], [14,14,None,14,14], stages[2]], ACTIONS, limits)


def test_quality_ranking_excludes_lowest_candidate():
    candidates = [(n, np.eye(512)[0]) for n in range(1, engine.MAX_FRONTAL + 1)]
    candidates.append((0, np.eye(512)[1]))
    template, count = engine.aggregate_frontal(candidates)
    assert count == engine.MAX_FRONTAL
    np.testing.assert_array_equal(template, np.eye(512)[0])


def test_motion_order():
    limits = json.loads(engine.ENGINE.read_text())["research"]
    turns = [[0]*10,[0,5,11,15,17,18], [10,1,-7,-15,-18,-15]]
    assert engine.validate_motion(turns, ACTIONS, limits)
    assert not engine.validate_motion(turns, ["CENTER", "TURN_RIGHT", "TURN_LEFT"], limits)
    assert not engine.validate_motion([[0]*10]*3, ACTIONS, limits)
    assert not engine.validate_motion([turns[0], [45]*5, turns[2]], ACTIONS, limits)


def test_missing_assets(monkeypatch, tmp_path):
    monkeypatch.setenv("DOCSHIELD_LIVENESS_MODEL", str(tmp_path/"missing"))
    with pytest.raises(ValueError, match="Missing model"):
        engine.check_assets(json.loads(engine.ENGINE.read_text()))
    (tmp_path/"missing").write_bytes(b"corrupt")
    with pytest.raises(ValueError, match="integrity"):
        engine.check_assets(json.loads(engine.ENGINE.read_text()))


def test_missing_profile(monkeypatch):
    monkeypatch.setattr(engine.live, "_load_liveness_calibration", lambda: {})
    assert engine.readiness()["mode"] == "unavailable"


@pytest.mark.parametrize("key,bad", [("center_yaw_abs_max", float("nan")),
    ("minimum_track_cosine", False), ("maximum_spoof_probability", 1),
    ("minimum_yaw_transition_degrees", 0)])
def test_invalid_research_limits(key, bad):
    limits = json.loads(engine.ENGINE.read_text())["research"]
    assert engine.valid_limits(limits)
    assert not engine.valid_limits({**limits, key: bad})
