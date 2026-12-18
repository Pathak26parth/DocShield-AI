"""Versioned tampering calibration configuration loaded once per process."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

CALIBRATION_DIR = Path(__file__).resolve().parent
DETECTOR_CALIBRATION_PATH = CALIBRATION_DIR / "detectors_v1.json"
FUSION_CALIBRATION_PATH = CALIBRATION_DIR / "fusion_v1.json"


@lru_cache(maxsize=1)
def load_detector_calibration() -> dict[str, Any]:
    """Load detector roles/thresholds once; missing or invalid files are uncalibrated."""
    try:
        payload = json.loads(DETECTOR_CALIBRATION_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, TypeError):
        return {"version": "unavailable", "status": "uncalibrated", "detectors": {}}
    if not isinstance(payload, dict) or not isinstance(payload.get("detectors"), dict):
        return {"version": "unavailable", "status": "uncalibrated", "detectors": {}}
    return payload


@lru_cache(maxsize=1)
def load_fusion_calibration() -> dict[str, Any]:
    """Load the learned fusion artifact and operating points once per process."""
    try:
        payload = json.loads(FUSION_CALIBRATION_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, TypeError):
        return {"version": "unavailable", "calibration_status": "uncalibrated"}
    return payload if isinstance(payload, dict) else {"version": "unavailable", "calibration_status": "uncalibrated"}


def informational_only_detectors() -> frozenset[str]:
    calibration = load_detector_calibration()
    return frozenset(
        name
        for name, config in calibration.get("detectors", {}).items()
        if isinstance(config, dict) and config.get("role") == "informational_only"
    )


def supporting_only_detectors() -> frozenset[str]:
    calibration = load_detector_calibration()
    return frozenset(
        name
        for name, config in calibration.get("detectors", {}).items()
        if isinstance(config, dict) and config.get("role") == "supporting_only"
    )
