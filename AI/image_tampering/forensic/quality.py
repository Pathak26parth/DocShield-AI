import numpy as np
import cv2
import io
from PIL import Image

JPEG_LUMA_QUANTIZATION_BASE = np.array([
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
], dtype=np.float32)
JPEG_QUALITY_MIN = 1
JPEG_QUALITY_MAX = 100


def estimate_jpeg_quality(image_bytes: bytes) -> int | None:
    """Estimate the saved JPEG quality by fitting its luma DQT to IJG tables."""
    if not image_bytes.startswith(b"\xff\xd8"):
        return None
    try:
        table = np.asarray(Image.open(io.BytesIO(image_bytes)).quantization.get(0, []), dtype=np.float32)
        if table.size != 64:
            return None
        best = (float("inf"), None)
        for quality in range(JPEG_QUALITY_MIN, JPEG_QUALITY_MAX + 1):
            scale = 5000 / quality if quality < 50 else 200 - 2 * quality
            expected = np.clip(np.floor((JPEG_LUMA_QUANTIZATION_BASE * scale + 50) / 100), 1, 255)
            error = float(np.mean(np.abs(expected - table)))
            if error < best[0]:
                best = (error, quality)
        return best[1]
    except Exception:
        return None

def calculate_quality_metrics(gray_image: np.ndarray, blur_threshold: float = 100.0) -> dict:
    """
    Computes brightness, contrast, sharpness (Laplacian variance), and blur status of a grayscale image.
    Note: These metrics are contextual indicators and do not directly verify document forgery.
    
    Args:
        gray_image: np.ndarray, 2D grayscale image.
        blur_threshold: float, threshold below which the image is flagged as blurred.
        
    Returns:
        dict: containing:
            - brightness (float): grayscale mean.
            - contrast (float): grayscale standard deviation.
            - sharpness (float): Laplacian variance.
            - blur_detected (bool): True if sharpness < blur_threshold.
    """
    if gray_image is None or len(gray_image.shape) != 2:
        raise ValueError("Input image must be a valid 2D grayscale array.")

    # Brightness (mean pixel intensity)
    brightness = float(np.mean(gray_image))
    
    # Contrast (standard deviation of pixel intensity)
    contrast = float(np.std(gray_image))
    
    # Sharpness (Laplacian variance)
    # Use float64 to prevent overflow during variance calculation
    laplacian_var = float(cv2.Laplacian(gray_image, cv2.CV_64F).var())
    
    # Blur Indicator
    blur_detected = laplacian_var < blur_threshold
    
    return {
        "brightness": brightness,
        "contrast": contrast,
        "sharpness": laplacian_var,
        "blur_detected": blur_detected
    }
