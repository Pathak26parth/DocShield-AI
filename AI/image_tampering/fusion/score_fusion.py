"""
Phase 8 — Evidence Fusion Engine: Score Fusion
===============================================
Weighted combination of normalised detector scores plus a spatially-
corroborated region bonus to produce the final 0-100 tampering evidence score.

Key design properties:
  • Missing detectors do NOT contribute to the score (weight is redistributed
    among available detectors); they are not silently treated as 0.
  • The region bonus (10% weight by default) rewards multi-signal spatial
    overlap and is computed independently from detector-level scores.
  • Conflict detection flags cases where metadata and image-based signals
    strongly disagree, rather than averaging them into a misleading number.
"""

from __future__ import annotations
from typing import Optional, Any
from image_tampering.fusion.config import (
    WEIGHTS,
    RISK_LEVEL_THRESHOLDS,
    CONFLICT_METADATA_HIGH,
    CONFLICT_IMAGE_LOW,
    CONFLICT_IMAGE_HIGH,
    CONFLICT_METADATA_CLEAN,
    REGION_BONUS_PER_STRONG,
    REGION_BONUS_PER_MODERATE,
    REGION_BONUS_SIGNAL_FRAC,
    ATTACK_SIGNAL_KEYS,
    SINGLE_SIGNAL_ESCALATION_THRESHOLD,
    MODERATE_SIGNAL_THRESHOLD,
    TWO_MODERATE_SIGNAL_HIGH_SCORE,
    MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH,
    MAX_AWARE_SIGNAL_FRACTION,
    SAFETY_COPY_MOVE_SIGNAL_THRESHOLD,
    SAFETY_ATTACK_SIGNAL_THRESHOLD,
    SAFETY_STAMP_SIGNAL_THRESHOLD,
    SAFETY_STRONG_SIGNAL_SCORE_FLOOR,
    SAFETY_ELA_NOISE_SIGNAL_THRESHOLD,
    SAFETY_ELA_NOISE_SCORE_FLOOR,
    STAMP_SINGLE_SIGNAL_ESCALATION_SCORE,
)
from image_tampering.calibration.loader import supporting_only_detectors


# ── Region bonus ──────────────────────────────────────────────────────────────

def compute_region_bonus_score(fused_regions: list) -> int:
    """
    Derive a 0-100 bonus score from spatially-corroborated region evidence.

    Formula:
        bonus = min(STRONG_count × PER_STRONG, 60)
              + min(MODERATE_count × PER_MODERATE, 30)
        bonus = max(bonus, max_signal_score × SIGNAL_FRAC)
    """
    if not fused_regions:
        return 0

    strong_count   = sum(1 for r in fused_regions if r.evidence_strength == "STRONG")
    moderate_count = sum(1 for r in fused_regions if r.evidence_strength == "MODERATE")

    # Collect all per-region signal scores for the floor calculation
    supporting_only = supporting_only_detectors()
    all_sig_scores: list[int] = []
    for r in fused_regions:
        if r.signal_scores:
            all_sig_scores.extend(
                score for signal, score in r.signal_scores.items()
                if signal.lower() not in supporting_only
            )
    max_sig = max(all_sig_scores) if all_sig_scores else 0

    score  = min(strong_count   * REGION_BONUS_PER_STRONG,   60)
    score += min(moderate_count * REGION_BONUS_PER_MODERATE, 30)
    score  = max(score, int(max_sig * REGION_BONUS_SIGNAL_FRAC))

    return min(score, 100)


# ── Main weighted score ───────────────────────────────────────────────────────

def _active_attack_signal_keys() -> tuple[str, ...]:
    supporting_only = supporting_only_detectors()
    return tuple(key for key in ATTACK_SIGNAL_KEYS if key not in supporting_only)

