import os
import cv2
import numpy as np
from typing import Optional
from image_tampering.schemas.forensic import ForensicSignal, SuspiciousRegion
from image_tampering.forensic.preprocessing import CoordinateMapper
from image_tampering.forensic.config import (
    ELA_QUALITIES,
    ELA_MAD_SCALE,
    ELA_MAD_FLOOR,
    ELA_ROBUST_MAX_Z,
    ELA_REGION_Z_THRESHOLD,
    ELA_ROBUST_DISPLAY_MAX,
    ELA_MIN_REGION_DIM,
    ELA_NMS_IOU_THRESHOLD,
)

def _analyze_ela_single(
    working_image_rgb: np.ndarray,
    quality: int = 95,
    coordinate_mapper: Optional[CoordinateMapper] = None,
    save_debug: bool = False,
    debug_dir: Optional[str] = None
) -> ForensicSignal:
    """
    Performs Error Level Analysis (ELA) on the working image.
    
    Algorithm:
    1. Recompress working RGB image as JPEG at the specified quality in-memory.
    2. Decompress recompressed stream and calculate absolute pixel difference against the original.
    3. Generate amplified grayscale map (scale=20) and compute statistics.
    4. Compute deterministic ELA anomaly score based on error distribution and density.
    5. Segment high-error anomalies using thresholding, morph cleanups, and contour boxes.
    6. Map detected region bounding boxes back to the original document resolution.
    7. Generate color heatmap visualization using a false-color colormap.
    """
    if working_image_rgb is None or len(working_image_rgb.shape) != 3:
        raise ValueError("Input image must be a valid 3D RGB image array.")

    # 1. JPEG Recompression (In-Memory)
    # Convert RGB to BGR for OpenCV encoding
    working_bgr = cv2.cvtColor(working_image_rgb, cv2.COLOR_RGB2BGR)
    success, encoded = cv2.imencode('.jpg', working_bgr, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not success:
        raise ValueError("JPEG in-memory recompression failed.")
    
    recompressed_bgr = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
    # Convert back to RGB for consistency with working_image_rgb
    recompressed_rgb = cv2.cvtColor(recompressed_bgr, cv2.COLOR_BGR2RGB)

    # 2. Pixel Absolute Difference
    diff = cv2.absdiff(working_image_rgb, recompressed_rgb)
    diff_gray = cv2.cvtColor(diff, cv2.COLOR_RGB2GRAY)

    # 3. Difference Amplification
    scale = 20
    ela_gray = np.clip(diff_gray.astype(np.uint16) * scale, 0, 255).astype(np.uint8)

    # 4. Statistics Calculation (computed from raw, un-amplified diff_gray)
    mean_err = float(np.mean(diff_gray))
    median_err = float(np.median(diff_gray))
    max_err = float(np.max(diff_gray))
    std_err = float(np.std(diff_gray))
    
    # High-error pixel ratio (raw difference > 10.0 out of 255)
    high_err_thresh = 10.0
    high_err_pixels = np.sum(diff_gray > high_err_thresh)
    high_err_ratio = float(high_err_pixels / diff_gray.size)

    statistics = {
        "mean_error": mean_err,
        "median_error": median_err,
        "max_error": max_err,
        "std_error": std_err,
        "high_error_ratio": high_err_ratio
    }

    # 5. Deterministic Score Formulation (0.0 to 1.0)
    # score = 40% normalized mean + 40% normalized std + 20% normalized high-error ratio
    # Normalizing caps: mean_error relative to 8.0, std_error relative to 6.0, high_error_ratio relative to 0.10
    score = 0.4 * (mean_err / 8.0) + 0.4 * (std_err / 6.0) + 0.2 * (high_err_ratio / 0.10)
    score = float(min(max(score, 0.0), 1.0))

    # 6. Suspicious Region Detection
    # Threshold the amplified grayscale ELA map (threshold = 65 to isolate true compression anomalies)
    _, thresh = cv2.threshold(ela_gray, 65, 255, cv2.THRESH_BINARY)
    
    # Morphological cleanup to merge nearby pixels and filter out stray speckles
    morph_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    morphed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, morph_kernel)
    morphed = cv2.morphologyEx(morphed, cv2.MORPH_OPEN, morph_kernel)
    
    # Connected component detection via contour analysis (using RETR_LIST to capture nested regions)
    contours, _ = cv2.findContours(morphed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    
    regions = []
    min_region_dim = 25  # Require substantial continuous patch area
    working_area = working_image_rgb.shape[0] * working_image_rgb.shape[1]
    
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        # Filter out large page-wide boxes (e.g. > 35% of page area) such as document boundaries
        if w >= min_region_dim and h >= min_region_dim and (w * h < 0.35 * working_area):
            # Regional error analysis
            roi = ela_gray[y:y+h, x:x+w]
            roi_mean = float(np.mean(roi))
            fill_ratio = float(np.mean(roi > 50))
            
            # Anomaly condition: genuine area-wide error inconsistency (> 90 raw error across solid patch)
            if roi_mean >= 90.0 and fill_ratio >= 0.25:
                if roi_mean > 140.0 and fill_ratio >= 0.40:
                    severity = "HIGH"
                elif roi_mean > 105.0:
                    severity = "MEDIUM"
                else:
                    severity = "LOW"
                    
                region_score = float(min(roi_mean / 255.0 * (1.2 + fill_ratio), 1.0))
                
                # Translate coordinates back to original image
                if coordinate_mapper:
                    orig_x, orig_y, orig_w, orig_h = coordinate_mapper.box_to_original(x, y, w, h)
                    orig_x = int(round(orig_x))
                    orig_y = int(round(orig_y))
                    orig_w = int(round(orig_w))
                    orig_h = int(round(orig_h))
                else:
                    orig_x, orig_y, orig_w, orig_h = x, y, w, h
                    
                regions.append(SuspiciousRegion(
                    x=orig_x,
                    y=orig_y,
                    width=orig_w,
                    height=orig_h,
                    score=region_score,
                    severity=severity,
                    source="ela",
                    reason=f"Localized compression inconsistency (regional mean error: {roi_mean:.1f})"
                ))

    # Sort regions by regional score descending
    regions.sort(key=lambda r: r.score, reverse=True)

    # Document-wide ELA score combines global baseline error with peak regional anomaly
    peak_regional_score = regions[0].score if regions else 0.0
    global_score = 0.4 * (mean_err / 8.0) + 0.4 * (std_err / 6.0) + 0.2 * (high_err_ratio / 0.10)
    if len(regions) > 0:
        score = float(min(max(max(global_score, 0.75 * peak_regional_score), 0.0), 1.0))
    else:
        # Uniform document compression (scale down global error on uniform pages)
        score = float(min(max(global_score * 0.45, 0.0), 0.25))

    # 7. Generate False-Color Heatmap
    heatmap = cv2.applyColorMap(ela_gray, cv2.COLORMAP_JET)

    # Save outputs if debug is active
    heatmap_rel_path = None
    map_rel_path = None
    if save_debug and debug_dir:
        os.makedirs(debug_dir, exist_ok=True)
        cv2.imwrite(os.path.join(debug_dir, "document_ela_heatmap.jpg"), heatmap)
        cv2.imwrite(os.path.join(debug_dir, "document_ela_map.png"), ela_gray)
        ai_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        try:
            rel_dir = os.path.relpath(debug_dir, ai_dir)
            if not rel_dir.startswith(".."):
                heatmap_rel_path = os.path.join(rel_dir, "document_ela_heatmap.jpg").replace("\\", "/")
                map_rel_path = os.path.join(rel_dir, "document_ela_map.png").replace("\\", "/")
            else:
                heatmap_rel_path = "outputs/debug/document_ela_heatmap.jpg"
                map_rel_path = "outputs/debug/document_ela_map.png"
        except Exception:
            heatmap_rel_path = "outputs/debug/document_ela_heatmap.jpg"
            map_rel_path = "outputs/debug/document_ela_map.png"

    # 8. Human-readable Evidence
    evidence = []
    if len(regions) > 0:
        evidence.append({
            "message": f"Potential compression inconsistency detected in {len(regions)} localized region(s).",
            "severity": "HIGH" if score > 0.4 else "MEDIUM"
        })
    else:
        evidence.append({
            "message": "ELA response is spatially uniform; consistent compression rates observed.",
            "severity": "LOW"
        })

    return ForensicSignal(
        name="ela",
        score=score,
        confidence=None,  # Do not fake confidence values; return null
        regions=regions,
        evidence=evidence,
        available=True,
        statistics=statistics,
        quality=quality,
        heatmap_path=heatmap_rel_path,
        map_path=map_rel_path
    )


def _raw_ela_map(image_rgb: np.ndarray, quality: int) -> np.ndarray:
    bgr = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2BGR)
    success, encoded = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not success:
        raise ValueError("JPEG in-memory recompression failed.")
    decoded = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
    decoded_rgb = cv2.cvtColor(decoded, cv2.COLOR_BGR2RGB)
    return cv2.cvtColor(cv2.absdiff(image_rgb, decoded_rgb), cv2.COLOR_RGB2GRAY).astype(np.float32)


