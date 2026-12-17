# Tampering accuracy and calibration status

**Status:** implementation safeguards and a reproducible synthetic evaluation
are in place. Real-data calibration and the requested real held-out report are
not complete because this checkout contains no genuine/tampered real corpus.
The synthetic results below are not evidence of production accuracy.

## Data created and available

I generated a source-grouped synthetic corpus with
`AI/image_tampering/tools/make_tampered.py`:

| Split | Samples | Genuine | Tampered | Source documents |
| --- | ---: | ---: | ---: | ---: |
| Train | 336 | 48 | 288 | 6 |
| Validation | 112 | 16 | 96 | 2 |
| Test | 112 | 16 | 96 | 2 |
| **Total** | **560** | **80** | **480** | **10** |

All variants of a source document stay in one split. The 80-sample evaluation
slice is recorded in
[`manifest.csv`](../tests/fixtures/synthetic_tampering_v1/manifest.csv): one
clean sample and seven edit variants per source, with 48 train, 16 validation,
and 16 test samples. The generated images and labels currently reside at
`/tmp/docshield-calibration-corpus-v1` (about 370 MB); only the compact manifest
is tracked. Reproduction commands and limitations are in the fixture
[README](../tests/fixtures/synthetic_tampering_v1/README.md).

The repository does **not** contain `AI/tests/genuine/`, `AI/tests/tampered/`,
or any `AI/tests/regression/missed_01.*` file. The existing
`test_missed_01_regression.py` skips when that fixture is absent. I therefore
cannot claim genuine-document false-positive rates, tampered-document recall,
condition-specific performance, or a `missed_01` result on real data.

## Measured synthetic results

The evaluator output used here is
`/tmp/docshield-synthetic-core-ablation/eval_real.csv` and `summary.json`.
These results are from the current safeguarded pipeline, not a pre-change
baseline. No comparable pre-change run was captured.

| Metric | Synthetic held-out test | Full 80-sample slice |
| --- | ---: | ---: |
| Test / total samples | 16 | 80 |
| Genuine outcome false positives (SUSPICIOUS or TAMPERED) | 0/2 (0%; Wilson 95% CI 0–65.8%) | 0/10 (0%; 0–27.8%) |
| Tampered outcome detection (SUSPICIOUS or TAMPERED) | 1/14 (7.1%; Wilson 95% CI 1.3–31.5%) | 14/70 (20.0%; 12.3–30.8%) |
| Tampered INCONCLUSIVE | 13/14 (92.9%; 68.5–98.7%) | 17/70 (24.3%; 15.8–35.5%) |
| Tampered ROC AUC | 0.714 (source-cluster bootstrap 95% CI 0.643–0.786) | 0.617 (0.577–0.664) |
| Score recall at validation-selected nominal 2% FPR cutoff | 3/14 (21.4%; Wilson 95% CI 7.6–47.6%) | Not used as an outcome metric |
| Mean pipeline latency | 172 ms | 929 ms |

The test split has only two source documents and two genuine samples. Its
source-cluster bootstrap intervals are too unstable to support a real-world
claim; the Wilson intervals above treat samples as independent and are also
optimistic because variants share source images. The nominal 2% score cutoff
(12.0) is an evaluation diagnostic only: it was selected from two synthetic
validation source documents and is **not** loaded for inference. Score recall
at this cutoff is distinct from the final outcome rate: only one of 14 test
tampered samples became SUSPICIOUS, and none became TAMPERED.

On the held-out test split, both genuine samples were INCONCLUSIVE; 1/14
tampered samples was SUSPICIOUS and 13/14 were INCONCLUSIVE. Across all 80
samples, the genuine outcomes were 8 GENUINE and 2 INCONCLUSIVE; tampered
outcomes were 39 GENUINE, 14 SUSPICIOUS, and 17 INCONCLUSIVE. No sample was
TAMPERED because no calibrated real-data model threshold is active.

Latency over all 80 synthetic image runs: median 767 ms, p95 3.49 s, p99
4.02 s, maximum 4.29 s. This synthetic timing is below eight seconds per page
in this run; it does not establish latency for production documents or PDFs.

### Detector scores and legacy fire rates

