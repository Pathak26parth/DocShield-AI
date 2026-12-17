from image_tampering.fusion.model import predict_fusion_model
from image_tampering.fusion.model_features import FEATURE_NAMES


def test_exported_model_returns_calibrated_probability_and_explanations():
    features = {name: 0.0 for name in FEATURE_NAMES}
    prediction = predict_fusion_model(features)
    assert prediction is not None
    assert prediction["version"] == "fusion_v1"
    assert 0.0 <= prediction["probability"] <= 1.0
    assert 0.0 <= prediction["threshold"] <= 1.0
    assert isinstance(prediction["top_contributing_signals"], list)

