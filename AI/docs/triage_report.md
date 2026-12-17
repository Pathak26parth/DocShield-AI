# Tampering triage and final benchmark

## Dataset and evaluation

The deterministic corpus contains 560 samples from 10 source documents. Splitting is by source document: 6 train documents (336 variants), 2 validation documents (112 variants), and 2 test documents (112 variants). The test set contains 98 tampered and 14 clean variants, with two examples per tamper-type/postprocess cell. One test source is 50×50 pixels; neither test source exceeds the 1920-pixel working-size limit, so the test split does not exercise native-resolution downscaling bucket B.

The benchmark uses seed `20261217`; postprocessing is `none`, `jpeg_q90`, `jpeg_q75`, `resize_0.6`, `whatsapp`, `screenshot`, and `phone_photo`. Detection-matrix positives are final scores ≥35 (MEDIUM or higher); the detector-fire threshold is normalized score ≥35. The test operating point is selected from validation. The saved machine-readable summaries are [baseline.json](../image_tampering/benchmark_results/baseline.json) and [final.json](../image_tampering/benchmark_results/final.json).

## Before/after results (test split only)

| Metric | Baseline | Final |
|---|---:|---:|
| Test samples (clean / tampered) | 112 (14 / 98) | 112 (14 / 98) |
| MEDIUM+ detections | 0/98 | 2/98 |
| Test clean FPR at MEDIUM+ (max across postprocesses) | 0.0% | 0.0% |
| Test ROC AUC | 0.5816 | 0.6786 |
| Test recall at validation-selected ≤5% FPR | 0.0% (score threshold 98/100) | 0.0% (score threshold 81/100) |
| Test FPR at that validation-selected threshold | 0.0% | 0.0% |
| Mean forensic pipeline latency | 129.7 ms | 176.7 ms |

The final model improves test AUC by 0.097, while recall at the validation-selected 5% FPR point remains 0%. At the MEDIUM cutoff, final recall is 2/98 (2.0%) with 0% observed test FPR. This meets the measured FPR constraint but does not fix broad low-score misses; no accuracy improvement beyond these test numbers is claimed. Latency is the Python forensic pipeline measurement, not an HTTP end-to-end measurement. Final test per-image latency was 176.7 ms mean, 553.8 ms p95, and 1.30 s maximum; the synthetic test corpus does not establish a true A4 worst case.

Only the baseline snapshot and final post-change run are retained. Intermediate benchmark tables after every individual numbered Phase 3 item were not preserved, so that process requirement was not met and no intermediate gains are claimed.

### Detection matrix

Each cell is baseline → final detected/tampered samples at MEDIUM+. Every cell has two test samples.

| Tamper type | none | jpeg_q90 | jpeg_q75 | resize_0.6 | whatsapp | screenshot | phone_photo |
|---|---:|---:|---:|---:|---:|---:|---:|
| text_replace | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| digit_clone | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| photo_swap | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| stamp_paste | 0/2 → 1/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 1/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| stamp_remove | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| copy_move | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |
| pixel_clean_edit | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 | 0/2 → 0/2 |

### Clean false-positive rate by postprocess

| Postprocess | Baseline | Final |
|---|---:|---:|
| none | 0.0% (0/2) | 0.0% (0/2) |
| jpeg_q90 | 0.0% (0/2) | 0.0% (0/2) |
| jpeg_q75 | 0.0% (0/2) | 0.0% (0/2) |
| resize_0.6 | 0.0% (0/2) | 0.0% (0/2) |
| whatsapp | 0.0% (0/2) | 0.0% (0/2) |
| screenshot | 0.0% (0/2) | 0.0% (0/2) |
| phone_photo | 0.0% (0/2) | 0.0% (0/2) |

## Miss triage

Buckets are assigned only to final test samples labeled tampered and scored LOW (<35). A means a tampering-evidence detector fired at ≥35 but fusion stayed LOW. Recapture is excluded from A because it is a reliability cue, not tampering evidence. B requires a native-tile-only hit on a source above working size. D requires supplied OCR/MRZ semantic evidence. In this synthetic benchmark the runner does not supply OCR regions or semantic fields.

Final LOW test tampered samples: 96/98. Bucket totals: A=0, B=0, C=83, D=0, E=13.

