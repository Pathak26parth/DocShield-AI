# Synthetic tampering fixture manifest

`manifest.csv` selects 80 rows from the reproducible synthetic corpus produced
by `AI/image_tampering/tools/make_tampered.py`: 10 source documents, with the
clean source and seven generated edit variants for each. All variants from a
source document stay in one split (6 train, 2 validation, 2 test sources).
This is a smoke and supplementary training set, not a real-document benchmark
and not suitable by itself for production calibration.

Regenerate the images and full labels with:

```bash
python3 AI/image_tampering/tools/make_tampered.py \
  --output-dir /tmp/docshield-calibration-corpus-v1
```

Evaluate this curated manifest with:

```bash
python3 AI/image_tampering/tools/eval_real.py \
  --manifest AI/tests/fixtures/synthetic_tampering_v1/manifest.csv \
  --root-dir /tmp/docshield-calibration-corpus-v1 \
  --output-dir /tmp/docshield-synthetic-core-ablation \
  --dataset-kind synthetic
```

`file` paths in the manifest are relative to the generated corpus directory.
Generated image files are not checked in; the full generated corpus is several
hundred megabytes.
