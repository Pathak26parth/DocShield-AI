"""Inspect PDF object structure and compare its text layer with raster OCR."""

from __future__ import annotations

import re
from difflib import SequenceMatcher

import pypdfium2 as pdfium

from image_tampering.forensic.config import (
    PDF_CREATOR_PRODUCER_MISMATCH_SCORE,
    PDF_FONT_TEXT_MISMATCH_SCORE,
    PDF_INCREMENTAL_UPDATE_SCORE,
    PDF_LOW_DPI_IMAGE_SCORE,
    PDF_LOW_IMAGE_DPI_THRESHOLD,
    PDF_OCR_TEXT_DIVERGENCE_SCORE,
    PDF_OCR_TEXT_MIN_CHARACTERS,
    PDF_TEXT_DIVERGENCE_MAX_SIMILARITY,
)
from image_tampering.schemas.forensic import ForensicSignal


FONT_NAME_PATTERN = re.compile(rb"/(?:BaseFont|FontName)\s*/([A-Za-z0-9+_.-]+)")
PREVIOUS_REVISION_PATTERN = re.compile(rb"/Prev\s+\d+")
PDF_TEXT_NORMALIZE_PATTERN = re.compile(r"[^A-Z0-9]+")


def _normalized_text(text: str) -> str:
    return PDF_TEXT_NORMALIZE_PATTERN.sub("", (text or "").upper())


