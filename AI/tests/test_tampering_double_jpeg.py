import numpy as np

from image_tampering.forensic.double_jpeg import analyze_double_jpeg


def test_double_jpeg_flags_a_region_with_a_shifted_block_grid():
    gray = np.full((1024, 1024), 128, dtype=np.uint8)
    for block_y in range(128):
        for block_x in range(128):
            color = 100 if (block_x + block_y) % 2 else 150
            gray[block_y * 8:(block_y + 1) * 8, block_x * 8:(block_x + 1) * 8] = color
    for block_y in range(64, 128):
        for block_x in range(64, 128):
            x = 512 + 4 + (block_x - 64) * 8
            y = block_y * 8
            color = 100 if (block_x + block_y) % 2 else 150
            gray[y:y + 8, x:x + 8] = color
    image = np.repeat(gray[..., None], 3, axis=2)

    result = analyze_double_jpeg(image)

    assert result.available
    assert result.score > 0.0
    assert result.regions
    assert result.regions[0].source == "double_jpeg"


def test_double_jpeg_leaves_uniform_clean_image_unflagged():
    image = np.full((512, 512, 3), 245, dtype=np.uint8)

    result = analyze_double_jpeg(image)

    assert result.available
    assert result.score == 0.0
    assert result.regions == []
