import numpy as np

from image_tampering.forensic.recapture import analyze_recapture


def test_recapture_detects_periodic_screen_like_pattern():
    image = np.full((512, 512, 3), 128, dtype=np.uint8)
    image[:, ::4] = 175
    image[::6, :] = 95

    result = analyze_recapture(image)

    assert result.available
    assert result.statistics["recapture_likelihood"] > 0.5


def test_recapture_keeps_random_texture_low():
    image = np.random.default_rng(4).integers(100, 156, (512, 512, 3), dtype=np.uint8)

    result = analyze_recapture(image)

    assert result.available
    assert result.statistics["recapture_likelihood"] < 0.2
    assert result.regions == []
