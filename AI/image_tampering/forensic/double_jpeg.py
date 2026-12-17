"""Tile-level double-JPEG and 8x8 block-grid inconsistency analysis."""

from __future__ import annotations

import os
from typing import Optional

import cv2
import numpy as np

from image_tampering.forensic.config import (
    DOUBLE_JPEG_TILE_SIZE,
    DOUBLE_JPEG_TILE_OVERLAP,
    DOUBLE_JPEG_MAX_TILES,
    DOUBLE_JPEG_MIN_BLOCKS,
    DOUBLE_JPEG_PERIOD_MIN,
    DOUBLE_JPEG_PERIOD_MAX,
    DOUBLE_JPEG_PERIODICITY_MIN,
    DOUBLE_JPEG_ROBUST_Z_THRESHOLD,
    DOUBLE_JPEG_GRID_CONFIDENCE_MIN,
    DOUBLE_JPEG_GRID_MISMATCH_SCORE,
)
from image_tampering.forensic.preprocessing import CoordinateMapper
from image_tampering.schemas.forensic import ForensicSignal, SuspiciousRegion

DCT_BLOCK_SIZE = 8
DCT_COEFFICIENT_POSITIONS = ((0, 1), (1, 0), (1, 1))
DCT_HISTOGRAM_MIN = -128
DCT_HISTOGRAM_MAX = 128
DCT_HISTOGRAM_BINS = DCT_HISTOGRAM_MAX - DCT_HISTOGRAM_MIN
GRID_OFFSETS = 8
REGION_SEVERITY_HIGH = 0.80
REGION_SEVERITY_MEDIUM = 0.58


def _dct_matrix() -> np.ndarray:
    idx = np.arange(DCT_BLOCK_SIZE, dtype=np.float32)
    freq = idx[:, None]
    matrix = np.cos((2 * idx[None, :] + 1) * freq * np.pi / (2 * DCT_BLOCK_SIZE))
    matrix[0] *= np.sqrt(1 / DCT_BLOCK_SIZE)
    matrix[1:] *= np.sqrt(2 / DCT_BLOCK_SIZE)
    return matrix.astype(np.float32)


DCT_MATRIX = _dct_matrix()


def _periodicity(gray: np.ndarray) -> float:
    height = gray.shape[0] // DCT_BLOCK_SIZE * DCT_BLOCK_SIZE
    width = gray.shape[1] // DCT_BLOCK_SIZE * DCT_BLOCK_SIZE
    if height < DCT_BLOCK_SIZE or width < DCT_BLOCK_SIZE:
        return 0.0
    blocks = gray[:height, :width].astype(np.float32).reshape(
        height // DCT_BLOCK_SIZE, DCT_BLOCK_SIZE, width // DCT_BLOCK_SIZE, DCT_BLOCK_SIZE
    ).transpose(0, 2, 1, 3).reshape(-1, DCT_BLOCK_SIZE, DCT_BLOCK_SIZE)
    if len(blocks) < DOUBLE_JPEG_MIN_BLOCKS:
        return 0.0
    blocks -= 128.0
    coeffs = DCT_MATRIX @ blocks @ DCT_MATRIX.T
    values = np.concatenate([np.rint(coeffs[:, y, x]) for y, x in DCT_COEFFICIENT_POSITIONS])
    hist, _ = np.histogram(values, bins=DCT_HISTOGRAM_BINS, range=(DCT_HISTOGRAM_MIN, DCT_HISTOGRAM_MAX))
    centered = hist.astype(np.float32) - float(np.mean(hist))
    power = np.abs(np.fft.rfft(centered))
    power[0] = 0
    total_power = float(np.sum(power)) + 1e-6
    period_scores = []
    for period in range(DOUBLE_JPEG_PERIOD_MIN, DOUBLE_JPEG_PERIOD_MAX + 1):
        bin_index = round(len(hist) / period)
        if 1 <= bin_index < len(power):
            period_scores.append(float(power[bin_index] / total_power))
    return max(period_scores, default=0.0)


def _grid_offset(gray: np.ndarray) -> tuple[tuple[int, int], float]:
    vertical = np.abs(np.diff(gray.astype(np.float32), axis=1)).mean(axis=0)
    horizontal = np.abs(np.diff(gray.astype(np.float32), axis=0)).mean(axis=1)
    scores = []
    for offset in range(GRID_OFFSETS):
        v = vertical[offset::GRID_OFFSETS]
        h = horizontal[offset::GRID_OFFSETS]
        scores.append((float(v.mean()) if v.size else 0.0, float(h.mean()) if h.size else 0.0))
    score_array = np.asarray(scores, dtype=np.float32)
    best_x = int(np.argmax(score_array[:, 0]))
    best_y = int(np.argmax(score_array[:, 1]))
    x_values = np.sort(score_array[:, 0])
    y_values = np.sort(score_array[:, 1])
    x_conf = float((x_values[-1] - x_values[-2]) / (float(x_values.mean()) + 1e-6))
    y_conf = float((y_values[-1] - y_values[-2]) / (float(y_values.mean()) + 1e-6))
    # A real 8x8 JPEG grid should be visible in both axes. A strong single-axis
    # edge rhythm is common in text lines and table rules and is not enough.
    return (best_x, best_y), min(x_conf, y_conf)