| Tamper type | none | jpeg_q90 | jpeg_q75 | resize_0.6 | whatsapp | screenshot | phone_photo |
|---|---:|---:|---:|---:|---:|---:|---:|
| text_replace | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |
| digit_clone | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |
| photo_swap | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |
| stamp_paste | E:1 | C:2 | C:2 | C:1 | C:2 | C:2 | C:2 |
| stamp_remove | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |
| copy_move | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |
| pixel_clean_edit | E:2 | C:2 | C:2 | C:2 | C:2 | C:2 | C:2 |

### Top five missed-sample strata

Ranked by test misses per postprocess; the five largest strata tie. These are C no-signal, reprocessed cases, not five independent detector bugs.

| Rank | Postprocess | Missed tampered samples | Triage |
|---:|---|---:|---|
| 1 | jpeg_q90 | 14 | C — no tampering-evidence detector reached 35 |
| 2 | jpeg_q75 | 14 | C — no tampering-evidence detector reached 35 |
| 3 | whatsapp | 14 | C — no tampering-evidence detector reached 35 |
| 4 | screenshot | 14 | C — no tampering-evidence detector reached 35 |
| 5 | phone_photo | 14 | C — no tampering-evidence detector reached 35 |

All 96 LOW tampered test rows had zero of the 11 tampering-evidence detector scores at or above 35. Eighty-three misses are reprocessed variants (C); 13 are `none` variants (E). Misses by tamper type are: text_replace 14, digit_clone 14, photo_swap 14, stamp_paste 12, stamp_remove 14, copy_move 14, pixel_clean_edit 14.

### `missed_01`

`AI/tests/regression/missed_01.*` and the entire `AI/tests/regression/` fixture directory are absent from this checkout. The regression pytest is skipped for that exact reason. Therefore no input image, OCR/VIZ/MRZ fields, detector table, fusion clusters, or before/after `debug_missed.py` output can be produced. The report records `E OTHER — fixture absent` as an evidence-availability placeholder only; it is not a forensic classification of the missing image. The underlying bug for that sample and the requested MEDIUM+ regression are unresolved until the fixture is supplied.

## Learned fusion and thresholds

The selected estimator is gradient boosting (validation AUC 0.5740 versus logistic regression 0.5514), with grouped 3-fold out-of-fold Platt calibration. The learned probability threshold is 0.8842 at 0/14 validation clean false positives. Runtime model: [fusion_v1.json](../image_tampering/fusion/models/fusion_v1.json). The separate benchmark score threshold selected for test recall at the 5% FPR limit is 81/100 and catches no validation/test tampered samples. At MEDIUM+, the configured score cutoff remains 35.

Detector weights in `fusion/config.py` are: ELA 0.09, noise 0.09, copy-move 0.13, splicing 0.13, content alteration 0.11, text tampering 0.11, stamp 0.03, metadata 0.03, PDF forensics 0.05, double JPEG 0.08, photo replacement 0.10, recapture 0.05. Recapture is explicitly excluded from tampering-evidence fusion.

## Implementation coverage and known limits

- Added deterministic generation, source-document splitting, detector-level benchmarking, and `debug_missed.py` diagnostics.
- Added native-resolution tile analysis, multi-quality robust ELA, double-JPEG, portrait consistency, OCR character/MRZ consistency, recapture/reliability scoring, PDF structure checks, learned fusion, and heatmap/per-field API fields.
- Node tampering and face verification now route to FastAPI with an env-controlled subprocess fallback; frontend scanner/analysis display reliability status, heatmap, and per-field risk.
- Test recall is weak in every matrix cell except `stamp_paste / none` and `stamp_paste / resize_0.6` (1/2 each). All other 47 cells are 0/2.
- The synthetic test set has only two source documents and only two examples per cell. One source is 50×50; neither exercises >1920-pixel tiling. OCR/MRZ semantic inputs are absent from this benchmark, so per-character and semantic paths are not measured here.
- The local InsightFace `buffalo_s` weights could not initialize because access to `/Users/parth/.insightface` was denied; portrait checks used the available fallback. API end-to-end latency was not measured.
- The backend DB-backed risk/screening/tampering integration tests could not connect to local MySQL (`EPERM` on localhost:3306). FastAPI suite: 189 passed, 12 skipped; the missing-fixture regression is one skip. Semantic Node tests: 3 passed. Frontend production build and `git diff --check` passed.
- Follow-up on 2026-12-18: local MySQL was reachable, migration 029 applied, and the backend health check reported a connected database. The earlier `EPERM` note describes the previous sandboxed test run.