Raw genuine score statistics and fire rates below are from the 10 synthetic
clean samples. “Fire” is the detector's legacy fired flag, since calibrated
detector thresholds are intentionally not active. Rates have very small
denominators. PDF forensics and double-JPEG were not applicable to this image
slice.

| Detector | Genuine mean / p95 / p99 | Fire rate: genuine | Fire rate: tampered |
| --- | ---: | ---: | ---: |
| ELA | 0.050 / 0.137 / 0.137 | 0/10 (0%) | 11/70 (15.7%) |
| Noise | 0.048 / 0.146 / 0.147 | 0/10 (0%) | 0/70 (0%) |
| Copy-move | 0 / 0 / 0 | 0/10 (0%) | 2/70 (2.9%) |
| Splicing | 0 / 0 / 0 | 0/10 (0%) | 0/70 (0%) |
| Content alteration | 0.194 / 0.971 / 0.971 | 2/10 (20%) | 15/70 (21.4%) |
| Text tampering | 0 / 0 / 0 | 0/10 (0%) | 1/70 (1.4%) |
| Stamp | 0.050 / 0.100 / 0.100 | 0/10 (0%) | 4/70 (5.7%) |
| Metadata | 0 / 0 / 0 | 0/10 (0%) | 0/70 (0%) |
| Photo replacement | 0 / 0 / 0 | 0/10 (0%) | 0/70 (0%) |
| Recapture | 0.694 / 0.938 / 0.954 | 8/10 (80%) | 65/70 (92.9%) |

The provisional detector config marks content alteration informational-only
because it fired on a clean fixture at nearly the same rate as the synthetic
tampered variants. Recapture also fires on most clean and tampered synthetic
images, so this result does not establish that it is useful forensic evidence.

### Held-out detector ablation

The evaluation harness recomputed fusion with each detector signal removed.
All rows use the same tiny two-source synthetic test split; each removal's
operating score cutoff was selected on the two-source validation slice.

| Detector removed | Test AUC | AUC change vs full | Score recall at nominal 2% FPR | Recall change vs full |
| --- | ---: | ---: | ---: | ---: |
| None (full) | 0.714 | — | 3/14 (21.4%) | — |
| ELA | 0.643 | -0.071 | 1/14 (7.1%) | -14.3 pp |
| Noise | 0.714 | 0.000 | 1/14 (7.1%) | -14.3 pp |
| Copy-move | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Splicing | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Content alteration | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Text tampering | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Stamp | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Metadata | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Double JPEG | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Photo replacement | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| Recapture | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |
| PDF forensics | 0.714 | 0.000 | 3/14 (21.4%) | 0.0 pp |

This ablation does not justify changing the production weights: the validation
and test source counts are too small, and synthetic attack variants share
source images. It does show weak synthetic recall and that ELA/noise have
signal on this particular slice.

## Calibration artifacts and current behavior

- `AI/image_tampering/calibration/detectors_v1.json` is explicitly marked
  `provisional_synthetic_ablation`. It contains no production decision
  thresholds or fusion weights. Content alteration is informational-only.
- `AI/image_tampering/calibration/fusion_v1.json` is `uncalibrated`, has no
  active thresholds or weights, and disables the older synthetic-trained
  model artifact for inference. The evaluation's score cutoff is not stored as
  a production cutoff.
- Inference preserves `GENUINE`, `SUSPICIOUS`, `TAMPERED`, and `INCONCLUSIVE`.
  A hand-rule pixel signal cannot independently yield TAMPERED; low-quality
  inputs can be INCONCLUSIVE. Semantic mismatch checks are confidence-gated
  and deduplicated from downstream risk points.
- Digital PDFs use PDF-structure signals and do not treat absent camera noise
  as evidence of tampering. A single generated digital-PDF smoke sample was
  GENUINE with no applicable pixel detectors; there is no PDF test corpus.
- The Node tampering and face verification services call the FastAPI AI client;
  the subprocess fallback is gated by `AI_SERVICE_SUBPROCESS_FALLBACK`.
- The pretrained forgery model step was not integrated: no compatible local
  weights were available, and there is no real corpus to assess its value.

## Verification performed