def _tiles(image: np.ndarray):
    height, width = image.shape[:2]
    step = DOUBLE_JPEG_TILE_SIZE - DOUBLE_JPEG_TILE_OVERLAP
    xs = list(range(0, max(1, width - DOUBLE_JPEG_TILE_SIZE + 1), step))
    ys = list(range(0, max(1, height - DOUBLE_JPEG_TILE_SIZE + 1), step))
    last_x, last_y = max(0, width - DOUBLE_JPEG_TILE_SIZE), max(0, height - DOUBLE_JPEG_TILE_SIZE)
    if xs[-1] != last_x:
        xs.append(last_x)
    if ys[-1] != last_y:
        ys.append(last_y)
    boxes = [(x, y, min(DOUBLE_JPEG_TILE_SIZE, width - x), min(DOUBLE_JPEG_TILE_SIZE, height - y)) for y in ys for x in xs]
    if len(boxes) > DOUBLE_JPEG_MAX_TILES:
        boxes = [boxes[index] for index in np.linspace(0, len(boxes) - 1, DOUBLE_JPEG_MAX_TILES, dtype=int)]
    return boxes


def analyze_double_jpeg(
    working_image_rgb: np.ndarray,
    coordinate_mapper: Optional[CoordinateMapper] = None,
    save_debug: bool = False,
    debug_dir: Optional[str] = None,
) -> ForensicSignal:
    if working_image_rgb is None or working_image_rgb.ndim != 3:
        return ForensicSignal(name="double_jpeg", score=0.0, available=False)
    height, width = working_image_rgb.shape[:2]
    gray = cv2.cvtColor(working_image_rgb, cv2.COLOR_RGB2GRAY)
    records = []
    for x, y, tile_w, tile_h in _tiles(working_image_rgb):
        tile = gray[y:y + tile_h, x:x + tile_w]
        offset, grid_confidence = _grid_offset(tile)
        periodicity = _periodicity(tile)
        records.append({"x": x, "y": y, "w": tile_w, "h": tile_h, "offset": offset,
                        "grid_confidence": grid_confidence, "periodicity": periodicity})

    confident_offsets = [record["offset"] for record in records if record["grid_confidence"] >= DOUBLE_JPEG_GRID_CONFIDENCE_MIN]
    dominant_offset = max(set(confident_offsets), key=confident_offsets.count) if confident_offsets else None
    periodic_values = np.asarray([record["periodicity"] for record in records], dtype=np.float32)
    median = float(np.median(periodic_values)) if periodic_values.size else 0.0
    mad = float(np.median(np.abs(periodic_values - median))) if periodic_values.size else 0.0
    robust_scale = max(1.4826 * mad, 0.02)

    regions = []
    heatmap = np.zeros((height, width), dtype=np.uint8)
    per_tile_scores = []
    for record in records:
        periodic_z = max(0.0, (record["periodicity"] - median) / robust_scale)
        grid_mismatch = (
            dominant_offset is not None
            and record["offset"] != dominant_offset
            and record["grid_confidence"] >= DOUBLE_JPEG_GRID_CONFIDENCE_MIN
        )
        periodic_hit = record["periodicity"] >= DOUBLE_JPEG_PERIODICITY_MIN and periodic_z >= DOUBLE_JPEG_ROBUST_Z_THRESHOLD
        score = DOUBLE_JPEG_GRID_MISMATCH_SCORE + min(0.25, record["grid_confidence"]) if grid_mismatch else min(0.95, periodic_z / 8.0) if periodic_hit else 0.0
        per_tile_scores.append(float(score))
        if score <= 0.0:
            continue
        x, y, w, h = record["x"], record["y"], record["w"], record["h"]
        if coordinate_mapper:
            x, y, w, h = coordinate_mapper.box_to_original(x, y, w, h)
            x, y, w, h = int(round(x)), int(round(y)), int(round(w)), int(round(h))
        severity = "HIGH" if score >= REGION_SEVERITY_HIGH else "MEDIUM" if score >= REGION_SEVERITY_MEDIUM else "LOW"
        kind = "8x8 grid-offset mismatch" if grid_mismatch else "DCT histogram periodicity outlier"
        regions.append(SuspiciousRegion(x=x, y=y, width=w, height=h, score=float(min(score, 1.0)), severity=severity,
                                        source="double_jpeg", reason=f"{kind}; tile offset={record['offset']} periodicity={record['periodicity']:.3f}"))
        heatmap[record["y"]:record["y"] + record["h"], record["x"]:record["x"] + record["w"]] = int(min(255, score * 255))

    score = max(per_tile_scores, default=0.0)
    heatmap_path = None
    map_path = None
    if save_debug and debug_dir:
        os.makedirs(debug_dir, exist_ok=True)
        overlay = cv2.addWeighted(cv2.cvtColor(working_image_rgb, cv2.COLOR_RGB2BGR), 0.72,
                                  cv2.applyColorMap(heatmap, cv2.COLORMAP_JET), 0.28, 0)
        cv2.imwrite(os.path.join(debug_dir, "document_double_jpeg_heatmap.jpg"), overlay)
        cv2.imwrite(os.path.join(debug_dir, "document_double_jpeg_map.png"), heatmap)
        heatmap_path, map_path = os.path.join(debug_dir, "document_double_jpeg_heatmap.jpg"), os.path.join(debug_dir, "document_double_jpeg_map.png")
    return ForensicSignal(
        name="double_jpeg", score=float(score), confidence=None, regions=regions,
        evidence=[{"message": f"Analyzed {len(records)} tiles for DCT periodicity and JPEG grid offsets.", "severity": "LOW"}],
        available=True,
        statistics={"tiles_analyzed": float(len(records)), "tiles_flagged": float(len(regions)),
                    "dominant_grid_x": float(dominant_offset[0]) if dominant_offset else -1.0,
                    "dominant_grid_y": float(dominant_offset[1]) if dominant_offset else -1.0,
                    "median_dct_periodicity": median},
        heatmap_path=heatmap_path, map_path=map_path,
    )
