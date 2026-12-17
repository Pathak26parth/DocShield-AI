import os
import base64
import logging
import cv2
import numpy as np
from typing import Optional, Any

# Import schemas
from image_tampering.schemas.forensic import (
    ForensicResult,
    ImageInfo,
    QualityMetrics,
    RepresentationsStatus,
    Signals,
    FusionResult,
    FusionEvidence,
    FusedRegion,
    SuspiciousRegion,
    ForensicSignal
)

# Import module functions
from image_tampering.forensic.preprocessing import (
    load_and_preprocess_image,
    load_image_from_file,
    load_and_preprocess_pdf,
    is_pdf
)
from image_tampering.forensic.quality import calculate_quality_metrics, estimate_jpeg_quality
from image_tampering.forensic.representations import generate_representations

# Import skeletons
from image_tampering.forensic.ela import analyze_ela
from image_tampering.forensic.noise import analyze_noise
from image_tampering.forensic.copy_move import analyze_copy_move
from image_tampering.forensic.metadata import analyze_metadata
from image_tampering.forensic.stamp import analyze_stamps
from image_tampering.forensic.splicing import analyze_splicing
from image_tampering.forensic.pdf_forensics import (
    analyze_pdf_ela,
    analyze_pdf_noise,
    analyze_pdf_copy_move
)
from image_tampering.forensic.content_alteration import analyze_content_alteration
from image_tampering.forensic.text_tampering import analyze_text_tampering, analyze_ocr_text_consistency
from image_tampering.forensic.double_jpeg import analyze_double_jpeg
from image_tampering.forensic.photo_replacement import analyze_photo_replacement
from image_tampering.forensic.recapture import analyze_recapture
from image_tampering.forensic.reliability import estimate_forensic_reliability
from image_tampering.forensic.pdf_structure import analyze_pdf_structure, classify_pdf_input_class
from image_tampering.forensic.config import RELIABILITY_MIN
from image_tampering.forensic.config import DOUBLE_JPEG_SUPPORTED_FORMATS
from image_tampering.forensic.fusion import fuse_signals, fuse_signals_full
from image_tampering.forensic.localization import localize_suspicious_regions
from image_tampering.forensic.config import (
    MAX_WORKING_DIM,
    TILE_SIZE,
    TILE_OVERLAP,
    TILE_MAX_PIXELS,
    TILE_MAX_REGIONS_PER_DETECTOR,
    TILE_NMS_IOU_THRESHOLD,
    HEATMAP_MAX_DIM,
    HEATMAP_MAX_BASE64_BYTES,
    HEATMAP_MIN_DIM,
    HEATMAP_DOWNSCALE_FACTOR,
    HEATMAP_FILL_ALPHA,
    HEATMAP_FILL_BGR,
    HEATMAP_OUTLINE_BGR,
    HEATMAP_OUTLINE_WIDTH,
    HEATMAP_PNG_COMPRESSION,
)
from image_tampering.calibration.outcomes import classify_tampering_outcome


