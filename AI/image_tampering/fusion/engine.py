"""
Phase 8 — Evidence Fusion Engine: Main Orchestrator
====================================================
`fuse(signals, localised_regions)` is the single public entry point.

It:
  1. Normalises all detector scores to 0-100.
  2. Attributes detector signals to each Phase-7 localised region via IoU.
  3. Computes the region bonus score from spatially-corroborated evidence.
  4. Combines detector scores + region bonus using weighted fusion.
  5. Detects evidence conflicts.
  6. Generates human-readable explanations.
  7. Returns a FusionEvidence object.

NOTE: This module NEVER touches Phases 1-7 code; it only reads their outputs.
"""

from __future__ import annotations
import logging
from typing import Optional

from image_tampering.schemas.forensic import (
    Signals,
    SuspiciousRegion,
    FusionEvidence,
)
from image_tampering.fusion.normalizer   import normalize_all_signals
from image_tampering.fusion.region_fusion import build_fused_regions
from image_tampering.fusion.score_fusion  import (
    compute_region_bonus_score,
    compute_overall_score,
    risk_level_from_score,
    detect_conflict,
    escalation_reasons,
    compute_safety_escalation_score,
)
from image_tampering.fusion.explanation_engine import generate_explanations
from image_tampering.fusion.config import (
    WEIGHTS,
    REGION_IOU_THRESHOLD,
    NON_TAMPERING_SIGNAL_KEYS,
    ATTACK_SIGNAL_KEYS,
    MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH,
    SINGLE_SIGNAL_ESCALATION_THRESHOLD,
    MODERATE_SIGNAL_THRESHOLD,
    TAMPERING_EVIDENCE_KEYS,
    STAMP_SINGLE_SIGNAL_ESCALATION_THRESHOLD,
    STAMP_SINGLE_SIGNAL_ESCALATION_SCORE,
)
from image_tampering.fusion.model_features import extract_feature_vector
from image_tampering.fusion.model import predict_fusion_model
from image_tampering.calibration.loader import supporting_only_detectors
from image_tampering.fusion.learning_config import (
    FUSION_HIGH_SCORE,
    FUSION_MULTI_STRONG_SIGNAL_COUNT,
    FUSION_MULTI_STRONG_SIGNAL_THRESHOLD,
    FUSION_MULTI_STRONG_SIGNAL_FLOOR,
    FUSION_MODEL_EVIDENCE_GATE_THRESHOLD,
    FUSION_PROBABILITY_MAX,
    FUSION_PROBABILITY_MIN,
    FUSION_SCORE_MAX,
    FUSION_LOW_SCORE_MAX,
    FUSION_LOW_SCORE_REFERENCE_SCORE,
    FUSION_NUMERIC_EPSILON,
    FUSION_MEDIUM_SCORE,
    FUSION_SEMANTIC_HIGH_SCORE_FLOOR,
    FUSION_SEMANTIC_MEDIUM_SCORE_FLOOR,
    FUSION_STRONG_REGION_SCORE_FLOOR,
)

logger = logging.getLogger(__name__)


