import cv2
import numpy as np

from image_tampering.forensic.text_tampering import analyze_ocr_text_consistency


def _repeated_ocr_fixture(outlier=False):
    image = np.full((90, 300, 3), 255, dtype=np.uint8)
    for index in range(7):
        cv2.putText(image, "O", (10 + index * 40, 65), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 2, cv2.LINE_AA)
    if outlier:
        # The OCR says O, while one repeated glyph has a different shape.
        cv2.putText(image, "B", (10 + 3 * 40, 65), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 2, cv2.LINE_AA)
    regions = []
    for index in range(7):
        x = 9 + index * 40
        regions.append({
            "text": "O",
            "bounding_box": {"points": [[x, 20], [x + 31, 20], [x + 31, 69], [x, 69]]},
            "page": 1,
        })
    return image, regions


def test_ocr_character_consistency_flags_one_render_outlier():
    image, regions = _repeated_ocr_fixture(outlier=True)
    result = analyze_ocr_text_consistency(image, regions)
    assert result.score >= 0.48
    assert result.regions
    assert result.evidence[0]["code"] == "OCR_CHARACTER_RENDER_OUTLIER"


def test_ocr_character_consistency_keeps_repeated_glyphs_clean():
    image, regions = _repeated_ocr_fixture(outlier=False)
    result = analyze_ocr_text_consistency(image, regions)
    assert result.score == 0.0
    assert result.regions == []


def test_mrz_td3_spacing_requires_exactly_44_characters_per_line():
    image = np.full((100, 700, 3), 255, dtype=np.uint8)
    first = "P" + "A" * 42 + "<"
    second = "<" + "B" * 42
    result = analyze_ocr_text_consistency(image, [], f"{first}\n{second[:-1]}")
    assert result.statistics["mrz_like_lines"] == 2.0
    assert any(item.get("code") == "MRZ_FIXED_PITCH_LENGTH_ANOMALY" for item in result.evidence)

