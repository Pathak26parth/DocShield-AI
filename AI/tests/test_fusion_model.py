import image_tampering.fusion.model as fusion_model
from image_tampering.fusion.model_features import FEATURE_NAMES


def test_fusion_inference_returns_probability_for_a_loaded_artifact(monkeypatch):
    artifact = {
        "version": "fixture-model",
        "feature_names": list(FEATURE_NAMES),
        "base_model": {
            "kind": "linear",
            "coefficients": [0.0] * len(FEATURE_NAMES),
            "intercept": 0.0,
        },
        "calibration": {"coefficient": 1.0, "intercept": 0.0},
        "operating_threshold": 0.8,
        "outcome_thresholds": {"suspicious": 0.6, "tampered": 0.8},
    }
    monkeypatch.setattr(fusion_model, "load_fusion_model", lambda: artifact)
    features = {name: 0.0 for name in FEATURE_NAMES}
    prediction = fusion_model.predict_fusion_model(features)
    assert prediction is not None
    assert prediction["version"] == "fixture-model"
    assert 0.0 <= prediction["probability"] <= 1.0
    assert 0.0 <= prediction["threshold"] <= 1.0
    assert isinstance(prediction["top_contributing_signals"], list)

