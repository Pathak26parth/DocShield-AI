"""Portrait-region consistency checks for photo substitution evidence."""

from __future__ import annotations

from typing import Optional

import cv2
import numpy as np

from image_tampering.forensic.config import (
    PHOTO_PORTRAIT_BOX_PADDING,
    PHOTO_MIN_FACE_DIM,
    PHOTO_NOISE_RATIO_LIMIT,
    PHOTO_SHARPNESS_RATIO_LIMIT,
    PHOTO_COLOR_TEMPERATURE_SCALE,
    PHOTO_GRID_MISMATCH_BONUS,
    PHOTO_EDGE_MISMATCH_SCALE,
    PHOTO_LIGHTING_MISMATCH_SCALE,
    PHOTO_REPLACEMENT_SCORE_THRESHOLD,
    PHOTO_BOX_SCORE_WEIGHT,
    PHOTO_NOISE_SCORE_WEIGHT,
    PHOTO_SHARPNESS_SCORE_WEIGHT,
    PHOTO_COLOR_SCORE_WEIGHT,
    PHOTO_GRID_SCORE_WEIGHT,
    PHOTO_EDGE_SCORE_WEIGHT,
    PHOTO_LIGHTING_SCORE_WEIGHT,
)
from image_tampering.forensic.double_jpeg import _grid_offset
from image_tampering.forensic.preprocessing import CoordinateMapper
from image_tampering.schemas.forensic import ForensicSignal, SuspiciousRegion

FACE_DETECTOR_MIN_CONFIDENCE = 0.50
REGION_SEVERITY_HIGH = 0.82