def _native_tiles(image: np.ndarray):
    """Yield capped native-resolution tiles and their full-image origins."""
    height, width = image.shape[:2]
    step = max(1, TILE_SIZE - TILE_OVERLAP)
    xs = list(range(0, max(1, width - TILE_SIZE + 1), step))
    ys = list(range(0, max(1, height - TILE_SIZE + 1), step))
    last_x, last_y = max(0, width - TILE_SIZE), max(0, height - TILE_SIZE)
    if not xs or xs[-1] != last_x:
        xs.append(last_x)
    if not ys or ys[-1] != last_y:
        ys.append(last_y)
    boxes = [(x, y, min(TILE_SIZE, width - x), min(TILE_SIZE, height - y)) for y in ys for x in xs]
    max_tiles = max(1, TILE_MAX_PIXELS // (TILE_SIZE * TILE_SIZE))
    if len(boxes) > max_tiles:
        indices = np.linspace(0, len(boxes) - 1, max_tiles, dtype=int)
        boxes = [boxes[i] for i in sorted(set(indices.tolist()))]
    for x, y, tile_w, tile_h in boxes:
        yield x, y, image[y:y + tile_h, x:x + tile_w]


def _not_applicable_pdf_signal(name: str, reason: str) -> ForensicSignal:
    return ForensicSignal(
        name=name,
        score=None,
        confidence=None,
        available=False,
        evidence=[{"reason": reason, "applicable": False}],
    )


def _run_on_native_tiles(image: np.ndarray, name: str, analyzer) -> ForensicSignal:
    """Run one detector per native tile and merge boxes into image coordinates."""
    from image_tampering.fusion.region_fusion import compute_iou

    tile_signals = []
    regions = []
    for x, y, tile in _native_tiles(image):
        signal = analyzer(tile)
        tile_signals.append(signal)
        for region in signal.regions or []:
            region.x += x
            region.y += y
            if region.target_x is not None:
                region.target_x += x
                region.target_y += y
            regions.append(region)
    regions.sort(key=lambda region: region.score, reverse=True)
    kept = []
    for region in regions:
        if any(compute_iou((region.x, region.y, region.width, region.height),
                           (prior.x, prior.y, prior.width, prior.height)) >= TILE_NMS_IOU_THRESHOLD for prior in kept):
            continue
        kept.append(region)
        if len(kept) >= TILE_MAX_REGIONS_PER_DETECTOR:
            break
    available_scores = [signal.score for signal in tile_signals if signal.available and signal.score is not None]
    return ForensicSignal(
        name=name,
        score=max(available_scores, default=0.0),
        confidence=max((signal.confidence or 0.0 for signal in tile_signals), default=0.0),
        regions=kept,
        evidence=[item for signal in tile_signals for item in (signal.evidence or [])],
        available=any(signal.available for signal in tile_signals),
        statistics={"native_tiles_analyzed": float(len(tile_signals)),
                    "native_tiles_with_regions": float(sum(bool(signal.regions) for signal in tile_signals))},
    )


def _merge_text_signals(base: ForensicSignal, extra: ForensicSignal) -> ForensicSignal:
    """Merge OCR character evidence into the existing text detector signal."""
    statistics = dict(base.statistics or {})
    for key, value in (extra.statistics or {}).items():
        statistics[f"ocr_{key}"] = value
    return ForensicSignal(
        name="text_tampering",
        score=max(float(base.score or 0.0), float(extra.score or 0.0)),
        confidence=max(float(base.confidence or 0.0), float(extra.confidence or 0.0)),
        regions=[*(base.regions or []), *(extra.regions or [])],
        evidence=[*(base.evidence or []), *(extra.evidence or [])],
        available=bool(base.available or extra.available),
        statistics=statistics,
        heatmap_path=base.heatmap_path,
        map_path=base.map_path,
    )


def _heatmap_overlay_base64(image_rgb: np.ndarray, regions: list[SuspiciousRegion], page: int = 1) -> Optional[str]:
    """Draw forensic regions over the source image and encode a compact PNG."""
    if image_rgb is None or image_rgb.size == 0:
        return None
    scale = min(1.0, HEATMAP_MAX_DIM / max(image_rgb.shape[:2]))
    if scale < 1.0:
        overlay = cv2.resize(image_rgb, (max(1, round(image_rgb.shape[1] * scale)), max(1, round(image_rgb.shape[0] * scale))), interpolation=cv2.INTER_AREA)
    else:
        overlay = image_rgb.copy()
    overlay = cv2.cvtColor(overlay, cv2.COLOR_RGB2BGR)
    tint = overlay.copy()
    height, width = overlay.shape[:2]
    for region in regions or []:
        if region.page is not None and region.page != page:
            continue
        x1 = max(0, min(width - 1, round(region.x * scale)))
        y1 = max(0, min(height - 1, round(region.y * scale)))
        x2 = max(x1, min(width - 1, round((region.x + region.width) * scale)))
        y2 = max(y1, min(height - 1, round((region.y + region.height) * scale)))
        cv2.rectangle(tint, (x1, y1), (x2, y2), HEATMAP_FILL_BGR, thickness=-1)
    overlay = cv2.addWeighted(tint, HEATMAP_FILL_ALPHA, overlay, 1.0 - HEATMAP_FILL_ALPHA, 0)
    for region in regions or []:
        if region.page is not None and region.page != page:
            continue
        x1 = max(0, min(width - 1, round(region.x * scale)))
        y1 = max(0, min(height - 1, round(region.y * scale)))
        x2 = max(x1, min(width - 1, round((region.x + region.width) * scale)))
        y2 = max(y1, min(height - 1, round((region.y + region.height) * scale)))
        cv2.rectangle(overlay, (x1, y1), (x2, y2), HEATMAP_OUTLINE_BGR, thickness=HEATMAP_OUTLINE_WIDTH)
    while True:
        ok, encoded = cv2.imencode(".png", overlay, [cv2.IMWRITE_PNG_COMPRESSION, HEATMAP_PNG_COMPRESSION])
        if not ok:
            return None
        if encoded.size <= HEATMAP_MAX_BASE64_BYTES or min(overlay.shape[:2]) <= HEATMAP_MIN_DIM:
            return base64.b64encode(encoded).decode("ascii")
        resized = cv2.resize(overlay, (max(1, round(overlay.shape[1] * HEATMAP_DOWNSCALE_FACTOR)), max(1, round(overlay.shape[0] * HEATMAP_DOWNSCALE_FACTOR))), interpolation=cv2.INTER_AREA)
        if resized.shape == overlay.shape:
            return base64.b64encode(encoded).decode("ascii")
        overlay = resized


DEFAULT_DEBUG_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "output")
)

