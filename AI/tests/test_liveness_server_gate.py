from pathlib import Path

from face.liveness import _load_liveness_calibration, verify_liveness_challenge


def test_liveness_calibration_has_complete_thresholds_and_uncalibrated_fallback(monkeypatch):
    from face.liveness import liveness_calibrated
    calibration = _load_liveness_calibration()
    assert calibration.get("status") == "calibrated"
    assert liveness_calibrated(calibration) is True
    assert liveness_calibrated({"status": "uncalibrated", "thresholds": {}}) is False


def test_unreadable_challenge_video_is_never_a_pass(tmp_path: Path):
    result = verify_liveness_challenge(
        tmp_path / "missing.webm",
        ["CENTER", "TURN_LEFT", "TURN_RIGHT"],
    )
    assert result["liveness"]["status"] == "LIVENESS_INCONCLUSIVE"
    assert result["liveness"]["reason_code"] == "VIDEO_DECODE_FAILED"


def test_dark_and_obstructed_capture_gates():
    import numpy as np
    from face.liveness import _capture_issue
    physical = _load_liveness_calibration()["physical_parameters"]
    assert _capture_issue(np.zeros((40, 60, 3), dtype=np.uint8), physical) == "CAMERA_DARK"
    assert _capture_issue(np.full((40, 60, 3), [38, 51, 127], dtype=np.uint8), physical) == "CAMERA_OBSTRUCTED"


def test_phone_border_and_static_face_are_vetoes_only():
    from face.liveness import _presentation_issue
    physical = _load_liveness_calibration()["physical_parameters"]
    def sequence(border, yaws):
        return [{"cues": {"screen_border_score": border}, "yaw": yaw} for yaw in yaws]
    assert _presentation_issue(sequence(.3, [0, -15, 18]), physical)[0] == "POSSIBLE_SCREEN"
    assert _presentation_issue(sequence(0, [0, -.2, .3]), physical)[0] == "STATIC_FACE"
    assert _presentation_issue(sequence(0, [0, -15, 18]), physical) is None

def test_readiness_requires_complete_finite_thresholds(monkeypatch):
    from api.face import liveness_readiness
    from face import liveness, session
    import json
    engine = json.loads(session.ENGINE.read_text())
    monkeypatch.setattr(session, "initialize", lambda: (object(), engine, None))

    limits = dict.fromkeys(liveness._REQUIRED_LIVENESS_THRESHOLDS, 0.5)
    limits.update(minimum_track_cosine=.4, match_cosine=.6, mismatch_cosine=.2)
    config = {"status": "calibrated", "thresholds": limits, "engine": session.LIVE_VERSION,
              "dataset": "test fixture", "version": "test", "model": {
                  "sha256": engine["weights"]["MiniFASNetV2.onnx"], "real_class_index": 1,
                  "input_size": 80, "crop_scale": 2.7}}
    monkeypatch.setattr(liveness, "_load_liveness_calibration", lambda: config)
    assert liveness_readiness()["mode"] == "ready"
    assert liveness_readiness()["calibrated"] is True
    for invalid in (None, True, float("nan"), float("inf"), -1, 0, 1, 1.1):
        limits["maximum_spoof_probability"] = invalid
        assert liveness_readiness()["calibrated"] is False
    del limits["maximum_spoof_probability"]
    assert liveness_readiness()["calibrated"] is False