def analyze_pdf_structure(pdf_bytes: bytes, raster_ocr_text: str | None = None) -> tuple[ForensicSignal, list[dict]]:
    """Return document-level PDF structure evidence and its findings."""
    findings: list[dict] = []
    statistics = {"page_count": 0.0, "image_count": 0.0, "font_count": 0.0, "incremental_update_markers": 0.0, "low_dpi_image_count": 0.0}
    pdf_text_parts: list[str] = []
    page_count = 0
    image_count = 0
    low_dpi_image_count = 0
    metadata: dict = {}

    try:
        document = pdfium.PdfDocument(pdf_bytes)
        try:
            page_count = len(document)
            metadata = document.get_metadata_dict() or {}
            for page_index in range(page_count):
                page = document[page_index]
                text_page = page.get_textpage()
                try:
                    pdf_text_parts.append(text_page.get_text_range() or "")
                finally:
                    text_page.close()
                for page_object in page.get_objects():
                    if isinstance(page_object, pdfium.PdfImage):
                        image_count += 1
                        try:
                            image_meta = page_object.get_metadata()
                            horizontal_dpi = float(getattr(image_meta, "horizontal_dpi", 0) or 0)
                            vertical_dpi = float(getattr(image_meta, "vertical_dpi", 0) or 0)
                            effective_dpi = min(value for value in (horizontal_dpi, vertical_dpi) if value > 0) if horizontal_dpi > 0 or vertical_dpi > 0 else 0
                            if 0 < effective_dpi < PDF_LOW_IMAGE_DPI_THRESHOLD:
                                low_dpi_image_count += 1
                                findings.append({"code": "LOW_DPI_EMBEDDED_IMAGE", "severity": "LOW", "page": page_index + 1,
                                                "message": f"Embedded image renders at approximately {effective_dpi:.0f} DPI."})
                        except Exception:
                            pass
                page.close()
        finally:
            document.close()
    except Exception as exc:
        findings.append({"code": "PDF_STRUCTURE_READ_FAILED", "severity": "LOW", "message": f"PDF structure parser could not inspect all objects ({type(exc).__name__})."})

    raw_eof_count = len(re.findall(rb"%%EOF", pdf_bytes))
    previous_revision_count = len(PREVIOUS_REVISION_PATTERN.findall(pdf_bytes))
    incremental_markers = max(0, raw_eof_count - 1) + previous_revision_count
    if incremental_markers:
        findings.append({"code": "PDF_INCREMENTAL_UPDATE", "severity": "MEDIUM",
                         "message": "PDF contains multiple end markers or a previous-revision reference, consistent with an incremental update."})

    creator = str(metadata.get("Creator") or "").strip()
    producer = str(metadata.get("Producer") or "").strip()
    if creator and producer and _normalized_text(creator) != _normalized_text(producer):
        findings.append({"code": "PDF_CREATOR_PRODUCER_MISMATCH", "severity": "LOW",
                         "message": "PDF Creator and Producer metadata identify different tools."})

    font_names = set(name.decode("latin1", errors="ignore") for name in FONT_NAME_PATTERN.findall(pdf_bytes))
    pdf_text = "\n".join(pdf_text_parts)
    has_text_layer = bool(_normalized_text(pdf_text))
    if (font_names and not has_text_layer) or (has_text_layer and not font_names):
        findings.append({"code": "PDF_FONT_TEXT_LAYER_MISMATCH", "severity": "LOW",
                         "message": "PDF font resources and extractable text-layer content do not agree."})

    normalized_pdf_text = _normalized_text(pdf_text)
    normalized_ocr_text = _normalized_text(raster_ocr_text or "")
    text_similarity = None
    if len(normalized_pdf_text) >= PDF_OCR_TEXT_MIN_CHARACTERS and len(normalized_ocr_text) >= PDF_OCR_TEXT_MIN_CHARACTERS:
        text_similarity = SequenceMatcher(None, normalized_pdf_text, normalized_ocr_text, autojunk=False).ratio()
        if text_similarity < PDF_TEXT_DIVERGENCE_MAX_SIMILARITY:
            findings.append({"code": "PDF_TEXT_OCR_DIVERGENCE", "severity": "HIGH",
                             "message": f"PDF text layer and raster OCR differ substantially (similarity {text_similarity:.2f})."})

    score = 0.0
    if incremental_markers:
        score = max(score, PDF_INCREMENTAL_UPDATE_SCORE)
    if creator and producer and _normalized_text(creator) != _normalized_text(producer):
        score = max(score, PDF_CREATOR_PRODUCER_MISMATCH_SCORE)
    if (font_names and not has_text_layer) or (has_text_layer and not font_names):
        score = max(score, PDF_FONT_TEXT_MISMATCH_SCORE)
    if low_dpi_image_count:
        score = max(score, PDF_LOW_DPI_IMAGE_SCORE)
    if text_similarity is not None and text_similarity < PDF_TEXT_DIVERGENCE_MAX_SIMILARITY:
        score = max(score, PDF_OCR_TEXT_DIVERGENCE_SCORE)

    statistics.update({
        "page_count": float(page_count),
        "image_count": float(image_count),
        "font_count": float(len(font_names)),
        "has_text_layer": float(has_text_layer),
        "incremental_update_markers": float(incremental_markers),
        "low_dpi_image_count": float(low_dpi_image_count),
        "pdf_text_characters": float(len(normalized_pdf_text)),
        "ocr_text_characters": float(len(normalized_ocr_text)),
        "text_similarity": float(text_similarity) if text_similarity is not None else -1.0,
    })
    evidence = [{"message": finding["message"], "severity": finding["severity"], "code": finding["code"]} for finding in findings]
    if not evidence:
        evidence.append({"message": f"Inspected {page_count} PDF page(s), {image_count} embedded image(s), and {len(font_names)} font resource(s).", "severity": "LOW"})
    return ForensicSignal(name="pdf_forensics", score=float(score), available=True, evidence=evidence, statistics=statistics), findings


def classify_pdf_input_class(signal: ForensicSignal) -> str:
    """Classify PDF raster origin from its structure, without camera-noise guesses."""
    statistics = signal.statistics or {}
    has_text_layer = float(statistics.get("has_text_layer", 0.0)) >= 1.0
    image_count = float(statistics.get("image_count", 0.0))
    if image_count <= 0 and float(statistics.get("page_count", 0.0)) > 0:
        return "digital_pdf"
    if has_text_layer and image_count > 0:
        return "mixed_pdf"
    if image_count > 0:
        return "scanned_pdf"
    return "unknown_pdf"

