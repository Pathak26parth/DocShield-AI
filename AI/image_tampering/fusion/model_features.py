"""Stable, portable feature extraction shared by training and inference."""

from __future__ import annotations

import math
from typing import Any

from image_tampering.fusion.learning_config import (
    FUSION_FEATURE_REGION_COUNT_CAP,
    FUSION_FEATURE_SEMANTIC_COUNT_CAP,
    FUSION_FEATURE_LOG_DIM_NORMALIZER,
)
from image_tampering.calibration.loader import informational_only_detectors

DETECTOR_FEATURE_KEYS = (
    "ela", "noise", "copy_move", "metadata", "stamp", "splicing",
    "content_alteration", "text_tampering", "double_jpeg",
    "photo_replacement", "recapture", "pdf_forensics",
)
REGION_STRENGTHS = ("STRONG", "MODERATE", "WEAK", "NONE")
IMAGE_FORMATS = ("JPEG", "PNG", "WEBP", "PDF", "OTHER")
PDF_INPUT_CLASSES = ("digital_pdf", "scanned_pdf", "mixed_pdf", "unknown_pdf")

FEATURE_NAMES = tuple(
    name
    for key in DETECTOR_FEATURE_KEYS
    for name in (f"{key}_score", f"{key}_region_count", f"{key}_max_region_score")
) + tuple(f"fused_{strength.lower()}_count" for strength in REGION_STRENGTHS) + (
    "max_region_score", "log_image_width", "log_image_height", "forensic_reliability",
    "semantic_signal_count", "semantic_high_signal_count",
) + tuple(f"format_{fmt.lower()}" for fmt in IMAGE_FORMATS)
FEATURE_NAMES = FEATURE_NAMES + tuple(f"pdf_input_{name.removesuffix('_pdf')}" for name in PDF_INPUT_CLASSES)


def _field(value: Any, key: str, default: Any = None) -> Any:
    return value.get(key, default) if isinstance(value, dict) else getattr(value, key, default)


def extract_feature_vector(
    signals: Any,
    fused_regions: list[Any] | None,
    image_width: int,
    image_height: int,
    image_format: str,
    forensic_reliability: float,
    semantic_signal_count: int = 0,
    semantic_high_signal_count: int = 0,
) -> dict[str, float]:
    """Return a fixed-name numeric vector from forensic evidence and context."""
    out: dict[str, float] = {}
    raw_region_scores: list[float] = []
    info_only = informational_only_detectors()
    for key in DETECTOR_FEATURE_KEYS:
        signal = _field(signals, key)
        informational = key in info_only
        available = bool(_field(signal, "available", False)) and not informational
        score = _field(signal, "score") if available else None
        regions = (_field(signal, "regions", []) or []) if not informational else []
        region_scores = [float(_field(region, "score", 0.0) or 0.0) for region in regions]
        raw_region_scores.extend(region_scores)
        out[f"{key}_score"] = float(score or 0.0)
        out[f"{key}_region_count"] = min(len(regions), int(FUSION_FEATURE_REGION_COUNT_CAP)) / FUSION_FEATURE_REGION_COUNT_CAP
        out[f"{key}_max_region_score"] = max(region_scores, default=0.0)

    fused = fused_regions or []
    for strength in REGION_STRENGTHS:
        count = sum(str(_field(region, "evidence_strength", "")).upper() == strength for region in fused)
        out[f"fused_{strength.lower()}_count"] = min(count, int(FUSION_FEATURE_REGION_COUNT_CAP)) / FUSION_FEATURE_REGION_COUNT_CAP
    out["max_region_score"] = max(raw_region_scores, default=0.0)
    out["log_image_width"] = math.log1p(max(0, int(image_width))) / FUSION_FEATURE_LOG_DIM_NORMALIZER
    out["log_image_height"] = math.log1p(max(0, int(image_height))) / FUSION_FEATURE_LOG_DIM_NORMALIZER
    out["forensic_reliability"] = min(1.0, max(0.0, float(forensic_reliability)))
    out["semantic_signal_count"] = min(max(0, int(semantic_signal_count)), int(FUSION_FEATURE_SEMANTIC_COUNT_CAP)) / FUSION_FEATURE_SEMANTIC_COUNT_CAP
    out["semantic_high_signal_count"] = min(max(0, int(semantic_high_signal_count)), int(FUSION_FEATURE_SEMANTIC_COUNT_CAP)) / FUSION_FEATURE_SEMANTIC_COUNT_CAP
    normalized_format = str(image_format or "OTHER").upper()
    if normalized_format in {"JPG", "JPE"}:
        normalized_format = "JPEG"
    if normalized_format not in IMAGE_FORMATS:
        normalized_format = "OTHER"
    for fmt in IMAGE_FORMATS:
        out[f"format_{fmt.lower()}"] = float(normalized_format == fmt)
    pdf_class = str(_field(signals, "pdf_input_class", "unknown_pdf") or "unknown_pdf").lower()
    if normalized_format != "PDF" or pdf_class not in PDF_INPUT_CLASSES:
        pdf_class = ""
    for class_name in PDF_INPUT_CLASSES:
        out[f"pdf_input_{class_name.removesuffix('_pdf')}"] = float(pdf_class == class_name)
    return {name: out.get(name, 0.0) for name in FEATURE_NAMES}
