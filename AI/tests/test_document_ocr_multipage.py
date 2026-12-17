from PIL import Image

from document_detection.ocr.extractor import ExtractedField
from document_detection.ocr.models import OCRResult, TextRegion
from document_detection.ocr.service import OCRService
from document_detection.schemas.document import DocumentType


class FakeBitmap:
    def __init__(self, value):
        self.value = value

    def to_pil(self):
        return Image.new("RGB", (32, 32), (self.value, self.value, self.value))

    def close(self):
        return None


class FakePage:
    def __init__(self, value):
        self.value = value

    def render(self, scale):
        return FakeBitmap(self.value)

    def close(self):
        return None


class FakePdf:
    def __init__(self, data):
        self.pages = [FakePage(10), FakePage(20)]

    def __len__(self):
        return len(self.pages)

    def __getitem__(self, index):
        return self.pages[index]

    def close(self):
        return None


class FakeEngine:
    def extract(self, image):
        page_text = "PAGE_TWO_PASSPORT" if image.getpixel((0, 0))[0] == 20 else "PAGE_ONE"
        return OCRResult(raw_text=page_text, regions=[TextRegion(text=page_text)], confidence=0.9, engine_used="fake")


class FakeExtractor:
    def extract(self, ocr_result):
        page = 2 if "PAGE_TWO" in ocr_result.raw_text else 1
        confidence = 0.95 if page == 2 else 0.60
        return {"name": ExtractedField(name="name", value=f"PAGE_{page}", confidence=confidence)}


def test_pdf_ocr_visits_all_pages_and_prefers_best_field(monkeypatch):
    import pypdfium2

    monkeypatch.setattr(pypdfium2, "PdfDocument", FakePdf)
    service = OCRService(FakeEngine(), {DocumentType.PASSPORT: FakeExtractor()})

    ocr_result, fields = service.extract(b"%PDF-fake", DocumentType.PASSPORT)

    assert ocr_result.page_texts == ["PAGE_ONE", "PAGE_TWO_PASSPORT"]
    assert {region.page for region in ocr_result.regions} == {1, 2}
    assert fields["name"].value == "PAGE_2"
    assert fields["name"].page == 2