def _run_forensic_pipeline_pdf(
    pdf_bytes: bytes,
    filename: str = "document.pdf",
    save_debug: bool = False,
    debug_dir: Optional[str] = None,
    ocr_text: Optional[str] = None,
    ocr_regions: Optional[list[dict[str, Any]]] = None,
    semantic_signal_count: int = 0,
    semantic_high_signal_count: int = 0,
) -> ForensicResult:
    """
    Executes forensic tampering analysis on a PDF document across all its pages
    using the existing standard image forensic pipeline for each rendered page.
    """
    if not debug_dir:
        debug_dir = DEFAULT_DEBUG_DIR

    pages_data = load_and_preprocess_pdf(
        pdf_bytes=pdf_bytes,
        filename=filename,
        max_working_dim=MAX_WORKING_DIM
    )

    pdf_debug_base = os.path.join(debug_dir, "pdf_debug") if save_debug else None
    if save_debug:
        os.makedirs(pdf_debug_base, exist_ok=True)

    # Extract Document-level metadata signal
    doc_metadata_sig = analyze_metadata(
        image_bytes=pdf_bytes,
        save_debug=save_debug,
        debug_dir=pdf_debug_base
    )
    pdf_structure_sig, pdf_findings = analyze_pdf_structure(pdf_bytes, ocr_text)
    pdf_input_class = classify_pdf_input_class(pdf_structure_sig)

    page_results = []
    all_regions: list[SuspiciousRegion] = []
    all_fused_regions: list[FusedRegion] = []

    for orig_rgb, work_rgb, mapper, page_num in pages_data:
        page_dir = os.path.join(pdf_debug_base, f"page_{page_num:03d}") if save_debug else None
        if save_debug:
            os.makedirs(page_dir, exist_ok=True)

        # Representations (identical to image pipeline)
        reps = generate_representations(work_rgb)
        grayscale = reps["grayscale"]
        hsv = reps["hsv"]
        lab = reps["lab"]
        noise_residual = reps["noise_residual"]

        # Quality (identical to image pipeline)
        quality_data = calculate_quality_metrics(grayscale)

        double_sig = ForensicSignal(
            name="double_jpeg", score=0.0, confidence=0.0, available=False,
            evidence=[{"reason": "Double-JPEG analysis requires a JPEG source image."}],
        )
        recapture_sig = _not_applicable_pdf_signal(
            "recapture", "PDF rasterization does not preserve camera or screen recapture evidence."
        )
        page_recapture_likelihood = 0.0
        if pdf_input_class == "digital_pdf":
            reason = "The PDF has an extractable text layer and no embedded page images; raster camera forensics do not apply."
            ela_sig = _not_applicable_pdf_signal("ela", reason)
            noise_sig = _not_applicable_pdf_signal("noise", reason)
            copymove_sig = _not_applicable_pdf_signal("copy_move", reason)
            photo_sig = _not_applicable_pdf_signal("photo_replacement", reason)
            stamp_sig = _not_applicable_pdf_signal("stamp", reason)
            splicing_sig = _not_applicable_pdf_signal("splicing", reason)
            alteration_sig = _not_applicable_pdf_signal("content_alteration", reason)
            text_tampering_sig = _not_applicable_pdf_signal("text_tampering", reason)
            page_reliability = 1.0
        else:
            native_tiles = (orig_rgb.shape[:2] != work_rgb.shape[:2]) and (orig_rgb.shape[0] * orig_rgb.shape[1] <= TILE_MAX_PIXELS)
            if native_tiles:
                ela_sig = _run_on_native_tiles(orig_rgb, "ela", lambda tile: analyze_pdf_ela(tile, quality=95))
                noise_sig = _run_on_native_tiles(
                    orig_rgb, "noise",
                    lambda tile: analyze_pdf_noise(tile, noise_residual=generate_representations(tile)["noise_residual"]),
                )
            else:
                ela_sig = analyze_pdf_ela(
                    working_image_rgb=work_rgb,
                    quality=95,
                    coordinate_mapper=mapper,
                    save_debug=save_debug,
                    debug_dir=page_dir
                )
                noise_sig = analyze_pdf_noise(
                    working_image_rgb=work_rgb,
                    noise_residual=noise_residual,
                    coordinate_mapper=mapper,
                    save_debug=save_debug,
                    debug_dir=page_dir
                )
            copymove_sig = analyze_pdf_copy_move(
                working_image_rgb=work_rgb,
                coordinate_mapper=mapper,
                save_debug=save_debug,
                debug_dir=page_dir
            )
            photo_sig = analyze_photo_replacement(work_rgb, coordinate_mapper=mapper)
            page_reliability = estimate_forensic_reliability(
                orig_rgb.shape[1], orig_rgb.shape[0], quality_data["blur_detected"], None, 0.0,
            )
            stamp_sig = analyze_stamps(
                working_image_rgb=work_rgb,
                grayscale=grayscale,
                hsv=hsv,
                lab=lab,
                noise_residual=noise_residual,
                coordinate_mapper=mapper,
                ela_regions=ela_sig.regions if ela_sig else [],
                noise_regions=noise_sig.regions if noise_sig else [],
                copy_move_regions=copymove_sig.regions if copymove_sig else [],
                save_debug=save_debug,
                debug_dir=page_dir
            )
            if native_tiles:
                splicing_sig = _run_on_native_tiles(orig_rgb, "splicing", lambda tile: analyze_splicing(tile, original_image_rgb=tile))
                alteration_sig = _run_on_native_tiles(orig_rgb, "content_alteration", lambda tile: analyze_content_alteration(tile, **generate_representations(tile)))
                text_tampering_sig = _run_on_native_tiles(orig_rgb, "text_tampering", lambda tile: analyze_text_tampering(tile, **generate_representations(tile)))
            else:
                splicing_sig = analyze_splicing(
                    working_image_rgb=work_rgb,
                    original_image_rgb=orig_rgb,
                    coordinate_mapper=mapper,
                    save_debug=save_debug,
                    debug_dir=page_dir
                )
                alteration_sig = analyze_content_alteration(
                    working_image_rgb=work_rgb,
                    grayscale=grayscale,
                    hsv=hsv,
                    lab=lab,
                    noise_residual=noise_residual,
                    coordinate_mapper=mapper,
                    save_debug=save_debug,
                    debug_dir=page_dir
                )
                text_tampering_sig = analyze_text_tampering(
                    working_image_rgb=work_rgb,
                    grayscale=grayscale,
                    hsv=hsv,
                    lab=lab,
                    noise_residual=noise_residual,
                    coordinate_mapper=mapper,
                    save_debug=save_debug,
                    debug_dir=page_dir
                )

        if pdf_input_class != "digital_pdf":
            ocr_consistency_sig = analyze_ocr_text_consistency(
                orig_rgb,
                ocr_regions,
                ocr_text if page_num == 1 else None,
                page=page_num,
            )
            text_tampering_sig = _merge_text_signals(text_tampering_sig, ocr_consistency_sig)

        # Tag page on detector regions
        for sig in [ela_sig, noise_sig, copymove_sig, stamp_sig, splicing_sig, alteration_sig, text_tampering_sig, double_sig, photo_sig]:
            if sig and sig.regions:
                for r in sig.regions:
                    r.page = page_num

        page_signals = Signals(
            ela=ela_sig,
            noise=noise_sig,
            copy_move=copymove_sig,
            metadata=doc_metadata_sig,
            stamp=stamp_sig,
            splicing=splicing_sig,
            content_alteration=alteration_sig,
            text_tampering=text_tampering_sig,
            double_jpeg=double_sig,
            photo_replacement=photo_sig,
            recapture=recapture_sig,
            pdf_forensics=pdf_structure_sig,
            pdf_input_class=pdf_input_class,
            image_width=orig_rgb.shape[1],
            image_height=orig_rgb.shape[0],
            image_format="PDF",
            forensic_reliability=page_reliability,
            semantic_signal_count=semantic_signal_count,
            semantic_high_signal_count=semantic_high_signal_count,
        )

        page_regions = localize_suspicious_regions(
            ela_regions=ela_sig.regions if (ela_sig and ela_sig.available) else [],
            noise_regions=noise_sig.regions if (noise_sig and noise_sig.available) else [],
            copy_move_regions=copymove_sig.regions if (copymove_sig and copymove_sig.available) else [],
            stamp_regions=stamp_sig.regions if (stamp_sig and stamp_sig.available) else [],
            splicing_regions=splicing_sig.regions if (splicing_sig and splicing_sig.available) else [],
            content_alteration_regions=alteration_sig.regions if (alteration_sig and alteration_sig.available) else [],
            text_tampering_regions=text_tampering_sig.regions if (text_tampering_sig and text_tampering_sig.available) else [],
            double_jpeg_regions=double_sig.regions if (double_sig and double_sig.available) else [],
            photo_replacement_regions=photo_sig.regions if (photo_sig and photo_sig.available) else [],
            overlap_threshold=0.3,
            working_image_rgb=work_rgb,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=page_dir,
            page=page_num
        )

        for r in page_regions:
            r.page = page_num

        page_fusion_res = fuse_signals_full(page_signals, page_regions, page=page_num)

        # Log detailed diagnostics for this page
        cm_stats = (copymove_sig.statistics or {}) if copymove_sig else {}
        format_score = lambda signal: f"{float(signal.score):.4f}" if signal and signal.score is not None else "n/a"
        logging.getLogger(__name__).info(
            f"[PDF PAGE DIAGNOSTICS] Page: {page_num} | "
            f"Orig Dim: {orig_rgb.shape[1]}x{orig_rgb.shape[0]} | "
            f"Work Dim: {work_rgb.shape[1]}x{work_rgb.shape[0]} | "
            f"Scale: {mapper.scale_x:.2f} | Format: PDF | "
            f"ELA: {format_score(ela_sig)} | Noise: {format_score(noise_sig)} | "
            f"CM: {format_score(copymove_sig)} (kp={cm_stats.get('keypoints', 0)}, cands={cm_stats.get('candidate_matches', 0)}, verified={cm_stats.get('verified_matches', 0)}, clusters={cm_stats.get('clusters', 0)}, largest={cm_stats.get('largest_cluster', 0)}) | "
            f"Splicing: {format_score(splicing_sig)} | ContentAlt: {format_score(alteration_sig)} | TextTampering: {format_score(text_tampering_sig)} | Stamp: {format_score(stamp_sig)} | "
            f"Metadata: {format_score(doc_metadata_sig)} | Page Score: {page_fusion_res.score:.4f} ({page_fusion_res.risk_level})"
        )

        if save_debug and page_dir:
            working_bgr = cv2.cvtColor(work_rgb, cv2.COLOR_RGB2BGR)
            cv2.imwrite(os.path.join(page_dir, "rendered.png"), working_bgr)
            cv2.imwrite(os.path.join(page_dir, "document_gray.jpg"), grayscale)
            cv2.imwrite(os.path.join(page_dir, "document_noise_residual.jpg"), noise_residual)

        all_regions.extend(page_regions)
        if page_fusion_res.evidence and page_fusion_res.evidence.fused_regions:
            all_fused_regions.extend(page_fusion_res.evidence.fused_regions)

        page_results.append({
            "page_num": page_num,
            "orig_rgb": orig_rgb,
            "work_rgb": work_rgb,
            "quality_data": quality_data,
            "forensic_reliability": page_reliability,
            "signals": page_signals,
            "regions": page_regions,
            "fusion": page_fusion_res
        })

    # Select the page with the highest tampering / fusion score
    best_page = max(page_results, key=lambda p: (p["fusion"].score or 0.0))
    best_score = best_page["fusion"].score or 0.0
    best_overall_score = best_page["fusion"].evidence.overall_score if best_page["fusion"].evidence else int(round(best_score * 100))
    best_risk_level = best_page["fusion"].risk_level or "LOW"

    # Identify suspicious pages
    suspicious_pages = [p["page_num"] for p in page_results if (p["fusion"].score or 0.0) >= 0.5]

    # Re-index all fused regions with unique IDs
    for idx, fr in enumerate(all_fused_regions):
        fr.region_id = f"R{idx + 1:03d}"

    # Build document-level explanations
    if len(page_results) > 1:
        doc_explanations = []
        if suspicious_pages:
            doc_explanations.append(f"Suspicious page(s) detected: {', '.join(str(pn) for pn in suspicious_pages)} out of {len(page_results)} total page(s).")
        for p in page_results:
            p_score = p["fusion"].score or 0.0
            p_exps = p["fusion"].evidence.explanations if p["fusion"].evidence else []
            if p_score >= 0.3 or p_exps:
                for exp in p_exps:
                    doc_explanations.append(f"Page {p['page_num']}: {exp}")
        if not doc_explanations:
            doc_explanations = best_page["fusion"].evidence.explanations if best_page["fusion"].evidence else []
    else:
        doc_explanations = best_page["fusion"].evidence.explanations if best_page["fusion"].evidence else []

    doc_evidence = FusionEvidence(
        overall_score=best_overall_score,
        overall_level=best_risk_level,
        signals=best_page["fusion"].evidence.signals if best_page["fusion"].evidence else {},
        fused_regions=all_fused_regions,
        explanations=doc_explanations,
        detectors_available=best_page["fusion"].evidence.detectors_available if best_page["fusion"].evidence else [],
        detectors_unavailable=best_page["fusion"].evidence.detectors_unavailable if best_page["fusion"].evidence else [],
        conflict_detected=best_page["fusion"].evidence.conflict_detected if best_page["fusion"].evidence else False,
        conflict_note=best_page["fusion"].evidence.conflict_note if best_page["fusion"].evidence else None,
        model_probability=best_page["fusion"].evidence.model_probability if best_page["fusion"].evidence else None,
        model_version=best_page["fusion"].evidence.model_version if best_page["fusion"].evidence else None,
        operating_threshold=best_page["fusion"].evidence.operating_threshold if best_page["fusion"].evidence else None,
        top_contributing_signals=best_page["fusion"].evidence.top_contributing_signals if best_page["fusion"].evidence else [],
    )

    doc_fusion = FusionResult(
        score=best_score,
        confidence=None,
        risk_level=best_risk_level,
        evidence=doc_evidence
    )

    # Document ImageInfo
    primary_orig = pages_data[0][0]
    primary_work = pages_data[0][1]
    orig_h, orig_w = primary_orig.shape[:2]
    work_h, work_w = primary_work.shape[:2]

    # Combine signals: select the strongest signal for each detector across pages
    def pick_strongest_signal(sig_name: str) -> Optional[ForensicSignal]:
        candidates = [getattr(p["signals"], sig_name) for p in page_results if getattr(p["signals"], sig_name) is not None]
        if not candidates:
            return None
        best_sig = max(candidates, key=lambda s: (s.score or 0.0))
        combined_regions = []
        for s in candidates:
            if s.regions:
                combined_regions.extend(s.regions)
        return ForensicSignal(
            name=best_sig.name,
            score=best_sig.score,
            confidence=best_sig.confidence,
            regions=combined_regions,
            evidence=best_sig.evidence,
            available=best_sig.available,
            stamp_detected=best_sig.stamp_detected,
            statistics=best_sig.statistics,
            quality=best_sig.quality,
            heatmap_path=best_sig.heatmap_path,
            map_path=best_sig.map_path
        )

    doc_signals = Signals(
        ela=pick_strongest_signal("ela"),
        noise=pick_strongest_signal("noise"),
        copy_move=pick_strongest_signal("copy_move"),
        metadata=doc_metadata_sig,
        stamp=pick_strongest_signal("stamp"),
        splicing=pick_strongest_signal("splicing"),
        content_alteration=pick_strongest_signal("content_alteration"),
        text_tampering=pick_strongest_signal("text_tampering"),
        double_jpeg=pick_strongest_signal("double_jpeg"),
        photo_replacement=pick_strongest_signal("photo_replacement"),
        recapture=pick_strongest_signal("recapture"),
        pdf_forensics=pdf_structure_sig,
        pdf_input_class=pdf_input_class,
    )

    recapture_likelihood = float((doc_signals.recapture.statistics or {}).get("recapture_likelihood", 0.0)) if doc_signals.recapture else 0.0
    forensic_reliability = best_page["forensic_reliability"]
    forensic_status = "UNRELIABLE" if forensic_reliability < RELIABILITY_MIN and best_risk_level == "LOW" else "RELIABLE"
    doc_signals.image_width = orig_w
    doc_signals.image_height = orig_h
    doc_signals.image_format = "PDF"
    doc_signals.forensic_reliability = forensic_reliability
    doc_signals.semantic_signal_count = semantic_signal_count
    doc_signals.semantic_high_signal_count = semantic_high_signal_count
    outcome, outcome_source = classify_tampering_outcome(doc_fusion, forensic_status, semantic_signal_count)

    return ForensicResult(
        image=ImageInfo(
            width=orig_w,
            height=orig_h,
            channels=3,
            format="PDF",
            working_width=work_w,
            working_height=work_h
        ),
        quality=QualityMetrics(
            brightness=best_page["quality_data"]["brightness"],
            contrast=best_page["quality_data"]["contrast"],
            sharpness=best_page["quality_data"]["sharpness"],
            blur_detected=best_page["quality_data"]["blur_detected"]
        ),
        representations=RepresentationsStatus(
            grayscale=True,
            hsv=True,
            lab=True,
            noise_residual=True
        ),
        regions=all_regions,
        signals=doc_signals,
        fusion=doc_fusion,
        forensic_reliability=forensic_reliability,
        recapture_likelihood=recapture_likelihood,
        forensic_status=forensic_status,
        outcome=outcome,
        outcome_source=outcome_source,
        pdf_forensics=pdf_findings,
        pdf_input_class=pdf_input_class,
        heatmap_overlay_base64=_heatmap_overlay_base64(best_page["orig_rgb"], best_page["regions"], best_page["page_num"]),
    )