def _face_boxes(image_rgb: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Use the shared AI/face detector, including its local Haar fallback."""
    try:
        from face.detector import get_detector

        detected = get_detector().detect(cv2.cvtColor(image_rgb, cv2.COLOR_RGB2BGR), crop_faces=False)
        return [tuple(int(v) for v in face.bbox) for face in detected if face.confidence >= FACE_DETECTOR_MIN_CONFIDENCE]
    except Exception:
        return []


def _region_features(image: np.ndarray, face_box: tuple[int, int, int, int]) -> tuple[tuple[int, int, int, int], dict[str, float]] | None:
    height, width = image.shape[:2]
    fx1, fy1, fx2, fy2 = face_box
    face_w, face_h = fx2 - fx1, fy2 - fy1
    if face_w < PHOTO_MIN_FACE_DIM or face_h < PHOTO_MIN_FACE_DIM:
        return None
    pad_x = int(face_w * PHOTO_PORTRAIT_BOX_PADDING)
    pad_y = int(face_h * PHOTO_PORTRAIT_BOX_PADDING)
    x1, y1 = max(0, fx1 - pad_x), max(0, fy1 - pad_y)
    x2, y2 = min(width, fx2 + pad_x), min(height, fy2 + pad_y)
    if x2 <= x1 or y2 <= y1:
        return None

    gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
    portrait = gray[y1:y2, x1:x2]
    outside_mask = np.ones((height, width), dtype=bool)
    outside_mask[y1:y2, x1:x2] = False
    outside = gray[outside_mask]
    if portrait.size < 100 or outside.size < 500:
        return None

    residual = cv2.absdiff(gray, cv2.GaussianBlur(gray, (5, 5), 0)).astype(np.float32)
    portrait_noise = float(np.std(residual[y1:y2, x1:x2]))
    outside_noise = float(np.std(residual[outside_mask]))
    noise_ratio = (portrait_noise + 1.0) / (outside_noise + 1.0)
    noise_score = min(1.0, abs(np.log2(noise_ratio)) / np.log2(PHOTO_NOISE_RATIO_LIMIT))

    portrait_sharpness = float(cv2.Laplacian(portrait, cv2.CV_32F).var())
    outside_sharpness = float(np.var(cv2.Laplacian(gray, cv2.CV_32F)[outside_mask]))
    sharpness_ratio = (portrait_sharpness + 1.0) / (outside_sharpness + 1.0)
    sharpness_score = min(1.0, abs(np.log2(sharpness_ratio)) / np.log2(PHOTO_SHARPNESS_RATIO_LIMIT))

    portrait_rgb = image[y1:y2, x1:x2].astype(np.float32)
    outside_rgb = image[outside_mask].astype(np.float32)
    portrait_temperature = float(np.mean(portrait_rgb[:, :, 0] - portrait_rgb[:, :, 2]))
    outside_temperature = float(np.mean(outside_rgb[:, 0] - outside_rgb[:, 2]))
    color_score = min(1.0, abs(portrait_temperature - outside_temperature) / PHOTO_COLOR_TEMPERATURE_SCALE)

    portrait_offset, portrait_grid_confidence = _grid_offset(portrait)
    global_offset, global_grid_confidence = _grid_offset(gray)
    grid_score = PHOTO_GRID_MISMATCH_BONUS if (
        portrait_grid_confidence >= 0.08 and global_grid_confidence >= 0.08 and portrait_offset != global_offset
    ) else 0.0

    edge_map = cv2.Sobel(gray, cv2.CV_32F, 1, 1, ksize=3)
    border_mask = np.zeros((height, width), dtype=bool)
    border_width = max(1, min(face_w, face_h) // 20)
    border_mask[y1:min(y2, y1 + border_width), x1:x2] = True
    border_mask[max(y1, y2 - border_width):y2, x1:x2] = True
    border_mask[y1:y2, x1:min(x2, x1 + border_width)] = True
    border_mask[y1:y2, max(x1, x2 - border_width):x2] = True
    adjacent = cv2.dilate(border_mask.astype(np.uint8), np.ones((border_width * 2 + 1, border_width * 2 + 1), np.uint8)) > 0
    adjacent &= ~border_mask
    border_strength = float(np.mean(np.abs(edge_map[border_mask]))) if np.any(border_mask) else 0.0
    adjacent_strength = float(np.mean(np.abs(edge_map[adjacent]))) if np.any(adjacent) else 0.0
    edge_score = min(1.0, abs(border_strength - adjacent_strength) / (adjacent_strength + PHOTO_EDGE_MISMATCH_SCALE))

    # Compare mean gradient vectors on the portrait boundary and its immediate exterior.
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    inside = cv2.erode(border_mask.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    outside_border = adjacent
    inside_vector = np.array([np.mean(gx[inside]), np.mean(gy[inside])], dtype=np.float32) if np.any(inside) else np.zeros(2)
    outside_vector = np.array([np.mean(gx[outside_border]), np.mean(gy[outside_border])], dtype=np.float32) if np.any(outside_border) else np.zeros(2)
    lighting_score = min(1.0, float(np.linalg.norm(inside_vector - outside_vector)) / PHOTO_LIGHTING_MISMATCH_SCALE)

    features = {
        "portrait_noise_std": portrait_noise,
        "outside_noise_std": outside_noise,
        "noise_mismatch": float(noise_score),
        "portrait_sharpness": portrait_sharpness,
        "outside_sharpness": outside_sharpness,
        "sharpness_mismatch": float(sharpness_score),
        "color_temperature_mismatch": float(color_score),
        "grid_mismatch": float(grid_score),
        "edge_discontinuity": float(edge_score),
        "lighting_direction_mismatch": float(lighting_score),
        "face_area_ratio": float((face_w * face_h) / (width * height)),
    }
    return (x1, y1, x2 - x1, y2 - y1), features


def analyze_photo_replacement(
    working_image_rgb: np.ndarray,
    coordinate_mapper: Optional[CoordinateMapper] = None,
    face_boxes: Optional[list[tuple[int, int, int, int]]] = None,
    save_debug: bool = False,
    debug_dir: Optional[str] = None,
) -> ForensicSignal:
    """Score portrait-to-card inconsistencies and return a full-image box."""
    if working_image_rgb is None or working_image_rgb.ndim != 3:
        return ForensicSignal(name="photo_replacement", score=0.0, available=False)
    boxes = face_boxes if face_boxes is not None else _face_boxes(working_image_rgb)
    if not boxes:
        return ForensicSignal(
            name="photo_replacement", score=0.0, available=True, regions=[],
            evidence=[{"message": "No portrait face was localized for photo replacement comparison.", "severity": "LOW"}],
            statistics={"face_count": 0.0},
        )

    weights = (
        PHOTO_NOISE_SCORE_WEIGHT, PHOTO_SHARPNESS_SCORE_WEIGHT, PHOTO_COLOR_SCORE_WEIGHT,
        PHOTO_GRID_SCORE_WEIGHT, PHOTO_EDGE_SCORE_WEIGHT, PHOTO_LIGHTING_SCORE_WEIGHT,
    )
    regions = []
    highest = 0.0
    all_features = []
    for face_box in boxes:
        analyzed = _region_features(working_image_rgb, face_box)
        if analyzed is None:
            continue
        (x, y, width, height), features = analyzed
        score = float(
            features["noise_mismatch"] * weights[0]
            + features["sharpness_mismatch"] * weights[1]
            + features["color_temperature_mismatch"] * weights[2]
            + float(features["grid_mismatch"] > 0) * weights[3]
            + features["edge_discontinuity"] * weights[4]
            + features["lighting_direction_mismatch"] * weights[5]
        )
        score = min(1.0, score + (PHOTO_BOX_SCORE_WEIGHT if features["edge_discontinuity"] > 0.6 else 0.0))
        highest = max(highest, score)
        all_features.append(features)
        if score >= PHOTO_REPLACEMENT_SCORE_THRESHOLD:
            if coordinate_mapper:
                x, y, width, height = coordinate_mapper.box_to_original(x, y, width, height)
                x, y, width, height = int(round(x)), int(round(y)), int(round(width)), int(round(height))
            severity = "HIGH" if score >= REGION_SEVERITY_HIGH else "MEDIUM"
            regions.append(SuspiciousRegion(
                x=x, y=y, width=width, height=height, score=score, severity=severity,
                source="photo_replacement", reason="Portrait region has multiple forensic mismatches against the document substrate.",
            ))

    evidence = [{"message": f"Compared {len(all_features)} detected portrait region(s) with surrounding card texture.", "severity": "HIGH" if regions else "LOW"}]
    statistics = {"face_count": float(len(boxes)), "regions_flagged": float(len(regions))}
    if all_features:
        for key in all_features[0]:
            statistics[key] = float(max(features[key] for features in all_features))
    return ForensicSignal(name="photo_replacement", score=highest, confidence=None, regions=regions,
                          evidence=evidence, available=True, statistics=statistics)