## Changed and added configuration constants

All new forensic pipeline constants are defined in [forensic/config.py](../image_tampering/forensic/config.py) (119):

`MAX_WORKING_DIM`, `TILE_SIZE`, `TILE_OVERLAP`, `TILE_MAX_PIXELS`, `TILE_MAX_REGIONS_PER_DETECTOR`, `TILE_NMS_IOU_THRESHOLD`, `ELA_QUALITIES`, `ELA_MAD_SCALE`, `ELA_MAD_FLOOR`, `ELA_ROBUST_MAX_Z`, `ELA_REGION_Z_THRESHOLD`, `ELA_ROBUST_DISPLAY_MAX`, `ELA_MIN_REGION_DIM`, `ELA_NMS_IOU_THRESHOLD`, `DOUBLE_JPEG_TILE_SIZE`, `DOUBLE_JPEG_TILE_OVERLAP`, `DOUBLE_JPEG_MAX_TILES`, `DOUBLE_JPEG_MIN_BLOCKS`, `DOUBLE_JPEG_PERIOD_MIN`, `DOUBLE_JPEG_PERIOD_MAX`, `DOUBLE_JPEG_PERIODICITY_MIN`, `DOUBLE_JPEG_ROBUST_Z_THRESHOLD`, `DOUBLE_JPEG_GRID_CONFIDENCE_MIN`, `DOUBLE_JPEG_GRID_MISMATCH_SCORE`, `DOUBLE_JPEG_SUPPORTED_FORMATS`, `PHOTO_PORTRAIT_BOX_PADDING`, `PHOTO_MIN_FACE_DIM`, `PHOTO_NOISE_RATIO_LIMIT`, `PHOTO_SHARPNESS_RATIO_LIMIT`, `PHOTO_COLOR_TEMPERATURE_SCALE`, `PHOTO_GRID_MISMATCH_BONUS`, `PHOTO_EDGE_MISMATCH_SCALE`, `PHOTO_LIGHTING_MISMATCH_SCALE`, `PHOTO_REPLACEMENT_SCORE_THRESHOLD`, `PHOTO_BOX_SCORE_WEIGHT`, `PHOTO_NOISE_SCORE_WEIGHT`, `PHOTO_SHARPNESS_SCORE_WEIGHT`, `PHOTO_COLOR_SCORE_WEIGHT`, `PHOTO_GRID_SCORE_WEIGHT`, `PHOTO_EDGE_SCORE_WEIGHT`, `PHOTO_LIGHTING_SCORE_WEIGHT`, `RECAPTURE_MAX_ANALYSIS_DIM`, `RECAPTURE_PERIOD_MIN`, `RECAPTURE_PERIOD_MAX`, `RECAPTURE_FFT_PEAK_MAD_MULTIPLIER`, `RECAPTURE_MIN_PEAK_FRACTION`, `RECAPTURE_SCREEN_SCORE_WEIGHT`, `RECAPTURE_PRINT_SCORE_WEIGHT`, `RELIABILITY_MIN`, `RELIABILITY_SMALL_IMAGE_SHORT_SIDE`, `RELIABILITY_TINY_IMAGE_SHORT_SIDE`, `RELIABILITY_SMALL_IMAGE_FACTOR`, `RELIABILITY_TINY_IMAGE_FACTOR`, `RELIABILITY_BLUR_FACTOR`, `RELIABILITY_LOW_JPEG_QUALITY`, `RELIABILITY_LOW_JPEG_FACTOR`, `RELIABILITY_MID_JPEG_QUALITY`, `RELIABILITY_MID_JPEG_FACTOR`, `RELIABILITY_RECAPTURE_PENALTY`, `RELIABILITY_SCREENSHOT_PENALTY`, `DEBUG_JPEG_BLOCK_SIZE`, `DEBUG_JPEG_GRID_RATIO_THRESHOLD`, `DEBUG_SCREENSHOT_FFT_PEAK_RATIO`, `DEBUG_FFT_CENTER_EXCLUSION_RADIUS`, `DEBUG_SCREENSHOT_SMOOTH_LAPLACIAN_THRESHOLD`, `DEBUG_SCREENSHOT_BASE_LIKELIHOOD`, `DEBUG_SCREENSHOT_PEAK_WEIGHT`, `DEBUG_SCREENSHOT_PEAK_SCORE_CAP`, `DEBUG_SCREENSHOT_SMOOTH_SCORE`, `DEBUG_SCREENSHOT_GRID_PENALTY`, `PDF_INCREMENTAL_UPDATE_SCORE`, `PDF_CREATOR_PRODUCER_MISMATCH_SCORE`, `PDF_FONT_TEXT_MISMATCH_SCORE`, `PDF_OCR_TEXT_DIVERGENCE_SCORE`, `PDF_LOW_DPI_IMAGE_SCORE`, `PDF_OCR_TEXT_MIN_CHARACTERS`, `PDF_TEXT_DIVERGENCE_MAX_SIMILARITY`, `PDF_LOW_IMAGE_DPI_THRESHOLD`, `HEATMAP_MAX_DIM`, `HEATMAP_MAX_BASE64_BYTES`, `HEATMAP_MIN_DIM`, `HEATMAP_DOWNSCALE_FACTOR`, `HEATMAP_FILL_ALPHA`, `HEATMAP_FILL_BGR`, `HEATMAP_OUTLINE_BGR`, `HEATMAP_OUTLINE_WIDTH`, `HEATMAP_PNG_COMPRESSION`, `OCR_CHAR_MIN_REPEAT_COUNT`, `TEXT_NOISE_VOID_MIN_AREA`, `TEXT_NOISE_VOID_MIN_BRIGHTNESS_DIFF`, `OCR_CHAR_MAX_WORD_LENGTH`, `OCR_CHAR_MIN_BOX_DIM`, `OCR_CHAR_ROBUST_Z_THRESHOLD`, `OCR_CHAR_MIN_RELATIVE_DEVIATION`, `OCR_CHAR_MIN_OUTLIER_FEATURES`, `OCR_CHAR_MEDIUM_SCORE`, `OCR_CHAR_HIGH_SCORE`, `OCR_CHAR_MAX_REGIONS`, `OCR_CHAR_MAX_INPUT_REGIONS`, `OCR_CHAR_WIDE_GLYPH_WIDTH_FACTOR`, `OCR_CHAR_NARROW_GLYPH_WIDTH_FACTOR`, `OCR_CHAR_NORMAL_GLYPH_WIDTH_FACTOR`, `OCR_CHAR_MAX_SCORE`, `OCR_CHAR_ANTIALIAS_MIN`, `OCR_CHAR_ANTIALIAS_MAX`, `OCR_CHAR_DISTANCE_MASK_SIZE`, `OCR_CHAR_FEATURE_SCALE_FLOOR`, `OCR_CHAR_RELATIVE_DEVIATION_FLOOR`, `OCR_CHAR_SCORE_PER_EXTRA_FEATURE`, `OCR_CHAR_SCORE_Z_MULTIPLIER`, `OCR_CHAR_SCORE_Z_CAP`, `OCR_CHAR_MIN_STROKE_PIXELS`, `OCR_CHAR_MIN_HEIGHT_PIXELS`, `MRZ_WIDTH_DENOMINATOR_FLOOR`, `MRZ_TD3_LINE_LENGTH`, `MRZ_CANDIDATE_MIN_LENGTH`, `MRZ_CANDIDATE_MAX_LENGTH`, `MRZ_FIXED_PITCH_RELATIVE_DEVIATION`, `MRZ_SPACING_ANOMALY_SCORE`.

