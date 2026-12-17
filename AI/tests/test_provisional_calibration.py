from image_tampering.calibration.loader import (
    informational_only_detectors,
    load_detector_calibration,
)
from image_tampering.calibration.outcomes import classify_tampering_outcome
from image_tampering.fusion.model import load_fusion_model
from image_tampering.fusion.model_features import extract_feature_vector
from image_tampering.fusion.normalizer import normalize_signal
from image_tampering.fusion.region_fusion import build_fused_regions
from image_tampering.schemas.forensic import ForensicSignal, Signals, SuspiciousRegion


def test_synthetic_only_fusion_model_is_not_loaded_as_calibrated():
    assert load_detector_calibration()["status"] == "provisional_synthetic_ablation"
    assert load_fusion_model() is None


def test_provisional_information_only_detector_does_not_enter_fusion_score():
    assert "content_alteration" in informational_only_detectors()
    signal = ForensicSignal(name="content_alteration", score=0.97, available=True)
    normalized = normalize_signal(signal, "content_alteration")
    assert normalized["available"] is True
    assert normalized["informational_only"] is True
    assert normalized["normalized_score"] is None


def test_information_only_region_cannot_supply_fusion_corroboration():
    region = SuspiciousRegion(
        x=100, y=100, width=120, height=60, score=0.97,
        severity="HIGH", source="content_alteration", reason="synthetic smoke false positive",
    )
    fused = build_fused_regions([region], {"content_alteration": [region]})
    assert len(fused) == 1
    assert fused[0].supporting_signals == []
    assert fused[0].evidence_strength != "STRONG"


def test_information_only_detector_is_removed_from_learned_features():
    signals = Signals(content_alteration=ForensicSignal(
        name="content_alteration", score=0.97, available=True,
        regions=[SuspiciousRegion(
            x=100, y=100, width=120, height=60, score=0.97,
            severity="HIGH", source="content_alteration", reason="synthetic smoke false positive",
        )],
    ))
    features = extract_feature_vector(signals, [], 800, 600, "PNG", 1.0)
    assert features["content_alteration_score"] == 0
    assert features["content_alteration_region_count"] == 0


def test_uncalibrated_pipeline_never_calls_high_hand_rule_tampered():
    assert classify_tampering_outcome({"risk_level": "CRITICAL"}, "RELIABLE")[0] == "SUSPICIOUS"
    assert classify_tampering_outcome({"risk_level": "LOW"}, "RELIABLE")[0] == "GENUINE"
    assert classify_tampering_outcome({"risk_level": "HIGH"}, "UNRELIABLE")[0] == "INCONCLUSIVE"
    assert classify_tampering_outcome({"risk_level": "LOW"}, "RELIABLE", 1)[0] == "SUSPICIOUS"
