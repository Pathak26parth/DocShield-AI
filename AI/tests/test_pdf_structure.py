from image_tampering.forensic.pdf_structure import analyze_pdf_structure, classify_pdf_input_class
from image_tampering.schemas.forensic import ForensicSignal


def test_pdf_structure_flags_incremental_revision_markers():
    original = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n"
    revised = original + b"2 0 obj << /Prev 12 >> endobj\n%%EOF\n"

    clean_signal, _ = analyze_pdf_structure(original)
    revised_signal, findings = analyze_pdf_structure(revised)

    assert clean_signal.available
    assert revised_signal.score >= 0.55
    assert any(finding["code"] == "PDF_INCREMENTAL_UPDATE" for finding in findings)


def test_pdf_text_layer_ocr_divergence_is_reported(monkeypatch):
    import pypdfium2

    class FakeTextPage:
        def get_text_range(self):
            return "ALICE EXAMPLE PASSPORT NUMBER AB1234567 DATE OF BIRTH 1990 01 01"

        def close(self):
            return None

    class FakePage:
        def get_textpage(self):
            return FakeTextPage()

        def get_objects(self):
            return []

        def close(self):
            return None

    class FakePdf:
        def __init__(self, data):
            return None

        def __len__(self):
            return 1

        def __getitem__(self, index):
            return FakePage()

        def get_metadata_dict(self):
            return {"Creator": "Scanner", "Producer": "Editor"}

        def close(self):
            return None

    monkeypatch.setattr(pypdfium2, "PdfDocument", FakePdf)
    pdf_bytes = b"%PDF-1.4\n%%EOF\n"
    ocr_text = "DIFFERENT PERSON AND DIFFERENT IDENTIFIER TEXT THAT IS LONG ENOUGH 0123456789"
    signal, findings = analyze_pdf_structure(pdf_bytes, ocr_text)

    assert signal.available
    assert signal.score == 0.70
    assert any(finding["code"] == "PDF_TEXT_OCR_DIVERGENCE" for finding in findings)
    assert any(finding["code"] == "PDF_CREATOR_PRODUCER_MISMATCH" for finding in findings)


def test_pdf_input_class_separates_vector_scanned_and_mixed_documents():
    def signal(text_layer, image_count):
        return ForensicSignal(name="pdf_forensics", statistics={
            "has_text_layer": float(text_layer),
            "image_count": float(image_count),
            "page_count": 1.0,
        })

    assert classify_pdf_input_class(signal(True, 0)) == "digital_pdf"
    assert classify_pdf_input_class(signal(False, 0)) == "digital_pdf"
    assert classify_pdf_input_class(signal(False, 1)) == "scanned_pdf"
    assert classify_pdf_input_class(signal(True, 1)) == "mixed_pdf"
    assert classify_pdf_input_class(ForensicSignal(name="pdf_forensics", statistics={})) == "unknown_pdf"