- The combined AI suite for the evaluation harness, PDF structure, fusion
  model, provisional calibration, and forensic pipeline passed: 15 tests.
- Node semantic tampering and four-state outcome suites passed: 11 tests.
- The persisted fixture manifest was checked against the generated manifest:
  80 rows, 10 source documents, the expected 48/16/16 split, and no source
  leakage.
- A risk/screening database integration check could not connect to local MySQL
  (`EPERM` on port 3306) in this environment. The direct semantic and outcome
  tests passed, but that DB-backed path was not verified end to end.

## Touched files in the implementation commits

Each item is one verified commit; no commit reverted the earlier large update.

- `ed8defd` evaluation harness: `AI/image_tampering/tools/eval_real.py`,
  `AI/image_tampering/tools/make_tampered.py`.
- `c1f82ac` calibration fallback: `AI/image_tampering/calibration/detectors_v1.json`,
  `AI/image_tampering/calibration/fusion_v1.json`,
  `AI/image_tampering/calibration/loader.py`,
  `AI/image_tampering/fusion/model.py`, `AI/image_tampering/fusion/model_features.py`,
  `AI/image_tampering/fusion/normalizer.py`,
  `AI/image_tampering/fusion/region_fusion.py`,
  `AI/image_tampering/tools/eval_real.py`,
  `AI/image_tampering/tools/train_fusion.py`,
  `AI/tests/test_provisional_calibration.py`.
- `07c089a` four-state API handling: `AI/image_tampering/calibration/loader.py`,
  `AI/image_tampering/calibration/outcomes.py`,
  `AI/image_tampering/forensic/pipeline.py`, `AI/image_tampering/fusion/model.py`,
  `AI/image_tampering/schemas/forensic.py`, `AI/image_tampering/tools/eval_real.py`,
  `AI/tests/test_provisional_calibration.py`,
  `backend/src/services/risk/riskScore.service.js`,
  `backend/src/services/screening/screening.service.js`,
  `backend/src/services/tampering/tamperingDetector.service.js`,
  `backend/src/services/tampering/tamperingOutcome.js`,
  `backend/tests/tamperingOutcome.test.js`.
- `f20b66f` synthetic sample weighting: `AI/image_tampering/calibration/outcomes.py`,
  `AI/image_tampering/fusion/learning_config.py`,
  `AI/image_tampering/fusion/model.py`, `AI/image_tampering/tools/train_fusion.py`,
  `AI/tests/test_provisional_calibration.py`.
- `3c649ca` semantic evidence handling:
  `backend/src/config/semanticTampering.config.js`,
  `backend/src/services/tampering/semanticTampering.js`,
  `backend/src/services/tampering/tamperingDetector.service.js`,
  `backend/tests/semanticTampering.test.js`.
- `10eef50` digital-PDF path: `AI/image_tampering/forensic/cli.py`,
  `AI/image_tampering/forensic/pdf_structure.py`,
  `AI/image_tampering/forensic/pipeline.py`, `AI/image_tampering/fusion/model.py`,
  `AI/image_tampering/fusion/model_features.py`, `AI/image_tampering/schemas/forensic.py`,
  `AI/image_tampering/tools/eval_real.py`, `AI/tests/test_fusion_model.py`,
  `AI/tests/test_pdf_structure.py`, `AI/tests/test_provisional_calibration.py`,
  `backend/src/services/tampering/tamperingDetector.service.js`.
- `b86e3c2` detector ablations: `AI/image_tampering/tools/eval_real.py`,
  `AI/tests/test_eval_real.py`.
- This report and fixture manifest: `AI/docs/tampering_accuracy_status.md`,
  `AI/tests/fixtures/synthetic_tampering_v1/README.md`,
  `AI/tests/fixtures/synthetic_tampering_v1/manifest.csv`.

## Remaining work

Real validation cannot be fabricated from synthetic data. To finish the
requested calibration, provide source-labeled genuine and tampered documents
for the target conditions, plus the actual `missed_01` fixture. Then rerun the
source-grouped harness, select thresholds on train/validation only, and report
the untouched real test results. Until that exists, the learned fusion remains
disabled and synthetic recall must be treated as weak (7.1% outcome detection
on the held-out slice).
