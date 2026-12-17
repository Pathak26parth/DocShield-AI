"""
Phase 8 — Evidence Fusion Engine: Configuration
================================================
All tunable constants are defined here so they can be calibrated in one place.
These are ENGINEERING WEIGHTS for the prototype; they have not been scientifically
validated on a large corpus of tampered documents.
"""

# ── Detector Weights ─────────────────────────────────────────────────────────
# Must sum to 1.0 across all detector keys.
WEIGHTS: dict[str, float] = {
    "ela":                0.09,  # Error Level Analysis
    "noise":              0.09,  # Local Noise Analysis
    "copy_move":          0.13,  # Copy-Move Detection
    "splicing":           0.13,  # Splicing & Insertion Detection
    "content_alteration": 0.11,  # Content Alteration & Defacement
    "text_tampering":     0.11,  # Text Tampering & Modification
    "stamp":              0.03,  # Stamp Detection
    "metadata":           0.03,  # Metadata Analysis
    "pdf_forensics":      0.05,  # PDF structure, text layer and embedded image evidence
    "double_jpeg":        0.08,  # Double quantization and block-grid mismatch
    "photo_replacement":  0.10,  # Portrait-region consistency
    "recapture":          0.05,  # Screen recapture / print-scan reliability cue
}

# ── Max-aware detector fusion and safety escalations ──────────────────────────
ATTACK_SIGNAL_KEYS: tuple[str, ...] = (
    "copy_move", "splicing", "content_alteration", "text_tampering",
    "double_jpeg", "photo_replacement", "pdf_forensics",
)
TAMPERING_EVIDENCE_KEYS: tuple[str, ...] = (
    "ela", "noise", "copy_move", "splicing", "content_alteration",
    "text_tampering", "stamp", "double_jpeg", "photo_replacement", "pdf_forensics",
)
SINGLE_SIGNAL_ESCALATION_THRESHOLD: int = 55
MODERATE_SIGNAL_THRESHOLD: int = 35
STAMP_SINGLE_SIGNAL_ESCALATION_THRESHOLD: int = 70
STAMP_SINGLE_SIGNAL_ESCALATION_SCORE: int = 60
SAFETY_COPY_MOVE_SIGNAL_THRESHOLD: int = 40
SAFETY_ATTACK_SIGNAL_THRESHOLD: int = 50
SAFETY_STAMP_SIGNAL_THRESHOLD: int = 70
SAFETY_STRONG_SIGNAL_SCORE_FLOOR: int = 35
SAFETY_ELA_NOISE_SIGNAL_THRESHOLD: int = 45
SAFETY_ELA_NOISE_SCORE_FLOOR: int = 60
TWO_MODERATE_SIGNAL_HIGH_SCORE: int = 60
MIN_LOCALIZED_ATTACK_SIGNALS_FOR_HIGH: int = 2
MAX_AWARE_SIGNAL_FRACTION: float = 0.80
SINGLE_REGION_STRONG_SCORE: float = 0.78
SINGLE_REGION_STRONG_SIGNAL_KEYS: tuple[str, ...] = (
    "copy_move", "splicing", "content_alteration", "text_tampering",
    "photo_replacement",
)
NON_TAMPERING_SIGNAL_KEYS: tuple[str, ...] = ("recapture",)

# ── Region Overlap ───────────────────────────────────────────────────────────
# IoU threshold: two regions are considered the "same area" when IoU >= this value.
REGION_IOU_THRESHOLD: float = 0.30

# ── Risk Level Thresholds (overall score 0-100) ───────────────────────────────
# Ordered list of (level, min_score); first matching entry wins (highest first).
RISK_LEVEL_THRESHOLDS: list[tuple[str, int]] = [
    ("CRITICAL", 80),
    ("HIGH",     60),
    ("MEDIUM",   35),
    ("LOW",       0),
]

# ── Evidence Strength (number of independent supporting signals) ──────────────
EVIDENCE_STRENGTH_THRESHOLDS: list[tuple[str, int]] = [
    ("STRONG",   3),
    ("MODERATE", 2),
    ("WEAK",     1),
    ("NONE",     0),
]

# Copy-Move alone (very precise geometric evidence) counts as MODERATE minimum.
COPY_MOVE_STRENGTH_MINIMUM: str = "MODERATE"

# ── Score Normalization ───────────────────────────────────────────────────────
# Each detector's score is in [0.0, 1.0] where 1.0 maps to 100 after scaling.
# Currently all detectors use the same cap; adjust if a detector changes range.
SCORE_NORMALIZATION_CAPS: dict[str, float] = {
    "ela":                1.0,
    "noise":              1.0,
    "copy_move":          1.0,
    "splicing":           1.0,
    "content_alteration": 1.0,
    "text_tampering":     1.0,
    "stamp":              1.0,
    "metadata":           1.0,
    "pdf_forensics":      1.0,
}

# ── Conflict Detection ────────────────────────────────────────────────────────
# Metadata score above this while avg image score below CONFLICT_IMAGE_LOW → conflict.
CONFLICT_METADATA_HIGH:  int = 50
CONFLICT_IMAGE_LOW:       int = 25
# Strong image evidence while metadata score below this → possible stripped metadata.
CONFLICT_IMAGE_HIGH:      int = 60
CONFLICT_METADATA_CLEAN:  int = 15

# ── Region Bonus Score Caps ───────────────────────────────────────────────────
REGION_BONUS_PER_STRONG:   int = 25   # points per STRONG region (capped at 60)
REGION_BONUS_PER_MODERATE: int = 12   # points per MODERATE region (capped at 30)
REGION_BONUS_SIGNAL_FRAC:  float = 0.60  # max(bonus, max_signal_score * frac)
