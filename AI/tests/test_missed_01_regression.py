from pathlib import Path

import pytest

from image_tampering.forensic.pipeline import run_forensic_pipeline_from_file


REGRESSION_DIR = Path(__file__).parent / "regression"
MISSED_01_CANDIDATES = [
    path for path in REGRESSION_DIR.glob("missed_01.*")
    if path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp", ".pdf", ".tif", ".tiff"}
] if REGRESSION_DIR.exists() else []


@pytest.mark.skipif(not MISSED_01_CANDIDATES, reason="missed_01 regression fixture is not present in this checkout")
def test_missed_01_is_at_least_medium():
    result = run_forensic_pipeline_from_file(str(MISSED_01_CANDIDATES[0]))
    assert result.fusion.risk_level in {"MEDIUM", "HIGH", "CRITICAL"}

