"""Four-state tampering outcome selection with an explicitly uncalibrated fallback."""

from __future__ import annotations

import math
from typing import Any

from image_tampering.calibration.loader import load_fusion_calibration


def _field(value: Any, name: str, default: Any = None) -> Any:
    return value.get(name, default) if isinstance(value, dict) else getattr(value, name, default)


def classify_tampering_outcome(
    fusion: Any,
    forensic_status: str,
    semantic_signal_count: int = 0,
) -> tuple[str, str]:
    """Return outcome and provenance. Uncalibrated legacy HIGH is review only."""
    if str(forensic_status or "").upper() == "UNRELIABLE":
        return "INCONCLUSIVE", "quality_fallback"
    if int(semantic_signal_count or 0) > 0:
        return "SUSPICIOUS", "semantic_fallback"

    calibration = load_fusion_calibration()
    evidence = _field(fusion, "evidence")
    probability = _field(evidence, "model_probability")
    thresholds = calibration.get("outcome_thresholds")
    if (
        calibration.get("calibration_status") == "calibrated"
        and calibration.get("dataset_kind") in {"real", "mixed"}
        and isinstance(thresholds, dict)
        and probability is not None
    ):
        try:
            suspicious = float(thresholds["suspicious"])
            tampered = float(thresholds["tampered"])
            probability = float(probability)
        except (KeyError, TypeError, ValueError):
            suspicious = tampered = probability = math.nan
        if all(math.isfinite(value) for value in (suspicious, tampered, probability)) and 0 <= suspicious <= tampered and 0 <= probability <= 1:
            if probability >= tampered:
                return "TAMPERED", f"calibrated_fusion:{calibration.get('version', 'unknown')}"
            if probability >= suspicious:
                return "SUSPICIOUS", f"calibrated_fusion:{calibration.get('version', 'unknown')}"
            return "GENUINE", f"calibrated_fusion:{calibration.get('version', 'unknown')}"

    risk_level = str(
        _field(fusion, "risk_level")
        or _field(evidence, "overall_level")
        or "LOW"
    ).upper()
    if risk_level in {"MEDIUM", "HIGH", "CRITICAL"}:
        return "SUSPICIOUS", "hand_rule_fallback"
    return "GENUINE", "hand_rule_fallback"