All model, calibration, risk mapping, and feature limits are in [fusion/learning_config.py](../image_tampering/fusion/learning_config.py) (34):

`FUSION_MODEL_VERSION`, `FUSION_MODEL_FILENAME`, `FUSION_TARGET_FPR`, `FUSION_MEDIUM_SCORE`, `FUSION_LOW_SCORE_REFERENCE_SCORE`, `FUSION_LOW_SCORE_MAX`, `FUSION_HIGH_SCORE`, `FUSION_CRITICAL_SCORE`, `FUSION_STRONG_REGION_SCORE_FLOOR`, `FUSION_MULTI_STRONG_SIGNAL_COUNT`, `FUSION_MULTI_STRONG_SIGNAL_THRESHOLD`, `FUSION_MULTI_STRONG_SIGNAL_FLOOR`, `FUSION_MODEL_EVIDENCE_GATE_THRESHOLD`, `FUSION_SEMANTIC_MEDIUM_SCORE_FLOOR`, `FUSION_SEMANTIC_HIGH_SCORE_FLOOR`, `FUSION_TRAIN_SEED`, `FUSION_CV_SPLITS`, `FUSION_LOGISTIC_C`, `FUSION_LOGISTIC_MAX_ITER`, `FUSION_GB_ESTIMATORS`, `FUSION_GB_LEARNING_RATE`, `FUSION_GB_MAX_DEPTH`, `FUSION_GB_MIN_LEAF`, `FUSION_CONTRIBUTOR_LIMIT`, `FUSION_FEATURE_REGION_COUNT_CAP`, `FUSION_FEATURE_SEMANTIC_COUNT_CAP`, `FUSION_FEATURE_LOG_DIM_NORMALIZER`, `FUSION_SCORE_MAX`, `FUSION_PROBABILITY_MIN`, `FUSION_PROBABILITY_MAX`, `FUSION_PLATT_C`, `FUSION_NUMERIC_EPSILON`, `FUSION_THRESHOLD_ABOVE_MAX`, `FUSION_LOGIT_CLAMP`.

