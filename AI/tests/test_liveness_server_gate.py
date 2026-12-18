from pathlib import Path

from face.liveness import _load_liveness_calibration, verify_liveness_challenge


def test_liveness_calibration_is_explicitly_unavailable_without_labeled_sequences():
    calibration = _load_liveness_calibration()
    assert calibration.get("status") == "uncalibrated"
    assert calibration.get("thresholds") == {}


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
