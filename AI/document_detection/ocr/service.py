from __future__ import annotations
import io
from PIL import Image
from document_detection.ocr.base import BaseOCREngine
from document_detection.ocr.extractor import BaseFieldExtractor, ExtractedField
from document_detection.ocr.models import OCRResult
from document_detection.schemas.document import DocumentType
from core.exceptions import InvalidImageError, UnsupportedDocumentTypeError
from core.logging import logger

class OCRService:
    """Orchestrates the full OCR pipeline.
    Requirements: 5.1-5.5
    """

    def __init__(
        self,
        engine: BaseOCREngine,
        extractor_registry: dict[DocumentType, BaseFieldExtractor],
        preprocessor=None,
    ) -> None:
        self.engine = engine
        self.extractor_registry = extractor_registry
        self.preprocessor = preprocessor

    def extract(
        self, image_bytes: bytes, document_type: DocumentType
    ) -> tuple[OCRResult, dict[str, ExtractedField]]:
        """Run OCR on every page, then merge fields by confidence and page quality."""
        extractor = self.extractor_registry.get(document_type)
        if extractor is None:
            raise UnsupportedDocumentTypeError(
                f"No extractor registered for document type: {document_type}"
            )

        page_images = []
        pdf = None
        try:
            if image_bytes.startswith(b'%PDF'):
                import pypdfium2 as pdfium
                pdf = pdfium.PdfDocument(image_bytes)
                if len(pdf) == 0:
                    raise ValueError("PDF document contains no pages.")
                for page_index in range(len(pdf)):
                    page = pdf[page_index]
                    bitmap = page.render(scale=2.0)
                    page_images.append((page_index + 1, bitmap.to_pil()))
                    bitmap.close()
                    page.close()
            else:
                image = Image.open(io.BytesIO(image_bytes))
                image.load()
                page_images.append((1, image))
        except Exception as exc:
            raise InvalidImageError(f"Cannot decode image or render PDF: {exc}") from exc
        finally:
            if pdf is not None:
                pdf.close()

        page_results = []
        all_regions = []
        all_warnings = []
        for page_number, image in page_images:
            if self.preprocessor is not None:
                try:
                    from core.config import settings
                    if settings.ENABLE_PREPROCESSING:
                        image = self.preprocessor.preprocess(image)
                except Exception:
                    pass
            page_ocr = self.engine.extract(image)
            page_regions = [region.model_copy(update={"page": page_number}) for region in page_ocr.regions]
            page_ocr = page_ocr.model_copy(update={"regions": page_regions, "page_texts": [page_ocr.raw_text]})
            page_fields = extractor.extract(page_ocr) or {}
            page_fields = {key: field.model_copy(update={"page": page_number}) for key, field in page_fields.items()}
            populated = [field for field in page_fields.values() if field.value and str(field.value).strip()]
            confidence = sum(field.confidence or 0.0 for field in populated) / max(1, len(populated))
            validation = page_fields.get("mrz_validation") or page_fields.get("mrzValidation")
            validation_value = getattr(validation, "value", None)
            mrz_bonus = 2.0 if isinstance(validation_value, dict) and validation_value.get("isValid") else 0.0
            page_score = len(populated) + mrz_bonus + confidence
            page_results.append((page_number, page_ocr, page_fields, page_score))
            all_regions.extend(page_regions)
            all_warnings.extend(f"Page {page_number}: {warning}" for warning in page_ocr.warnings)
            logger.info(f"OCR complete: page={page_number} engine={page_ocr.engine_used} regions={len(page_regions)}")

        ordered_pages = sorted(page_results, key=lambda result: result[3], reverse=True)
        merged_fields: dict[str, ExtractedField] = {}
        for _, _, page_fields, _ in ordered_pages:
            for key, field in page_fields.items():
                if not field.value or not str(field.value).strip():
                    continue
                previous = merged_fields.get(key)
                if previous is None or (field.confidence or 0.0) > (previous.confidence or 0.0):
                    merged_fields[key] = field

        page_texts = [page_ocr.raw_text for _, page_ocr, _, _ in page_results]
        confidences = [page_ocr.confidence for _, page_ocr, _, _ in page_results if page_ocr.confidence is not None]
        engine_names = list(dict.fromkeys(page_ocr.engine_used for _, page_ocr, _, _ in page_results))
        aggregate = OCRResult(
            raw_text="\n".join(text for text in page_texts if text),
            regions=all_regions,
            confidence=sum(confidences) / len(confidences) if confidences else None,
            engine_used=",".join(engine_names) or "unknown",
            warnings=all_warnings,
            page_texts=page_texts,
        )
        return aggregate, merged_fields