def compute_overall_score(
    normalised_scores: dict[str, Optional[int]],
    region_bonus_score: int,
    weights: dict[str, float] = WEIGHTS,
    fused_regions: Optional[list] = None,
) -> int:
    """
    Weighted combination of available detector scores and a region bonus,
    enhanced with Dominant Modality Evidence Scaling:
    - Direct attack indicators (Copy-Move, Splicing, Content Alteration, Text Tampering) trigger high-confidence alerts.
    - Corroborated multi-detector anomalies elevate the score to HIGH/CRITICAL.
    - Clean documents with natural paper texture or high-frequency security patterns
      are bounded securely in LOW.
    """
    cm_score = normalised_scores.get("copy_move") or 0
    splicing_score = normalised_scores.get("splicing") or 0
    alt_score = normalised_scores.get("content_alteration") or 0
    text_score = normalised_scores.get("text_tampering") or 0
    noise_score = normalised_scores.get("noise") or 0
    ela_score = normalised_scores.get("ela") or 0
    stamp_score = normalised_scores.get("stamp") or 0
    metadata_score = normalised_scores.get("metadata") or 0

    strong_regions = [r for r in fused_regions if getattr(r, "evidence_strength", None) == "STRONG"] if fused_regions else []
    mod_regions = [r for r in fused_regions if getattr(r, "evidence_strength", None) == "MODERATE"] if fused_regions else []

    score = 0.0

    # A single detector can establish a MEDIUM review signal, but it cannot
    # declare a document HIGH/CRITICAL by itself. Stronger decisions require
    # independent corroboration or a high-confidence localized region.
    attack_signal_keys = _active_attack_signal_keys()
    attack_scores = [
        normalised_scores.get(key)
        for key in attack_signal_keys
        if normalised_scores.get(key) is not None
    ]
    moderate_attack_keys = [
        key for key in attack_signal_keys
        if (normalised_scores.get(key) or 0) >= MODERATE_SIGNAL_THRESHOLD
    ]
    localized_attack_keys = {
        signal.lower()
        for region in (fused_regions or [])
        for signal in (getattr(region, "supporting_signals", None) or [])
    }
    localized_moderate_hits = [key for key in moderate_attack_keys if key in localized_attack_keys]
    strong_attack_hit = any(value >= SINGLE_SIGNAL_ESCALATION_THRESHOLD for value in attack_scores)
    medium_floor = RISK_LEVEL_THRESHOLDS[-2][1]
    if len(localized_moderate_hits) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
        score = max(score, TWO_MODERATE_SIGNAL_HIGH_SCORE)
    elif len(moderate_attack_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
        score = max(score, medium_floor)
    elif strong_attack_hit or cm_score >= SAFETY_COPY_MOVE_SIGNAL_THRESHOLD or ela_score >= SAFETY_ATTACK_SIGNAL_THRESHOLD:
        score = max(score, medium_floor)

    # Keep the explicitly configured high-confidence stamp rule, ELA+noise
    # corroboration, ELA+stamp overlap, and localized attack region scores.
    if stamp_score >= SAFETY_STAMP_SIGNAL_THRESHOLD:
        score = max(score, float(max(STAMP_SINGLE_SIGNAL_ESCALATION_SCORE, stamp_score)))
    if ela_score >= SAFETY_ELA_NOISE_SIGNAL_THRESHOLD and noise_score >= SAFETY_ELA_NOISE_SIGNAL_THRESHOLD:
        score = max(score, SAFETY_ELA_NOISE_SCORE_FLOOR)
    if ela_score >= 60 and stamp_score >= 45:
        score = max(score, min(85.0, 68.0 + 0.35 * (ela_score - 60)))
    if metadata_score >= 50:
        score = max(score, min(55.0, 50.0 + 0.10 * (metadata_score - 50)))
    if len(strong_regions) > 0:
        score = max(score, 75.0 + 10.0 * min(len(strong_regions), 2))
    if len(mod_regions) >= 2 and (ela_score >= 40 and noise_score >= 40):
        score = max(score, 65.0 + 0.20 * max(ela_score, noise_score))
    for region in mod_regions:
        sig_scores = getattr(region, "signal_scores", None) or {}
        max_mod_sig = max(sig_scores.values(), default=0)
        if max_mod_sig >= 70:
            score = max(score, min(85.0, 65.0 + 0.25 * (max_mod_sig - 70)))
    localized_attack_scores = [
        float(sig_score)
        for region in (fused_regions or [])
        for sig_name, sig_score in (getattr(region, "signal_scores", None) or {}).items()
        if sig_name.lower() in {"copy_move", "splicing", "text_tampering", "photo_replacement"}
    ]
    if localized_attack_scores and max(localized_attack_scores) >= 60:
        score = max(score, min(85.0, max(localized_attack_scores)))

    if score == 0.0:
        # Include every available detector. The maximum-aware floor prevents a
        # single useful attack detector from disappearing inside the weighted
        # mean. Supporting-only signals contribute their calibrated weight, but
        # cannot dominate the max-aware floor by themselves.
        supporting_only = supporting_only_detectors()
        detector_keys = [key for key in normalised_scores if key != "recapture"]
        avail_keys = [k for k in detector_keys if normalised_scores.get(k) is not None]
        total_w = sum(weights.get(k, 0.15) for k in avail_keys)
        w_sum = sum(weights.get(k, 0.15) * (normalised_scores.get(k) or 0) for k in avail_keys)
        w_avg = w_sum / total_w if total_w > 0 else 0.0
        strongest_signal = max(
            (normalised_scores.get(k) or 0 for k in avail_keys if k not in supporting_only),
            default=0,
        )
        max_aware = max(w_avg, strongest_signal * MAX_AWARE_SIGNAL_FRACTION)

        attack_signal_keys = _active_attack_signal_keys()
        attack_scores = [normalised_scores.get(k) for k in attack_signal_keys if normalised_scores.get(k) is not None]
        moderate_keys = [
            key for key in attack_signal_keys
            if (normalised_scores.get(key) or 0) >= MODERATE_SIGNAL_THRESHOLD
        ]
        localized_keys = {
            signal.lower()
            for region in (fused_regions or [])
            for signal in (getattr(region, "supporting_signals", None) or [])
        }
        localized_moderate_hits = [key for key in moderate_keys if key in localized_keys]
        strong_hit = any(value >= SINGLE_SIGNAL_ESCALATION_THRESHOLD for value in attack_scores)
        if len(localized_moderate_hits) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            score = max(max_aware, float(TWO_MODERATE_SIGNAL_HIGH_SCORE))
        elif len(moderate_keys) >= MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH:
            score = max(max_aware, float(RISK_LEVEL_THRESHOLDS[-2][1]))
        elif strong_hit:
            score = max(max_aware, float(RISK_LEVEL_THRESHOLDS[-2][1]))
        else:
            score = max_aware
        
        # Region bonus addition if moderate regions exist without direct attack
        if len(mod_regions) > 0 and not moderate_keys and not strong_hit:
            score = min(max(score, w_avg * 0.40 + 8.0 * len(mod_regions)), 35.0)
        elif text_score >= 35:
            score = max(score, min(35.0, 20.0 + 0.35 * text_score))

    final_score = int(min(max(score, 0.0), 100.0))
    return final_score


def escalation_reasons(normalised_scores: dict[str, Optional[int]]) -> list[str]:
    """Describe score-floor rules applied to attack-oriented detectors."""
    values = [normalised_scores.get(key) for key in _active_attack_signal_keys()]
    values = [value for value in values if value is not None]
    moderate_count = sum(value >= MODERATE_SIGNAL_THRESHOLD for value in values)
    fired = []
    if moderate_count >= 2:
        fired.append(f"Two or more moderate detector hits set a HIGH floor ({TWO_MODERATE_SIGNAL_HIGH_SCORE}).")
    elif any(value >= SINGLE_SIGNAL_ESCALATION_THRESHOLD for value in values):
        fired.append(f"A single strong detector hit set a MEDIUM floor ({RISK_LEVEL_THRESHOLDS[-2][1]}).")
    return fired


def compute_safety_escalation_score(normalised_scores: dict[str, Optional[int]]) -> int:
    """Return only explicit high-confidence hand-written safety floors."""
    copy_move = normalised_scores.get("copy_move") or 0
    splicing = normalised_scores.get("splicing") or 0
    content = normalised_scores.get("content_alteration") or 0
    text = normalised_scores.get("text_tampering") or 0
    stamp = normalised_scores.get("stamp") or 0
    ela = normalised_scores.get("ela") or 0
    noise = normalised_scores.get("noise") or 0
    strong_floor = any((
        copy_move >= SAFETY_COPY_MOVE_SIGNAL_THRESHOLD,
        splicing >= SAFETY_ATTACK_SIGNAL_THRESHOLD,
        content >= SAFETY_ATTACK_SIGNAL_THRESHOLD,
        text >= SAFETY_ATTACK_SIGNAL_THRESHOLD,
        stamp >= SAFETY_STAMP_SIGNAL_THRESHOLD,
        ela >= SAFETY_ATTACK_SIGNAL_THRESHOLD,
    ))
    score = SAFETY_STRONG_SIGNAL_SCORE_FLOOR if strong_floor else 0
    if ela >= SAFETY_ELA_NOISE_SIGNAL_THRESHOLD and noise >= SAFETY_ELA_NOISE_SIGNAL_THRESHOLD:
        score = max(score, SAFETY_ELA_NOISE_SCORE_FLOOR)
    return score


# ── Risk level ────────────────────────────────────────────────────────────────

def risk_level_from_score(
    score: int,
    thresholds: list[tuple[str, int]] = RISK_LEVEL_THRESHOLDS,
) -> str:
    """Return the highest risk level whose min_score <= score."""
    for level, min_score in thresholds:   # thresholds are ordered highest first
        if score >= min_score:
            return level
    return "LOW"


# ── Conflict detection ────────────────────────────────────────────────────────

def detect_conflict(
    normalised_scores: dict[str, Optional[int]],
) -> tuple[bool, Optional[str]]:
    """
    Detect when metadata and image-based detectors strongly disagree.
    Returns (conflict_detected: bool, explanation: str | None).
    """
    image_keys = ["ela", "noise", "copy_move", "splicing", "content_alteration", "text_tampering", "stamp", "double_jpeg", "photo_replacement", "pdf_forensics"]
    image_scores = [
        normalised_scores[k]
        for k in image_keys
        if normalised_scores.get(k) is not None
    ]
    metadata_score = normalised_scores.get("metadata")

    if not image_scores:
        return False, None

    avg_image = sum(image_scores) / len(image_scores)

    if metadata_score is not None:
        if metadata_score >= CONFLICT_METADATA_HIGH and avg_image < CONFLICT_IMAGE_LOW:
            return True, (
                "Metadata indicates prior image processing, but image-based forensic "
                "detectors found limited supporting evidence. Manual review recommended."
            )
        if avg_image >= CONFLICT_IMAGE_HIGH and metadata_score < CONFLICT_METADATA_CLEAN:
            return True, (
                "Strong image-forensic evidence was detected, but metadata appears clean. "
                "This may indicate metadata was stripped or edited after tampering."
            )

    return False, None
