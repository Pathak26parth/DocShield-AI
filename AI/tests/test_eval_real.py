from types import SimpleNamespace

from image_tampering.forensic.fusion import fuse_signals_full
from image_tampering.schemas.forensic import ForensicSignal, Signals, SuspiciousRegion
from image_tampering.tools.eval_real import _fusion_score_without_detector, _threshold_at_target_fpr


def test_ablation_threshold_is_selected_from_validation_genuine_scores():
    scores = [0.1, 0.3, 0.8, 0.9]
    labels = [0, 0, 1, 1]

    assert _threshold_at_target_fpr(scores, labels, 0.02) == 0.8
    assert _threshold_at_target_fpr(scores, labels, 0.50) == 0.3
    assert _threshold_at_target_fpr(scores, [1, 1, 1, 1], 0.02) is None


def test_ablation_recomputes_fusion_without_detector_and_regions():
    region = SuspiciousRegion(
        x=100,
        y=100,
        width=100,
        height=100,
        score=0.95,
        severity="HIGH",
        source="splicing",
        reason="synthetic high-confidence patch",
    )
    signals = Signals(
        splicing=ForensicSignal(name="splicing", score=0.95, available=True, regions=[region]),
        image_width=500,
        image_height=500,
        image_format="PNG",
    )
    result = SimpleNamespace(signals=signals, regions=[region])
    full_score = fuse_signals_full(signals, [region]).evidence.overall_score

    without_score = _fusion_score_without_detector(result, "splicing")

    assert without_score < full_score
