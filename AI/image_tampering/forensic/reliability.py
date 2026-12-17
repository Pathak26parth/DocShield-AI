"""Forensic evidence reliability scoring for degraded or recaptured images."""

from image_tampering.forensic.config import (
    RELIABILITY_SMALL_IMAGE_SHORT_SIDE,
    RELIABILITY_TINY_IMAGE_SHORT_SIDE,
    RELIABILITY_SMALL_IMAGE_FACTOR,
    RELIABILITY_TINY_IMAGE_FACTOR,
    RELIABILITY_BLUR_FACTOR,
    RELIABILITY_LOW_JPEG_QUALITY,
    RELIABILITY_LOW_JPEG_FACTOR,
    RELIABILITY_MID_JPEG_QUALITY,
    RELIABILITY_MID_JPEG_FACTOR,
    RELIABILITY_RECAPTURE_PENALTY,
    RELIABILITY_SCREENSHOT_PENALTY,
)


def estimate_forensic_reliability(
    width: int,
    height: int,
    blur_detected: bool,
    jpeg_quality: int | None,
    recapture_likelihood: float,
    screenshot_likelihood: float = 0.0,
) -> float:
    """Combine resolution, blur, compression, and recapture cues into 0..1."""
    short_side = min(width, height)
    if short_side < RELIABILITY_TINY_IMAGE_SHORT_SIDE:
        size_factor = RELIABILITY_TINY_IMAGE_FACTOR
    elif short_side < RELIABILITY_SMALL_IMAGE_SHORT_SIDE:
        size_factor = RELIABILITY_SMALL_IMAGE_FACTOR
    else:
        size_factor = 1.0
    blur_factor = RELIABILITY_BLUR_FACTOR if blur_detected else 1.0
    if jpeg_quality is None or jpeg_quality > RELIABILITY_MID_JPEG_QUALITY:
        compression_factor = 1.0
    elif jpeg_quality <= RELIABILITY_LOW_JPEG_QUALITY:
        compression_factor = RELIABILITY_LOW_JPEG_FACTOR
    else:
        compression_factor = RELIABILITY_MID_JPEG_FACTOR
    recapture_factor = 1.0 - RELIABILITY_RECAPTURE_PENALTY * min(max(recapture_likelihood, 0.0), 1.0)
    screenshot_factor = 1.0 - RELIABILITY_SCREENSHOT_PENALTY * min(max(screenshot_likelihood, 0.0), 1.0)
    score = size_factor * blur_factor * compression_factor * recapture_factor * screenshot_factor
    return float(min(1.0, max(0.0, score)))