All generator and benchmark settings are in [tools/benchmark_config.py](../image_tampering/tools/benchmark_config.py) (30):

`SEED`, `MAX_SOURCE_DIM`, `MIN_DOCUMENT_DIM`, `POSTPROCESSING`, `TAMPER_TYPES`, `TRAIN_FRACTION`, `VALIDATION_FRACTION`, `JPEG_QUALITY_Q90`, `JPEG_QUALITY_Q75`, `WHATSAPP_SCALE`, `WHATSAPP_QUALITY`, `RESIZE_SCALE`, `SCREENSHOT_SCALE`, `SCREENSHOT_BLUR_KERNEL`, `SCREENSHOT_NOISE_STD`, `PHONE_BLUR_KERNEL`, `PHONE_NOISE_STD`, `PHONE_BRIGHTNESS_SHIFT`, `INPAINT_RADIUS`, `TEXT_REGION_FRACTION_X`, `TEXT_REGION_FRACTION_Y`, `MIN_EDIT_DIM`, `CLONE_REGION_FRACTION`, `STAMP_ALPHA`, `STAMP_COLOR_RGB`, `FEATHER_KERNEL`, `MASK_THRESHOLD`, `BENCHMARK_DETECTOR_FIRE_THRESHOLD`, `BENCHMARK_MEDIUM_SCORE_THRESHOLD`, `BENCHMARK_TARGET_FPR`.

Semantic comparison constants in [semanticTampering.config.js](../../backend/src/config/semanticTampering.config.js):

`SEMANTIC_MISMATCH_DISTANCE_THRESHOLD`, `SEMANTIC_MIN_COMPARABLE_LENGTH`, `SEMANTIC_FIELD_OVERLAP_MIN_AREA`, `SEMANTIC_MISMATCH_SCORE`, `SEMANTIC_CHECKSUM_SCORE`, `SEMANTIC_PIXEL_MISMATCH_SCORE`, `SEMANTIC_RISK_LEVELS`, `SEMANTIC_OCR_CONFUSIONS`, `SEMANTIC_FIELD_PAIRS`.

Fusion constants added/reworked in [fusion/config.py](../image_tampering/fusion/config.py): `WEIGHTS` (values above), `ATTACK_SIGNAL_KEYS`, `TAMPERING_EVIDENCE_KEYS`, `SINGLE_SIGNAL_ESCALATION_THRESHOLD`, `MODERATE_SIGNAL_THRESHOLD`, `STAMP_SINGLE_SIGNAL_ESCALATION_THRESHOLD`, `STAMP_SINGLE_SIGNAL_ESCALATION_SCORE`, `SAFETY_COPY_MOVE_SIGNAL_THRESHOLD`, `SAFETY_ATTACK_SIGNAL_THRESHOLD`, `SAFETY_STAMP_SIGNAL_THRESHOLD`, `SAFETY_STRONG_SIGNAL_SCORE_FLOOR`, `SAFETY_ELA_NOISE_SIGNAL_THRESHOLD`, `SAFETY_ELA_NOISE_SCORE_FLOOR`, `TWO_MODERATE_SIGNAL_HIGH_SCORE`, `MAX_AWARE_SIGNAL_FRACTION`, `SINGLE_REGION_STRONG_SCORE`, `SINGLE_REGION_STRONG_SIGNAL_KEYS`, `NON_TAMPERING_SIGNAL_KEYS`; `SCORE_NORMALIZATION_CAPS` adds `pdf_forensics`. Backend environment setting: `AI_SERVICE_SUBPROCESS_FALLBACK` (default `false`).