def analyze_ela(
    working_image_rgb: np.ndarray,
    quality: int = 95,
    coordinate_mapper: Optional[CoordinateMapper] = None,
    save_debug: bool = False,
    debug_dir: Optional[str] = None,
    input_jpeg_quality: Optional[int] = None,
) -> ForensicSignal:
    """Analyze ELA at multiple qualities and retain the quality source for each hit."""
    if working_image_rgb is None or len(working_image_rgb.shape) != 3:
        raise ValueError("Input image must be a valid 3D RGB image array.")

    qualities = sorted(set(ELA_QUALITIES + (quality,) + ((input_jpeg_quality,) if input_jpeg_quality else ())))
    single_results = {
        q: _analyze_ela_single(working_image_rgb, quality=q, coordinate_mapper=coordinate_mapper)
        for q in qualities
    }

    raw_maps = [_raw_ela_map(working_image_rgb, q) for q in qualities]
    robust_maps = []
    for raw in raw_maps:
        median = float(np.median(raw))
        mad = float(np.median(np.abs(raw - median)))
        scale = ELA_MAD_SCALE * max(mad, ELA_MAD_FLOOR)
        robust_maps.append(np.clip((raw - median) / scale, 0.0, ELA_ROBUST_MAX_Z))
    stacked = np.stack(robust_maps, axis=0)
    quality_indices = np.argmax(stacked, axis=0)
    robust_max = np.max(stacked, axis=0)
    display_map = np.clip(robust_max * (255.0 / ELA_ROBUST_DISPLAY_MAX), 0, 255).astype(np.uint8)

    height, width = display_map.shape[:2]
    _, threshold = cv2.threshold(display_map, int(ELA_REGION_Z_THRESHOLD * (255.0 / ELA_ROBUST_DISPLAY_MAX)), 255, cv2.THRESH_BINARY)
    cleanup = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    threshold = cv2.morphologyEx(threshold, cv2.MORPH_CLOSE, cleanup)
    contours, _ = cv2.findContours(threshold, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    regions = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if w < ELA_MIN_REGION_DIM or h < ELA_MIN_REGION_DIM or w * h >= 0.35 * width * height:
            continue
        roi = robust_max[y:y + h, x:x + w]
        fill = float(np.mean(roi >= ELA_REGION_Z_THRESHOLD))
        p95 = float(np.percentile(roi, 95))
        if fill < 0.20 or p95 < ELA_REGION_Z_THRESHOLD:
            continue
        attribution = quality_indices[y:y + h, x:x + w][roi >= ELA_REGION_Z_THRESHOLD]
        quality_id = int(np.bincount(attribution, minlength=len(qualities)).argmax()) if attribution.size else 0
        produced_by = qualities[quality_id]
        score = float(min(0.95, p95 / ELA_ROBUST_DISPLAY_MAX))
        severity = "HIGH" if score >= 0.80 else "MEDIUM" if score >= 0.55 else "LOW"
        if coordinate_mapper:
            ox, oy, ow, oh = coordinate_mapper.box_to_original(x, y, w, h)
            x, y, w, h = int(round(ox)), int(round(oy)), int(round(ow)), int(round(oh))
        regions.append(SuspiciousRegion(
            x=x, y=y, width=w, height=h, score=score, severity=severity,
            source="ela", reason=f"Multi-quality ELA anomaly; quality {produced_by} produced strongest normalized response",
        ))

    # Keep the best localized hit when adjacent quality maps flag the same area.
    from image_tampering.fusion.region_fusion import compute_iou
    regions.sort(key=lambda region: region.score, reverse=True)
    merged_regions = []
    for region in regions:
        if not any(compute_iou((region.x, region.y, region.width, region.height),
                               (prior.x, prior.y, prior.width, prior.height)) >= ELA_NMS_IOU_THRESHOLD for prior in merged_regions):
            merged_regions.append(region)
    for q, result in single_results.items():
        for region in result.regions:
            region.reason = f"{region.reason} (quality {q})"
            if not any(compute_iou((region.x, region.y, region.width, region.height),
                                   (prior.x, prior.y, prior.width, prior.height)) >= ELA_NMS_IOU_THRESHOLD for prior in merged_regions):
                merged_regions.append(region)

    selected = single_results.get(quality) or max(single_results.values(), key=lambda result: result.score or 0.0)
    statistics = dict(selected.statistics or {})
    statistics.update({
        "qualities_evaluated": float(len(qualities)),
        "robust_max_z": float(np.max(robust_max)),
        "robust_median_z": float(np.median(robust_max)),
    })
    for q, result in single_results.items():
        statistics[f"quality_{q}_region_count"] = float(len(result.regions))
    evidence = [{"message": f"ELA evaluated at qualities {qualities}; each localized response records its producing quality.", "severity": "LOW"}]
    for region in merged_regions:
        if "quality " in region.reason:
            quality_text = region.reason.rsplit("quality ", 1)[1].split(" ", 1)[0].split(")", 1)[0]
            try:
                produced_quality = int(quality_text)
            except ValueError:
                produced_quality = None
            evidence_item = {"message": region.reason, "severity": region.severity}
            if produced_quality is not None:
                evidence_item["quality"] = produced_quality
            evidence.append(evidence_item)

    heatmap_path = None
    map_path = None
    if save_debug and debug_dir:
        os.makedirs(debug_dir, exist_ok=True)
        heatmap = cv2.applyColorMap(display_map, cv2.COLORMAP_JET)
        cv2.imwrite(os.path.join(debug_dir, "document_ela_heatmap.jpg"), heatmap)
        cv2.imwrite(os.path.join(debug_dir, "document_ela_map.png"), display_map)
        ai_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        try:
            rel_dir = os.path.relpath(debug_dir, ai_dir)
            if rel_dir.startswith(".."):
                heatmap_path, map_path = "outputs/debug/document_ela_heatmap.jpg", "outputs/debug/document_ela_map.png"
            else:
                heatmap_path = os.path.join(rel_dir, "document_ela_heatmap.jpg").replace("\\", "/")
                map_path = os.path.join(rel_dir, "document_ela_map.png").replace("\\", "/")
        except Exception:
            heatmap_path, map_path = "outputs/debug/document_ela_heatmap.jpg", "outputs/debug/document_ela_map.png"

    return ForensicSignal(
        name="ela",
        score=max([result.score or 0.0 for result in single_results.values()] + [max((r.score for r in regions), default=0.0)]),
        confidence=selected.confidence,
        regions=merged_regions,
        evidence=evidence,
        available=True,
        statistics=statistics,
        quality=quality,
        heatmap_path=heatmap_path or selected.heatmap_path,
        map_path=map_path or selected.map_path,
    )