def run_forensic_pipeline(
    image_bytes: bytes,
    filename: str = "image.jpg",
    save_debug: bool = False,
    debug_dir: Optional[str] = None,
    ocr_text: Optional[str] = None,
    semantic_signal_count: int = 0,
    semantic_high_signal_count: int = 0,
    ocr_regions: Optional[list[dict[str, Any]]] = None,
) -> ForensicResult:
    """
    Executes forensic tampering analysis on the provided image or PDF bytes.
    """
    if not debug_dir:
        debug_dir = DEFAULT_DEBUG_DIR

    # PDF detection
    if is_pdf(image_bytes, filename):
        return _run_forensic_pipeline_pdf(
            pdf_bytes=image_bytes,
            filename=filename,
            save_debug=save_debug,
            debug_dir=debug_dir,
            ocr_text=ocr_text,
            ocr_regions=ocr_regions,
            semantic_signal_count=semantic_signal_count,
            semantic_high_signal_count=semantic_high_signal_count,
        )

    # 1. Load and Preprocess Image
    original_rgb, working_rgb, mapper, img_format = load_and_preprocess_image(
        image_bytes=image_bytes,
        filename=filename,
        max_working_dim=MAX_WORKING_DIM,
    )

    # Dimensions
    orig_h, orig_w = original_rgb.shape[:2]
    work_h, work_w = working_rgb.shape[:2]
    channels = original_rgb.shape[2] if len(original_rgb.shape) == 3 else 1

    # 2. Extract Color Space Representations & Noise Residual
    reps = generate_representations(working_rgb)
    grayscale = reps["grayscale"]
    hsv = reps["hsv"]
    lab = reps["lab"]
    noise_residual = reps["noise_residual"]

    # 3. Quality Analysis (Laplacian Variance, brightness, contrast)
    quality_data = calculate_quality_metrics(grayscale)
    jpeg_quality = estimate_jpeg_quality(image_bytes) if img_format.upper() in {"JPEG", "JPG"} else None

    # High-resolution source pixels are analyzed in capped overlapping tiles;
    # the downscaled image remains the SIFT and display working copy.
    native_tiles = (orig_h != work_h or orig_w != work_w) and (orig_h * orig_w <= TILE_MAX_PIXELS)
    if native_tiles:
        ela_sig = _run_on_native_tiles(
            original_rgb, "ela", lambda tile: analyze_ela(tile, quality=95, input_jpeg_quality=jpeg_quality)
        )
        noise_sig = _run_on_native_tiles(
            original_rgb, "noise",
            lambda tile: analyze_noise(tile, noise_residual=generate_representations(tile)["noise_residual"]),
        )
    else:
        ela_sig = analyze_ela(
            working_image_rgb=working_rgb,
            quality=95,
            input_jpeg_quality=jpeg_quality,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=debug_dir
        )
        noise_sig = analyze_noise(
            working_image_rgb=working_rgb,
            noise_residual=noise_residual,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=debug_dir
        )
    copymove_sig = analyze_copy_move(
        working_image_rgb=working_rgb,
        coordinate_mapper=mapper,
        save_debug=save_debug,
        debug_dir=debug_dir
    )
    metadata_sig = analyze_metadata(
        image_bytes=image_bytes,
        save_debug=save_debug,
        debug_dir=debug_dir
    )
    if img_format.upper() in DOUBLE_JPEG_SUPPORTED_FORMATS:
        double_jpeg_image = original_rgb if original_rgb.shape[0] * original_rgb.shape[1] <= TILE_MAX_PIXELS else working_rgb
        double_sig = analyze_double_jpeg(
            working_image_rgb=double_jpeg_image,
            coordinate_mapper=None if double_jpeg_image is original_rgb else mapper,
            save_debug=save_debug,
            debug_dir=debug_dir,
        )
    else:
        double_sig = ForensicSignal(
            name="double_jpeg", score=0.0, confidence=0.0, available=False,
            evidence=[{"reason": "Double-JPEG analysis requires a JPEG source image."}],
        )
    photo_sig = analyze_photo_replacement(working_rgb, coordinate_mapper=mapper)
    recapture_sig = analyze_recapture(working_rgb)
    recapture_likelihood = float((recapture_sig.statistics or {}).get("recapture_likelihood", 0.0))
    forensic_reliability = estimate_forensic_reliability(
        orig_w, orig_h, quality_data["blur_detected"], jpeg_quality, recapture_likelihood,
    )
    
    # Stamp detector needs access to all representations and existing signals for cross-checks
    stamp_sig = analyze_stamps(
        working_image_rgb=working_rgb,
        grayscale=grayscale,
        hsv=hsv,
        lab=lab,
        noise_residual=noise_residual,
        coordinate_mapper=mapper,
        ela_regions=ela_sig.regions if ela_sig else [],
        noise_regions=noise_sig.regions if noise_sig else [],
        copy_move_regions=copymove_sig.regions if copymove_sig else [],
        save_debug=save_debug,
        debug_dir=debug_dir
    )
    if native_tiles:
        splicing_sig = _run_on_native_tiles(
            original_rgb, "splicing", lambda tile: analyze_splicing(tile, original_image_rgb=tile)
        )
        alteration_sig = _run_on_native_tiles(
            original_rgb, "content_alteration",
            lambda tile: analyze_content_alteration(tile, **generate_representations(tile)),
        )
        text_tampering_sig = _run_on_native_tiles(
            original_rgb, "text_tampering",
            lambda tile: analyze_text_tampering(tile, **generate_representations(tile)),
        )
    else:
        splicing_sig = analyze_splicing(
            working_image_rgb=working_rgb,
            original_image_rgb=original_rgb,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=debug_dir
        )
        alteration_sig = analyze_content_alteration(
            working_image_rgb=working_rgb,
            grayscale=grayscale,
            hsv=hsv,
            lab=lab,
            noise_residual=noise_residual,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=debug_dir
        )
        text_tampering_sig = analyze_text_tampering(
            working_image_rgb=working_rgb,
            grayscale=grayscale,
            hsv=hsv,
            lab=lab,
            noise_residual=noise_residual,
            coordinate_mapper=mapper,
            save_debug=save_debug,
            debug_dir=debug_dir
        )

    ocr_consistency_sig = analyze_ocr_text_consistency(original_rgb, ocr_regions, ocr_text, page=1)
    text_tampering_sig = _merge_text_signals(text_tampering_sig, ocr_consistency_sig)

    # Bundle all signals
    signals = Signals(
        ela=ela_sig,
        noise=noise_sig,
        copy_move=copymove_sig,
        metadata=metadata_sig,
        stamp=stamp_sig,
        splicing=splicing_sig,
        content_alteration=alteration_sig,
        text_tampering=text_tampering_sig,
        double_jpeg=double_sig,
        photo_replacement=photo_sig,
        recapture=recapture_sig,
        image_width=orig_w,
        image_height=orig_h,
        image_format=img_format,
        forensic_reliability=forensic_reliability,
        semantic_signal_count=semantic_signal_count,
        semantic_high_signal_count=semantic_high_signal_count,
    )

    # 5. Phase-7: Unified suspicious region localization
    regions = localize_suspicious_regions(
        ela_regions=ela_sig.regions if (ela_sig and ela_sig.available) else [],
        noise_regions=noise_sig.regions if (noise_sig and noise_sig.available) else [],
        copy_move_regions=copymove_sig.regions if (copymove_sig and copymove_sig.available) else [],
        stamp_regions=stamp_sig.regions if (stamp_sig and stamp_sig.available) else [],
        splicing_regions=splicing_sig.regions if (splicing_sig and splicing_sig.available) else [],
        content_alteration_regions=alteration_sig.regions if (alteration_sig and alteration_sig.available) else [],
        text_tampering_regions=text_tampering_sig.regions if (text_tampering_sig and text_tampering_sig.available) else [],
        double_jpeg_regions=double_sig.regions if (double_sig and double_sig.available) else [],
        photo_replacement_regions=photo_sig.regions if (photo_sig and photo_sig.available) else [],
        overlap_threshold=0.3,
        working_image_rgb=working_rgb,
        coordinate_mapper=mapper,
        save_debug=save_debug,
        debug_dir=debug_dir,
        page=1
    )

    # 6. Phase-8: Evidence Fusion (full, with region attribution)
    fusion_res = fuse_signals_full(signals, regions, page=1)

    # 7. Save Debug outputs if requested
    if save_debug:
        os.makedirs(debug_dir, exist_ok=True)
        
        # Convert RGB to BGR for OpenCV saving
        working_bgr = cv2.cvtColor(working_rgb, cv2.COLOR_RGB2BGR)
        cv2.imwrite(os.path.join(debug_dir, "document_processed.jpg"), working_bgr)
        cv2.imwrite(os.path.join(debug_dir, "document_gray.jpg"), grayscale)
        cv2.imwrite(os.path.join(debug_dir, "document_noise_residual.jpg"), noise_residual)

    forensic_status = "UNRELIABLE" if forensic_reliability < RELIABILITY_MIN and fusion_res.risk_level == "LOW" else "RELIABLE"
    outcome, outcome_source = classify_tampering_outcome(fusion_res, forensic_status, semantic_signal_count)

    # Assemble and return results
    return ForensicResult(
        image=ImageInfo(
            width=orig_w,
            height=orig_h,
            channels=channels,
            format=img_format,
            working_width=work_w,
            working_height=work_h
        ),
        quality=QualityMetrics(
            brightness=quality_data["brightness"],
            contrast=quality_data["contrast"],
            sharpness=quality_data["sharpness"],
            blur_detected=quality_data["blur_detected"]
        ),
        representations=RepresentationsStatus(
            grayscale=True,
            hsv=True,
            lab=True,
            noise_residual=True
        ),
        regions=regions,
        signals=signals,
        fusion=fusion_res,
        forensic_reliability=forensic_reliability,
        recapture_likelihood=recapture_likelihood,
        forensic_status=forensic_status,
        outcome=outcome,
        outcome_source=outcome_source,
        heatmap_overlay_base64=_heatmap_overlay_base64(original_rgb, regions),
    )


def run_forensic_pipeline_from_file(
    filepath: str,
    save_debug: bool = False,
    debug_dir: Optional[str] = None
) -> ForensicResult:
    """
    Convenience wrapper to run the forensic pipeline on an image or PDF file path.
    """
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"File not found: {filepath}")
    with open(filepath, 'rb') as f:
        image_bytes = f.read()
    return run_forensic_pipeline(
        image_bytes=image_bytes,
        filename=os.path.basename(filepath),
        save_debug=save_debug,
        debug_dir=debug_dir
    )
