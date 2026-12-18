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
