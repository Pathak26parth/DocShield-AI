"""Screen recapture and print-scan texture likelihood (reliability only)."""

from __future__ import annotations

import cv2
import numpy as np

from image_tampering.forensic.config import (
    RECAPTURE_MAX_ANALYSIS_DIM,
    RECAPTURE_PERIOD_MIN,
    RECAPTURE_PERIOD_MAX,
    RECAPTURE_FFT_PEAK_MAD_MULTIPLIER,
    RECAPTURE_MIN_PEAK_FRACTION,
    RECAPTURE_SCREEN_SCORE_WEIGHT,
    RECAPTURE_PRINT_SCORE_WEIGHT,
)
from image_tampering.schemas.forensic import ForensicSignal

FFT_CENTER_EXCLUSION_RADIUS = 12
RECAPTURE_MAD_SCALE = 1.4826


def _resize_for_analysis(gray: np.ndarray) -> np.ndarray:
    height, width = gray.shape[:2]
    scale = min(1.0, RECAPTURE_MAX_ANALYSIS_DIM / max(height, width))
    if scale < 1.0:
        return cv2.resize(gray, (max(1, round(width * scale)), max(1, round(height * scale))), interpolation=cv2.INTER_AREA)
    return gray


def _periodic_autocorrelation(profile: np.ndarray) -> float:
    profile = profile.astype(np.float32)
    profile -= profile.mean()
    denominator = float(np.dot(profile, profile)) + 1e-6
    return max((float(np.dot(profile[:-lag], profile[lag:]) / denominator) for lag in range(RECAPTURE_PERIOD_MIN, RECAPTURE_PERIOD_MAX + 1) if len(profile) > lag), default=0.0)


def analyze_recapture(working_image_rgb: np.ndarray) -> ForensicSignal:
    """Return recapture_likelihood without directly increasing tampering risk."""
    if working_image_rgb is None or working_image_rgb.ndim != 3:
        return ForensicSignal(name="recapture", score=0.0, available=False)
    gray = _resize_for_analysis(cv2.cvtColor(working_image_rgb, cv2.COLOR_RGB2GRAY))
    highpass = cv2.absdiff(gray, cv2.GaussianBlur(gray, (5, 5), 0)).astype(np.float32)
    row_profile = np.mean(highpass, axis=0)
    column_profile = np.mean(highpass, axis=1)
    x_periodicity = _periodic_autocorrelation(row_profile)
    y_periodicity = _periodic_autocorrelation(column_profile)
    pixel_periodicity = float(max(x_periodicity, y_periodicity, 0.0))

    spectrum = np.abs(np.fft.fftshift(np.fft.fft2(highpass - float(np.mean(highpass)))))
    center_y, center_x = spectrum.shape[0] // 2, spectrum.shape[1] // 2
    y0, y1 = max(0, center_y - FFT_CENTER_EXCLUSION_RADIUS), center_y + FFT_CENTER_EXCLUSION_RADIUS + 1
    x0, x1 = max(0, center_x - FFT_CENTER_EXCLUSION_RADIUS), center_x + FFT_CENTER_EXCLUSION_RADIUS + 1
    spectrum[y0:y1, x0:x1] = 0.0
    median = float(np.median(spectrum))
    mad = float(np.median(np.abs(spectrum - median)))
    peak_threshold = median + RECAPTURE_FFT_PEAK_MAD_MULTIPLIER * RECAPTURE_MAD_SCALE * mad
    peak_fraction = float(np.mean(spectrum > peak_threshold))
    fft_peak_score = min(1.0, peak_fraction / RECAPTURE_MIN_PEAK_FRACTION)

    laplacian = np.abs(cv2.Laplacian(gray, cv2.CV_32F))
    texture_mean = float(np.mean(highpass))
    texture_cv = float(np.std(highpass) / (texture_mean + 1e-5))
    print_scan_texture = min(1.0, max(0.0, (texture_cv - 0.5) / 2.0))
    screen_score = min(1.0, 0.55 * pixel_periodicity + 0.45 * fft_peak_score)
    likelihood = min(1.0, max(0.0, screen_score * RECAPTURE_SCREEN_SCORE_WEIGHT + print_scan_texture * RECAPTURE_PRINT_SCORE_WEIGHT))

    return ForensicSignal(
        name="recapture", score=float(likelihood), available=True, regions=[],
        evidence=[{"message": f"Recapture likelihood estimated from FFT peaks and periodic texture ({likelihood:.3f}).", "severity": "LOW"}],
        statistics={"recapture_likelihood": float(likelihood), "screen_periodicity": pixel_periodicity,
                    "fft_peak_fraction": peak_fraction, "print_scan_texture": print_scan_texture,
                    "laplacian_mean": float(np.mean(laplacian))},
    )
