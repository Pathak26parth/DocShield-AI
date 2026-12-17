import numpy as np
import csv
import json

from image_tampering.calibration.loader import (
    informational_only_detectors,
    load_detector_calibration,
)
from image_tampering.calibration.outcomes import classify_tampering_outcome
from image_tampering.fusion.model import load_fusion_model
from image_tampering.tools.train_fusion import _operating_threshold, train as train_fusion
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


def test_learned_fusion_features_separate_pdf_input_classes():
    digital = extract_feature_vector(Signals(pdf_input_class="digital_pdf"), [], 800, 1100, "PDF", 1.0)
    scanned = extract_feature_vector(Signals(pdf_input_class="scanned_pdf"), [], 800, 1100, "PDF", 0.8)
    image = extract_feature_vector(Signals(), [], 800, 1100, "PNG", 1.0)

    assert digital["pdf_input_digital"] == 1.0
    assert scanned["pdf_input_scanned"] == 1.0
    assert image["pdf_input_digital"] == 0.0
    assert image["pdf_input_unknown"] == 0.0


def test_uncalibrated_pipeline_never_calls_high_hand_rule_tampered():
    assert classify_tampering_outcome({"risk_level": "CRITICAL"}, "RELIABLE")[0] == "SUSPICIOUS"
    assert classify_tampering_outcome({"risk_level": "LOW"}, "RELIABLE")[0] == "GENUINE"
    assert classify_tampering_outcome({"risk_level": "HIGH"}, "UNRELIABLE")[0] == "INCONCLUSIVE"
    assert classify_tampering_outcome({"risk_level": "LOW"}, "RELIABLE", 1)[0] == "SUSPICIOUS"


def test_synthetic_artifact_cannot_activate_calibrated_outcome(monkeypatch):
    import image_tampering.calibration.outcomes as outcomes

    monkeypatch.setattr(outcomes, "load_fusion_calibration", lambda: {
        "version": "synthetic-test",
        "calibration_status": "calibrated",
        "dataset_kind": "synthetic",
        "outcome_thresholds": {"suspicious": 0.2, "tampered": 0.8},
    })
    outcome, source = outcomes.classify_tampering_outcome(
        {"risk_level": "LOW", "evidence": {"model_probability": 0.99}}, "RELIABLE"
    )
    assert outcome == "GENUINE"
    assert source == "hand_rule_fallback"


def test_operating_threshold_uses_requested_genuine_fpr():
    probabilities = np.asarray([0.1, 0.3, 0.8, 0.9])
    labels = np.asarray([0, 0, 1, 1])
    assert _operating_threshold(probabilities, labels, 0.02) == 0.8
    assert _operating_threshold(probabilities, labels, 0.50) == 0.3
    assert _operating_threshold(probabilities, labels[:0], 0.02) is None


def test_synthetic_only_training_exports_no_active_cutoffs(tmp_path):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    rows = []
    predictions = {}
    for split, sources in (("train", ("train_a", "train_b", "train_c")), ("val", ("val_a", "val_b"))):
        for source in sources:
            for label in (0, 1):
                name = f"{source}_{label}.png"
                rows.append({
                    "file": name,
                    "source_doc": source,
                    "is_tampered": str(label),
                    "split": split,
                    "dataset_kind": "synthetic",
                })
                predictions[name] = {"features": {"synthetic_signal": float(label)}}
    with (data_dir / "labels.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    predictions_path = tmp_path / "predictions.json"
    predictions_path.write_text(json.dumps(predictions), encoding="utf-8")

    model = train_fusion(data_dir, predictions_path, tmp_path / "fusion.json")

    assert model["calibration_status"] == "uncalibrated"
    assert model["dataset_kind"] == "synthetic"
    assert model["outcome_thresholds"] == {"suspicious": None, "tampered": None}
    assert model["training"]["synthetic_sample_weight"] == 0.2
