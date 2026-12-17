"""Versioned tampering calibration configuration loaded once per process."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

CALIBRATION_DIR = Path(__file__).resolve().parent
DETECTOR_CALIBRATION_PATH = CALIBRATION_DIR / "detectors_v1.json"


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


def informational_only_detectors() -> frozenset[str]:
    calibration = load_detector_calibration()
    return frozenset(
        name
        for name, config in calibration.get("detectors", {}).items()
        if isinstance(config, dict) and config.get("role") == "informational_only"
    )
