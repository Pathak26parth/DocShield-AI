#!/usr/bin/env python3
"""Print a detector-by-detector explanation for a forensic pipeline result."""

from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

AI_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(AI_DIR))

from image_tampering.forensic.pipeline import run_forensic_pipeline_from_file
from image_tampering.forensic.quality import estimate_jpeg_quality
from image_tampering.forensic.config import (
    DEBUG_FFT_CENTER_EXCLUSION_RADIUS,
    DEBUG_JPEG_BLOCK_SIZE,
    DEBUG_JPEG_GRID_RATIO_THRESHOLD,
    DEBUG_SCREENSHOT_BASE_LIKELIHOOD,
    DEBUG_SCREENSHOT_FFT_PEAK_RATIO,
    DEBUG_SCREENSHOT_GRID_PENALTY,
    DEBUG_SCREENSHOT_PEAK_SCORE_CAP,
    DEBUG_SCREENSHOT_PEAK_WEIGHT,
    DEBUG_SCREENSHOT_SMOOTH_LAPLACIAN_THRESHOLD,
    DEBUG_SCREENSHOT_SMOOTH_SCORE,
)
from image_tampering.fusion.config import MODERATE_SIGNAL_THRESHOLD

def _jpeg_grid(rgb: np.ndarray) -> tuple[bool, float]:
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    dx = np.abs(np.diff(gray, axis=1)).mean(axis=0)
    dy = np.abs(np.diff(gray, axis=0)).mean(axis=1)
    block_size = DEBUG_JPEG_BLOCK_SIZE
    x_boundary = float(np.mean(dx[block_size - 1::block_size])) if len(dx) >= block_size else 0.0
    y_boundary = float(np.mean(dy[block_size - 1::block_size])) if len(dy) >= block_size else 0.0
    x_other = float(np.mean(dx[np.arange(len(dx)) % block_size != block_size - 1])) if len(dx) >= block_size else 0.0
    y_other = float(np.mean(dy[np.arange(len(dy)) % block_size != block_size - 1])) if len(dy) >= block_size else 0.0
    ratio = max(x_boundary / (x_other + 1e-5), y_boundary / (y_other + 1e-5))
    return ratio >= DEBUG_JPEG_GRID_RATIO_THRESHOLD, ratio


def _screenshot_likelihood(rgb: np.ndarray, has_grid: bool) -> float:
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    spectrum = np.abs(np.fft.fftshift(np.fft.fft2(gray - gray.mean())))
    h, w = spectrum.shape
    center = DEBUG_FFT_CENTER_EXCLUSION_RADIUS
    spectrum[h // 2 - center:h // 2 + center + 1, w // 2 - center:w // 2 + center + 1] = 0
    median = float(np.median(spectrum)) + 1e-5
    peaks = float(np.mean(spectrum > median * DEBUG_SCREENSHOT_FFT_PEAK_RATIO))
    texture_std = float(cv2.Laplacian(gray, cv2.CV_32F).std())
    grid_penalty = DEBUG_SCREENSHOT_GRID_PENALTY if has_grid else 0.0
    peak_score = min(DEBUG_SCREENSHOT_PEAK_SCORE_CAP, peaks * DEBUG_SCREENSHOT_PEAK_WEIGHT)
    smooth_score = DEBUG_SCREENSHOT_SMOOTH_SCORE if texture_std < DEBUG_SCREENSHOT_SMOOTH_LAPLACIAN_THRESHOLD else 0.0
    return float(min(1.0, max(0.0, DEBUG_SCREENSHOT_BASE_LIKELIHOOD + peak_score + smooth_score - grid_penalty)))


def debug_image(filepath: str | Path) -> None:
    path = Path(filepath)
    data = path.read_bytes()
    result = run_forensic_pipeline_from_file(str(path))
    with Image.open(path) as image:
        native_size = image.size
        fmt = image.format or path.suffix.lstrip(".").upper()
    try:
        with Image.open(path) as image:
            rgb = np.asarray(image.convert("RGB"))
    except Exception:
        rgb = np.zeros((result.image.height, result.image.width, 3), np.uint8)
    has_grid, grid_ratio = _jpeg_grid(rgb)
    quality = estimate_jpeg_quality(data)
    resized = (result.image.width != result.image.working_width or result.image.height != result.image.working_height)
    scale = min(result.image.working_width / result.image.width, result.image.working_height / result.image.height)
    screenshot = _screenshot_likelihood(rgb, has_grid)

    print(f"Image: {path}")
    print(f"  native={native_size[0]}x{native_size[1]} format={fmt} downscaled={resized} working_scale={scale:.3f}")
    print(f"  estimated_jpeg_quality={quality if quality is not None else 'n/a'} jpeg_grid={'yes' if has_grid else 'no'} (boundary_ratio={grid_ratio:.3f})")
    print(f"  estimated_resize_factor={scale:.3f} screenshot_likelihood={screenshot:.3f}")
    print(f"  forensic_reliability={result.forensic_reliability:.3f} status={result.forensic_status}")
    print("\nDetector table")
    print(f"{'detector':22s} {'raw':>8s} {'norm':>7s} {'regions':>8s} {'fired':>7s}")
    for name in ("ela", "noise", "copy_move", "splicing", "content_alteration", "text_tampering", "stamp", "metadata", "double_jpeg", "photo_replacement", "recapture"):
        signal = getattr(result.signals, name, None)
        raw = signal.score if signal and signal.available else None
        normalized = round(raw * 100) if raw is not None else None
        print(f"{name:22s} {raw if raw is not None else 'n/a':>8} {normalized if normalized is not None else 'n/a':>7} {len(signal.regions) if signal and signal.available else 0:>8d} {('yes' if normalized is not None and normalized >= MODERATE_SIGNAL_THRESHOLD else 'no'):>7s}")
    evidence = result.fusion.evidence
    print("\nFusion region clusters")
    if evidence and evidence.fused_regions:
        for region in evidence.fused_regions:
            print(f"  {region.region_id} strength={region.evidence_strength} severity={region.severity} signals={region.supporting_signals} bbox={region.bbox}")
    else:
        print("  none")
    print("Escalation rules fired")
    if evidence and evidence.explanations:
        fired = [text for text in evidence.explanations if "escalat" in text.lower() or "single forensic" in text.lower() or "moderate" in text.lower()]
        print("  " + ("; ".join(fired) if fired else "none (current fusion has no named escalation rules)"))
    print(f"Final score: {evidence.overall_score if evidence else 'n/a'} / 100 | risk={result.fusion.risk_level}")


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python AI/debug_missed.py <image>")
    if not Path(sys.argv[1]).is_file():
        raise SystemExit(f"Input image does not exist: {sys.argv[1]}")
    debug_image(sys.argv[1])


if __name__ == "__main__":
    main()
