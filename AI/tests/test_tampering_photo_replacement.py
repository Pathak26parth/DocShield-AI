import numpy as np

from image_tampering.forensic.photo_replacement import analyze_photo_replacement


def test_photo_replacement_flags_a_mismatched_portrait_patch():
    rng = np.random.default_rng(13)
    image = np.full((480, 640, 3), 220, dtype=np.uint8)
    patch = rng.integers(50, 185, size=(230, 200, 3), dtype=np.uint8)
    patch[:, :, 0] = np.clip(patch[:, :, 0].astype(np.int16) + 45, 0, 255).astype(np.uint8)
    image[90:320, 180:380] = patch

    result = analyze_photo_replacement(image, face_boxes=[(250, 150, 310, 230)])

    assert result.available
    assert result.score >= 0.62
    assert result.regions
    assert result.regions[0].source == "photo_replacement"


def test_photo_replacement_keeps_a_uniform_clean_card_low():
    image = np.full((480, 640, 3), 220, dtype=np.uint8)

    result = analyze_photo_replacement(image, face_boxes=[(250, 150, 310, 230)])

    assert result.available
    assert result.score < 0.62
    assert result.regions == []