## Every file touched

The complete tracked/untracked file list for this task is:

- `AI/api/document.py`
- `AI/api/schemas.py`
- `AI/api/tampering.py`
- `AI/app.py`
- `AI/debug_missed.py`
- `AI/docs/triage_report.md`
- `AI/document_detection/ocr/extractor.py`
- `AI/document_detection/ocr/models.py`
- `AI/document_detection/ocr/service.py`
- `AI/image_tampering/benchmark_results/baseline.json`
- `AI/image_tampering/benchmark_results/final.json`
- `AI/image_tampering/forensic/cli.py`
- `AI/image_tampering/forensic/config.py`
- `AI/image_tampering/forensic/double_jpeg.py`
- `AI/image_tampering/forensic/ela.py`
- `AI/image_tampering/forensic/localization.py`
- `AI/image_tampering/forensic/pdf_structure.py`
- `AI/image_tampering/forensic/photo_replacement.py`
- `AI/image_tampering/forensic/pipeline.py`
- `AI/image_tampering/forensic/quality.py`
- `AI/image_tampering/forensic/recapture.py`
- `AI/image_tampering/forensic/reliability.py`
- `AI/image_tampering/forensic/text_tampering.py`
- `AI/image_tampering/fusion/config.py`
- `AI/image_tampering/fusion/engine.py`
- `AI/image_tampering/fusion/learning_config.py`
- `AI/image_tampering/fusion/model.py`
- `AI/image_tampering/fusion/model_features.py`
- `AI/image_tampering/fusion/models/fusion_v1.json`
- `AI/image_tampering/fusion/normalizer.py`
- `AI/image_tampering/fusion/region_fusion.py`
- `AI/image_tampering/fusion/score_fusion.py`
- `AI/image_tampering/schemas/forensic.py`
- `AI/image_tampering/tools/__init__.py`
- `AI/image_tampering/tools/benchmark_config.py`
- `AI/image_tampering/tools/make_tampered.py`
- `AI/image_tampering/tools/run_benchmark.py`
- `AI/image_tampering/tools/train_fusion.py`
- `AI/tests/test_document_ocr_multipage.py`
- `AI/tests/test_fusion_model.py`
- `AI/tests/test_missed_01_regression.py`
- `AI/tests/test_pdf_structure.py`
- `AI/tests/test_tampering_double_jpeg.py`
- `AI/tests/test_tampering_fusion.py`
- `AI/tests/test_tampering_photo_replacement.py`
- `AI/tests/test_tampering_recapture.py`
- `AI/tests/test_tampering_text_consistency.py`
- `backend/.env.example`
- `backend/src/database/migrations/029_add_latest_lookup_indexes.sql`
- `backend/src/repositories/analysis.repository.js`
- `backend/src/repositories/extraction.repository.js`
- `backend/src/repositories/faceVerification.repository.js`
- `backend/src/repositories/processingJob.repository.js`
- `backend/src/repositories/riskScore.repository.js`
- `backend/src/repositories/screening.repository.js`
- `backend/src/repositories/tampering.repository.js`
- `backend/src/config/env.js`
- `backend/src/config/semanticTampering.config.js`
- `backend/src/controllers/tampering.controller.js`
- `backend/src/services/ai/aiClient.js`
- `backend/src/services/faceVerification/faceVerification.service.js`
- `backend/src/services/risk/riskScore.service.js`
- `backend/src/services/screening/screening.service.js`
- `backend/src/services/tampering/semanticTampering.js`
- `backend/src/services/tampering/tamperingDetector.service.js`
- `backend/src/services/verification/documentStage.service.js`
- `backend/tests/semanticTampering.test.js`
- `frontend/src/pages/Analysis/index.tsx`
- `frontend/src/pages/Scanner/index.tsx`
- `frontend/src/types/index.ts`