def fuse(
    signals: Signals,
    localised_regions: list[SuspiciousRegion],
    iou_threshold: float = REGION_IOU_THRESHOLD,
    weights: dict[str, float] = WEIGHTS,
    page: int = 1,
) -> FusionEvidence:
    """
    Run the full Phase 8 Evidence Fusion pipeline.

    Parameters
    ----------
    signals            Phase-7 Signals container with all detector outputs.
    localised_regions  Phase-7 merged suspicious regions.
    iou_threshold      IoU threshold for region → detector attribution (default from config).
    weights            Detector weights dict (default from config).
    page               Page number for output (1 for single-image inputs).

    Returns
    -------
    FusionEvidence with overall score, fused regions, and explanations.
    """
    logger.info("[PHASE 8] Evidence Fusion Started")

    # Some detector outputs are useful for context but are too common on
    # benign scans/re-encoded uploads to independently escalate tampering.
    # Keep their role in versioned calibration so it can be changed without
    # deleting or rewriting detector code.
    supporting_only = supporting_only_detectors()
    active_attack_keys = tuple(key for key in ATTACK_SIGNAL_KEYS if key not in supporting_only)
    active_evidence_keys = tuple(key for key in TAMPERING_EVIDENCE_KEYS if key not in supporting_only)

    # ── Step 1: Normalise detector scores ────────────────────────────────────
    normalised_map, available, unavailable = normalize_all_signals(signals)

    normalised_scores: dict[str, Optional[int]] = {
        key: info.get("normalized_score")
        for key, info in normalised_map.items()
    }

    for key in available:
        s = normalised_scores[key]
        logger.info("[%s] Normalised score: %s", key.upper(), s)
    for key in unavailable:
        logger.info("[%s] UNAVAILABLE", key.upper())

    # ── Step 2: Build raw signal-region map for IoU attribution ──────────────
    raw_signal_regions_map: dict[str, list[SuspiciousRegion]] = {}
    _detector_attrs = {
        "ela":                signals.ela,
        "noise":              signals.noise,
        "copy_move":          signals.copy_move,
        "splicing":           signals.splicing,
        "content_alteration": getattr(signals, "content_alteration", None),
        "text_tampering":     getattr(signals, "text_tampering", None),
        "stamp":              signals.stamp,
        "metadata":           signals.metadata,
        "double_jpeg":        getattr(signals, "double_jpeg", None),
        "photo_replacement":  getattr(signals, "photo_replacement", None),
        "recapture":          getattr(signals, "recapture", None),
        "pdf_forensics":     getattr(signals, "pdf_forensics", None),
    }
    for key, sig in _detector_attrs.items():
        if sig and sig.available and sig.regions:
            raw_signal_regions_map[key] = sig.regions

    # ── Step 3: Attribute regions & build FusedRegion list ───────────────────
    logger.info("[REGION FUSION] Attributing signals to %d localised regions…",
                len(localised_regions))

    fused_regions = build_fused_regions(
        localised_regions,
        raw_signal_regions_map,
        iou_threshold=iou_threshold,
        page=page,
    )

    for fr in fused_regions:
        logger.info(
            "[%s] Signals: %s | Strength: %s | Severity: %s",
            fr.region_id,
            "+".join(fr.supporting_signals) or "none",
            fr.evidence_strength,
            fr.severity,
        )

    # ── Step 4: Region bonus score ────────────────────────────────────────────
    region_bonus = compute_region_bonus_score(fused_regions)
    logger.info("[REGION BONUS] Score: %d", region_bonus)

    # ── Step 5: Weighted overall score ────────────────────────────────────────
    scoring_scores = {key: value for key, value in normalised_scores.items() if key not in NON_TAMPERING_SIGNAL_KEYS}
    scoring_weights = {key: value for key, value in weights.items() if key not in NON_TAMPERING_SIGNAL_KEYS}
    handwritten_score = compute_overall_score(scoring_scores, region_bonus, scoring_weights, fused_regions=fused_regions)
    feature_vector = extract_feature_vector(
        signals,
        fused_regions,
        signals.image_width,
        signals.image_height,
        signals.image_format,
        signals.forensic_reliability,
        signals.semantic_signal_count,
        signals.semantic_high_signal_count,
    )
    model_prediction = predict_fusion_model(feature_vector)
    explanations = []
    if model_prediction is None:
        overall_score = handwritten_score
    else:
        probability = float(model_prediction["probability"])
        threshold = float(model_prediction["threshold"])
        if threshold <= FUSION_PROBABILITY_MIN:
            model_score = FUSION_MEDIUM_SCORE if probability >= threshold else 0
        elif threshold >= FUSION_PROBABILITY_MAX:
            model_score = FUSION_MEDIUM_SCORE if probability >= threshold else int(round(probability * FUSION_MEDIUM_SCORE / threshold))
        elif probability < threshold:
            low_reference = float(model_prediction["low_score_reference"])
            if probability <= low_reference or threshold <= low_reference:
                model_score = int(round(probability * FUSION_LOW_SCORE_REFERENCE_SCORE / max(low_reference, FUSION_NUMERIC_EPSILON)))
            else:
                model_score = FUSION_LOW_SCORE_REFERENCE_SCORE + int(round(
                    (probability - low_reference) * (FUSION_LOW_SCORE_MAX - FUSION_LOW_SCORE_REFERENCE_SCORE)
                    / (threshold - low_reference)
                ))
        else:
            model_score = FUSION_MEDIUM_SCORE + int(round((probability - threshold) * (FUSION_SCORE_MAX - FUSION_MEDIUM_SCORE) / (FUSION_PROBABILITY_MAX - threshold)))

        safety_floor = 0
        has_tampering_evidence = any(
            (scoring_scores.get(key) or 0) >= FUSION_MODEL_EVIDENCE_GATE_THRESHOLD
            for key in active_evidence_keys
        ) or signals.semantic_signal_count > 0
        if not has_tampering_evidence:
            model_score = min(model_score, FUSION_LOW_SCORE_MAX)
            explanations.append("Model-only elevation was gated because no tampering detector or semantic signal reached the evidence threshold.")
        direct_safety_score = compute_safety_escalation_score(scoring_scores)
        if direct_safety_score > safety_floor:
            safety_floor = direct_safety_score
            explanations.append("A high-confidence hand-written detector rule set a configured safety floor.")
        strong_signal_count = sum(
            (scoring_scores.get(key) or 0) >= FUSION_MULTI_STRONG_SIGNAL_THRESHOLD
            for key in active_evidence_keys
        )
        if strong_signal_count >= FUSION_MULTI_STRONG_SIGNAL_COUNT:
            safety_floor = max(safety_floor, FUSION_MULTI_STRONG_SIGNAL_FLOOR)
            explanations.append("Three independent strong detector hits set the configured HIGH safety floor.")
        moderate_attack_keys = [
            key for key in active_attack_keys
            if (scoring_scores.get(key) or 0) >= MODERATE_SIGNAL_THRESHOLD
        ]
        localized_attack_keys = {
            key for key in moderate_attack_keys
            if raw_signal_regions_map.get(key)
        }
        if len(localized_attack_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            safety_floor = max(safety_floor, FUSION_HIGH_SCORE)
            explanations.append(f"Two or more localized moderate detector hits set a HIGH floor ({FUSION_HIGH_SCORE}).")
        elif len(moderate_attack_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            safety_floor = max(safety_floor, FUSION_MEDIUM_SCORE)
            model_score = min(model_score, FUSION_HIGH_SCORE - 1)
            explanations.append("Multiple moderate detector scores lacked localized evidence; the result is capped below HIGH for review.")
        elif any(
            (scoring_scores.get(key) or 0) >= SINGLE_SIGNAL_ESCALATION_THRESHOLD
            for key in active_attack_keys
        ):
            safety_floor = max(safety_floor, FUSION_MEDIUM_SCORE)
            explanations.append(f"A single strong detector hit set a MEDIUM floor ({FUSION_MEDIUM_SCORE}).")
        if (scoring_scores.get("stamp") or 0) >= STAMP_SINGLE_SIGNAL_ESCALATION_THRESHOLD:
            safety_floor = max(safety_floor, STAMP_SINGLE_SIGNAL_ESCALATION_SCORE)
            explanations.append(f"A high-confidence stamp anomaly set a HIGH floor ({STAMP_SINGLE_SIGNAL_ESCALATION_SCORE}).")
        if any(getattr(region, "evidence_strength", None) == "STRONG" for region in fused_regions):
            safety_floor = max(safety_floor, FUSION_STRONG_REGION_SCORE_FLOOR)
            explanations.append("A strong localized evidence region set the configured safety floor.")
        if signals.semantic_high_signal_count > 0:
            safety_floor = max(safety_floor, FUSION_SEMANTIC_HIGH_SCORE_FLOOR)
            explanations.append("High-severity semantic evidence set the configured safety floor.")
        elif signals.semantic_signal_count > 0:
            safety_floor = max(safety_floor, FUSION_SEMANTIC_MEDIUM_SCORE_FLOOR)
            explanations.append("Semantic evidence set the configured MEDIUM safety floor.")

        overall_score = max(model_score, safety_floor)
        explanations.insert(0, f"Learned fusion {model_prediction['version']} returned calibrated probability {probability:.3f} (operating threshold {threshold:.3f}).")

    overall_level = risk_level_from_score(overall_score)

    logger.info("[FUSION] Overall tampering evidence score: %d → %s",
                overall_score, overall_level)

    # ── Step 6: Conflict detection ────────────────────────────────────────────
    conflict_detected, conflict_note = detect_conflict(normalised_scores)
    if conflict_detected:
        logger.warning("[CONFLICT] %s", conflict_note)

    # ── Step 7: Human-readable explanations ──────────────────────────────────
    explanations.extend(generate_explanations(
        normalised_scores=normalised_scores,
        fused_regions=fused_regions,
        conflict_detected=conflict_detected,
        conflict_note=conflict_note,
        overall_score=overall_score,
        overall_level=overall_level,
    ))
    if model_prediction is None:
        moderate_keys = [
            key for key in active_attack_keys
            if (scoring_scores.get(key) or 0) >= MODERATE_SIGNAL_THRESHOLD
        ]
        localized_keys = {key for key in moderate_keys if raw_signal_regions_map.get(key)}
        if len(localized_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            explanations.append(
                f"Two or more localized moderate detector hits set a HIGH floor ({FUSION_HIGH_SCORE})."
            )
        elif len(moderate_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            explanations.append(
                "Multiple moderate detector scores lacked localized evidence; the result is capped below HIGH for review."
            )
        else:
            explanations.extend(escalation_reasons(scoring_scores))

    # ── Assemble FusionEvidence ───────────────────────────────────────────────
    return FusionEvidence(
        overall_score=overall_score,
        overall_level=overall_level,
        signals={key: normalised_map[key] for key in normalised_map},
        fused_regions=fused_regions,
        explanations=explanations,
        detectors_available=available,
        detectors_unavailable=unavailable,
        conflict_detected=conflict_detected,
        conflict_note=conflict_note,
        model_probability=model_prediction["probability"] if model_prediction else None,
        model_version=model_prediction["version"] if model_prediction else None,
        operating_threshold=model_prediction["threshold"] if model_prediction else None,
        top_contributing_signals=model_prediction["top_contributing_signals"] if model_prediction else [],
    )
