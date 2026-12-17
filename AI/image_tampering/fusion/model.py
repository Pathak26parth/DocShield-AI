"""Dependency-light inference for the exported learned fusion model."""

from __future__ import annotations

import json
import math
from functools import lru_cache
from typing import Any

from image_tampering.fusion.learning_config import (
    FUSION_CONTRIBUTOR_LIMIT,
    FUSION_LOGIT_CLAMP,
)
from image_tampering.fusion.model_features import FEATURE_NAMES, DETECTOR_FEATURE_KEYS
from image_tampering.calibration.loader import load_detector_calibration, load_fusion_calibration


@lru_cache(maxsize=1)
def load_fusion_model() -> dict[str, Any] | None:
    """Read the small JSON artifact once per process; sklearn is not required."""
    try:
        model = load_fusion_calibration()
        if model.get("calibration_status") != "calibrated" or model.get("dataset_kind") not in {"real", "mixed"}:
            return None
        thresholds = model.get("outcome_thresholds")
        if not isinstance(thresholds, dict):
            return None
        suspicious = float(thresholds["suspicious"])
        tampered = float(thresholds["tampered"])
        if not all(math.isfinite(value) for value in (suspicious, tampered)) or not 0 <= suspicious <= tampered:
            return None
        if model.get("feature_names") != list(FEATURE_NAMES):
            return None
        return model
    except (OSError, json.JSONDecodeError, KeyError, TypeError, ValueError):
        return None


def _sigmoid(value: float) -> float:
    if value >= 0:
        return 1.0 / (1.0 + math.exp(-min(value, FUSION_LOGIT_CLAMP)))
    exp_value = math.exp(max(value, -FUSION_LOGIT_CLAMP))
    return exp_value / (1.0 + exp_value)


def _raw_score(model: dict[str, Any], features: dict[str, float]) -> float:
    values = [float(features.get(name, 0.0)) for name in model["feature_names"]]
    base = model["base_model"]
    if base["kind"] == "linear":
        return float(base["intercept"]) + sum(c * x for c, x in zip(base["coefficients"], values))
    score = float(base["initial_logit"])
    for tree in base["trees"]:
        node = 0
        while tree["children_left"][node] >= 0:
            feature_idx = tree["feature"][node]
            branch = tree["children_left"] if values[feature_idx] <= tree["threshold"][node] else tree["children_right"]
            node = branch[node]
        score += float(base["learning_rate"]) * float(tree["leaf_values"][node])
    return score


def predict_fusion_model(features: dict[str, float]) -> dict[str, Any] | None:
    """Predict calibrated tampering probability and ranked feature evidence."""
    model = load_fusion_model()
    if model is None:
        return None
    raw_score = _raw_score(model, features)
    calibration = model["calibration"]
    probability = _sigmoid(float(calibration["coefficient"]) * raw_score + float(calibration["intercept"]))

    base = model["base_model"]
    if base["kind"] == "linear":
        influences = [c * float(features.get(name, 0.0)) for name, c in zip(model["feature_names"], base["coefficients"])]
    else:
        influences = [float(importance) * abs(float(features.get(name, 0.0))) for name, importance in zip(model["feature_names"], base["feature_importances"])]
    by_signal: dict[str, float] = {}
    for name, influence in zip(model["feature_names"], influences):
        detector = next((key for key in DETECTOR_FEATURE_KEYS if name.startswith(f"{key}_")), None)
        if detector:
            signal = detector
        elif name.startswith("fused_"):
            signal = "spatial_corroboration"
        elif name.startswith("semantic_"):
            signal = "semantic_evidence"
        elif name.startswith("pdf_input_"):
            signal = "pdf_structure_context"
        elif name.startswith("format_") or name.startswith("log_image_") or name == "forensic_reliability":
            signal = "image_context"
        by_signal[signal] = by_signal.get(signal, 0.0) + float(influence)
    top = sorted(
        ((name, value) for name, value in by_signal.items() if value != 0.0),
        key=lambda item: abs(item[1]),
        reverse=True,
    )[:FUSION_CONTRIBUTOR_LIMIT]
    return {
        "probability": probability,
        "threshold": float(model["operating_threshold"]),
        "low_score_reference": float(model.get("low_score_reference_probability", 0.0)),
        "version": model["version"],
        "top_contributing_signals": [
            {"signal": name, "contribution": round(value, 6)} for name, value in top
        ],
    }


def warm_fusion_model() -> bool:
    """Load the model at FastAPI startup and report whether an artifact exists."""
    load_detector_calibration()
    load_fusion_calibration()
    return load_fusion_model() is not None
