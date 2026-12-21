# Testing and evaluation

Reproduce checks, find detector regressions and plan evaluation with controlled samples. [Back to README](../README.md)

**Contents** · [Verification](#verification) · [Focused checks](#focused-regression-checks) · [Forensic laboratory](#forensic-laboratory) · [Regression atlas](#regression-atlas) · [Evaluation protocol](#evaluation-protocol)

## Verification

Run from the indicated directory. A passing unit suite alone cannot establish field accuracy.

Before running the Python suite, activate the virtual environment in `AI/` and run `python -m pip install scikit-learn`. The [calibration tests](../AI/tests/test_provisional_calibration.py) import the [training code](../AI/image_tampering/tools/train_fusion.py), which needs this extra package.

For the backend suite, start FastAPI and let the development server migrate and seed a disposable database. Keep FastAPI running while you test. Use UTC for both Node and the test database to reproduce the [audit date filter](../backend/tests/auditTrail.test.js). The test requests the current UTC date, which can differ from the database’s local date near midnight.

| Directory | Command | Evidence |
|---|---|---|
| backend | npm test | [Registered Node suites](../backend/tests/run_all.js) |
| backend | node --test tests/verificationPipeline.test.js | Pipeline behavior |
| AI | python -m pytest -q | Python regressions in the activated environment |
| frontend | npm run build | Production build |

### Focused regression checks

| Concern | Test source |
|---|---|
| Role matrix &amp; 403/401 enforcement | [RBAC matrix](../backend/tests/rbac.test.js) · [Admin telemetry](../backend/tests/admin.test.js) |
| User lifecycle &amp; token revocation | [User management](../backend/tests/userManagement.test.js) |
| Review queue &amp; claim conflicts | [Review queue](../backend/tests/reviewQueue.test.js) |
| Local watchlist, CSV &amp; expiry | [Watchlist](../backend/tests/watchlist.test.js) |
| Append-only audit &amp; redaction | [Audit trail](../backend/tests/auditTrail.test.js) |
| Policy enforcement &amp; session timeout | [Policies](../backend/tests/policies.test.js) · [Biometric session](../backend/tests/biometricSession.test.js) |
| Passport and visa parsing | [Passport](../backend/tests/passportFormat.test.js) · [Visa](../backend/tests/visaMrz.test.js) |
| OCR across pages | [Multipage OCR](../AI/tests/test_document_ocr_multipage.py) |
| Semantic and optical evidence | [Semantic checks](../backend/tests/semanticTampering.test.js) · [Outcomes](../backend/tests/tamperingOutcome.test.js) |
| PDF revisions and images | [Structure](../AI/tests/test_pdf_structure.py) · [PDF analysis](../AI/tests/test_tampering_pdf.py) |
| Portrait changes | [Replacement fixtures](../AI/tests/test_tampering_photo_replacement.py) |
| Challenge enforcement | [Backend challenge](../backend/tests/livenessChallenge.test.js) · [Python gate](../AI/tests/test_liveness_server_gate.py) |
| Risk and screening | [Risk](../backend/tests/risk.test.js) · [Screening](../backend/tests/screening.test.js) |

Run integration tests against a disposable database. They can seed accounts and upload synthetic files. Keep test credentials separate from any shared deployment.

## Forensic laboratory

Run the following commands from the AI directory with the Python environment activated. Use synthetic images. Diagnostic output can contain document pixels and should stay out of public artifacts.

### Check readiness

~~~sh
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/ready
curl http://127.0.0.1:8000/api/v1/tampering/health
curl http://127.0.0.1:8000/api/v1/document/document-types
~~~

Readiness and process health answer different questions. Confirm that the resources needed for the intended demonstration actually loaded before starting a timed trial.

### Run the forensic CLI

Replace the example path with a synthetic input on your machine.

~~~sh
python -m image_tampering.forensic.cli --input ./example.jpg
~~~

For a controlled investigation, request debug maps in a private working directory.

~~~sh
python -m image_tampering.forensic.cli --input ./example.pdf --save-debug --debug-dir ./output/private-review
~~~

The [CLI bridge](../AI/image_tampering/forensic/cli.py) keeps machine-readable output on standard output and diagnostic messages on standard error. Avoid redirecting both streams into a JSON parser.

### Compare two captures

1. Keep the original test page and a deliberately compressed version.
2. Use the same environment, detector configuration and page selection.
3. Record input dimensions and image quality observations.
4. Compare the number and location of regions.
5. Inspect evidence that appears only after compression.
6. Repeat with an edited copy of the original.
7. Document any finding that appears on the clean and edited versions alike.

### Benchmark utilities

| Utility | Use |
|---|---|
| [Tampered sample generator](../AI/image_tampering/tools/make_tampered.py) | Inspect how controlled edits are generated. |
| [Benchmark runner](../AI/image_tampering/tools/run_benchmark.py) | Exercise the benchmark workflow. |
| [Real-data evaluator](../AI/image_tampering/tools/eval_real.py) | Review evaluation logic for separately supplied labeled data. |
| [Fusion training](../AI/image_tampering/tools/train_fusion.py) | Inspect how feature-based training is separated from runtime selection. |
| [Calibration loader](../AI/image_tampering/calibration/loader.py) | Trace which configuration supplies the detector rules. |

## Regression atlas

The expandable groups below map concrete test scenarios to source files. They describe coverage. Run the listed commands to establish results for your checkout.

<details>
<summary><strong>Capture quality</strong></summary>

Check whether the capture is usable before evaluating individual regions.

[Open test source](../AI/tests/test_tampering_quality.py)

~~~sh
python -m pytest -q tests/test_tampering_quality.py
~~~

- Quality metrics flat image
- Sharpness and blur detection
- Representations dimensions and channels
- Noise residual generation

</details>

<details>
<summary><strong>Display and recapture artifacts</strong></summary>

Distinguish acquisition effects from deliberate editing.

[Open test source](../AI/tests/test_tampering_recapture.py)

~~~sh
python -m pytest -q tests/test_tampering_recapture.py
~~~

- Recapture detects periodic screen like pattern
- Recapture keeps random texture low

</details>

<details>
<summary><strong>Compression residuals</strong></summary>

Check error maps on controls and modified patches.

[Open test source](../AI/tests/test_tampering_ela.py)

~~~sh
python -m pytest -q tests/test_tampering_ela.py
~~~

- Ela basic execution
- Ela png support
- Ela clean vs edited
- Ela coordinate mapping
- Ela debug file creation

</details>

<details>
<summary><strong>Repeated encoding</strong></summary>

Investigate the effect of benign re-encoding.

[Open test source](../AI/tests/test_tampering_double_jpeg.py)

~~~sh
python -m pytest -q tests/test_tampering_double_jpeg.py
~~~

- Double jpeg flags a region with a shifted block grid
- Double jpeg leaves uniform clean image unflagged

</details>

<details>
<summary><strong>Local texture</strong></summary>

Inspect differences in neighboring image regions.

[Open test source](../AI/tests/test_tampering_noise.py)

~~~sh
python -m pytest -q tests/test_tampering_noise.py
~~~

- Noise basic execution
- Noise png support
- Noise clean vs edited
- Noise coordinate mapping
- Noise debug file creation

</details>

<details>
<summary><strong>Repeated patches</strong></summary>

Check copied areas against repeated document patterns.

[Open test source](../AI/tests/test_tampering_copy_move.py)

~~~sh
python -m pytest -q tests/test_tampering_copy_move.py
~~~

- Copy move basic execution
- Copy move clean vs tampered
- Copy move coordinate mapping
- Copy move debug file creation
- Copy move original unchanged

</details>

<details>
<summary><strong>Splice boundaries</strong></summary>

Inspect abrupt transitions around inserted areas.

[Open test source](../AI/tests/test_tampering_splicing.py)

~~~sh
python -m pytest -q tests/test_tampering_splicing.py
~~~

- Qr code rejection
- Splicing clean p1 no false positive
- Splicing certificate friend photo detected
- Splicing pipeline fusion integration

</details>

<details>
<summary><strong>Portrait changes</strong></summary>

Exercise the portrait-specific evidence path.

[Open test source](../AI/tests/test_tampering_photo_replacement.py)

~~~sh
python -m pytest -q tests/test_tampering_photo_replacement.py
~~~

- Photo replacement flags a mismatched portrait patch
- Photo replacement keeps a uniform clean card low

</details>

<details>
<summary><strong>Scribbles and cover-ups</strong></summary>

Check colored and neutral modifications alongside clean controls.

[Open test source](../AI/tests/test_tampering_content_alteration.py)

~~~sh
python -m pytest -q tests/test_tampering_content_alteration.py
~~~

- Defaced image p3 detection
- Defaced passport p5 detection
- Clean scanned documents not flagged as altered
- Clean aadhaar pdf not flagged as altered
- Synthetic digital scribble tampering

</details>

<details>
<summary><strong>Text changes</strong></summary>

Compare altered digits with legitimate typography and structured layouts.

[Open test source](../AI/tests/test_tampering_text.py)

~~~sh
python -m pytest -q tests/test_tampering_text.py
~~~

- Clean scanned document text tampering low
- Clean ocr character comparison groups different font sizes
- Digit replacement and erasure detected
- Inserted text phrase inpainted patch detected
- Multipage pdf text tampering page attribution

</details>

<details>
<summary><strong>Stamp candidates</strong></summary>

Exercise the stamp detector independently of identity matching.

[Open test source](../AI/tests/test_tampering_stamp.py)

~~~sh
python -m pytest -q tests/test_tampering_stamp.py
~~~

- Stamp no stamp
- Stamp clean detected
- Stamp non stamp rejection
- Stamp overlaps weighting
- Stamp debug outputs

</details>

<details>
<summary><strong>File history</strong></summary>

Inspect metadata extraction and the handling of absent tags.

[Open test source](../AI/tests/test_tampering_metadata.py)

~~~sh
python -m pytest -q tests/test_tampering_metadata.py
~~~

- Metadata basic jpeg exif
- Metadata basic png
- Metadata software detection
- Metadata gps privacy
- Metadata timestamp consistency

</details>

<details>
<summary><strong>PDF page analysis</strong></summary>

Check page-level behavior and rendering.

[Open test source](../AI/tests/test_tampering_pdf.py)

~~~sh
python -m pytest -q tests/test_tampering_pdf.py
~~~

- Is pdf detection
- Load and preprocess pdf
- Clean pdf not tampered
- Clean digital invoice pdf
- Clean scanned pdf

</details>

<details>
<summary><strong>Region localization</strong></summary>

Inspect geometric attribution independently of document classification.

[Open test source](../AI/tests/test_tampering_localization.py)

~~~sh
python -m pytest -q tests/test_tampering_localization.py
~~~

- Calculate overlap ratio smaller
- Merge boxes
- Localize regions empty
- Localize regions no merge
- Localize regions overlapping merging

</details>

<details>
<summary><strong>Spatial correlation</strong></summary>

Verify that coordinate systems agree before combining boxes.

[Open test source](../AI/tests/test_tampering_spatial_correlation.py)

~~~sh
python -m pytest -q tests/test_tampering_spatial_correlation.py
~~~

- Two overlapping detectors correlated
- Non overlapping regions stay separate
- Three overlapping detectors strong evidence
- Single detector weak evidence
- Coordinate scale mapping before iou

</details>

<details>
<summary><strong>Evidence fusion</strong></summary>

Inspect how the engine combines detector results.

[Open test source](../AI/tests/test_tampering_fusion.py)

~~~sh
python -m pytest -q tests/test_tampering_fusion.py
~~~

- Clean image low evidence
- Tampered image high evidence
- Overlapping signals merged region
- Separate signals two regions
- Metadata only weak evidence

</details>

<details>
<summary><strong>Score separation</strong></summary>

Compare distributions and classification metrics on the test fixtures.

[Open test source](../AI/tests/test_tampering_calibration.py)

~~~sh
python -m pytest -q tests/test_tampering_calibration.py
~~~

- Score calibration and distribution separation
- Confusion matrix and classification metrics
- Uploaded files forensic classification

</details>

<details>
<summary><strong>Generalization</strong></summary>

Exercise the broader scenarios across image and PDF inputs.

[Open test source](../AI/tests/test_tampering_generalized.py)

~~~sh
python -m pytest -q tests/test_tampering_generalized.py
~~~

- Clean table document not flagged
- Clean qr code document not flagged
- Multipage pdf single tampered page

</details>

## Evaluation protocol

### Demo cases

Use the same fictional identities across related cases. Keep a clean original for every edited sample. These are test objectives for a repeatable demo.

| Case | Change | Evidence to inspect |
|---|---|---|
| Clean original | None | Readable fields, applicable checks and any false alarms |
| Edited birth date | Change the printed day only | MRZ disagreement and localized text response |
| Replaced portrait | Insert another synthetic portrait | Photo boundary and identity comparison |
| Altered stamp | Insert or move a seal | Candidate location and surrounding texture |
| **Design** · Repeated file | Upload identical bytes twice | Earlier scan reference |
| **Design** · Alternate identity | Reuse one authorized test subject with a different name | Gallery link under the intended policy |
| **Design** · Passport and visa | Change the linked number on one document | Per-field comparison |
| Expired or listed number | Use separate expiry and local watchlist fixtures | Distinct reasons for each finding |
| Poor capture | Apply blur or glare | Inconclusive evidence and a retake request |

### Measuring image forensics

Separate calibration and evaluation by original document before generating variants. Keep all versions of one source on the same side of the split. Test photo replacement, text edits, stamp edits and metadata changes as separate groups. Include clean controls for JPEG, messaging-style compression and screenshot captures.

| Metric | Numerator | Denominator |
|---|---|---|
| Detection rate | Edited files flagged under the declared rule | All edited files in that group |
| False-positive rate | Clean controls flagged under the same rule | All clean controls in that group |
| Inconclusive rate | Files without a decisive result | All files in that group |
| Required-field fill | Required fields with readable values | Required fields for that document family |
| Genuine acceptance | Genuine challenges accepted | Genuine challenges attempted |
| Spoof rejection | Spoof trials rejected | Attempts of the same attack type |

Report counts alongside percentages. Separate suspicious findings from confirmed detections. Record OCR correctness independently because an incorrect value still fills a field. Use fuzzy labels, same-line values, stamp suppression retries and date normalization only after measuring their effect on held-out samples.

### Liveness trials

Use the [recording instructions](../AI/tests/liveness/README.md), [manifest](../AI/tests/liveness/manifest.csv) and [evaluation script](../AI/tests/liveness/eval_liveness.py). Separate genuine subjects, printed photos, phone photos, cartoons on a phone and looped video. Report every accepted spoof. A manifest without trials leaves performance inconclusive.

### Latency and repeatability

Measure the first request after startup separately from warm requests. The **Design** target is under 15 seconds for a typical warm image. Document hardware, input resolution, page count, model versions and retry count.

1. Check [FastAPI startup](../AI/app.py) for OCR initialization, fusion loading and face model warm-up.
2. Measure upload, model work, OCR retries, image tiles, subprocess fallback, database writes and response time.
3. Repeat each file twice with identical configuration. Compare extracted values, findings and verdicts while accounting for new IDs, timestamps and any intentional reuse alerts under the [Design for linked identities](IDENTITY_AND_WORKFLOWS.md#design-for-linked-identities).
4. **Design** · For a batch, divide completed files by elapsed wall time. Do not add overlapping per-file durations to estimate throughput.

### Reproducible demo design

**Design** · A reset command should require an explicit flag and target a disposable organization with Admin, Supervisor, Officer and Auditor accounts. A single launcher should start MySQL, FastAPI, Express and Vite, wait for readiness and run a warm-up request. Preserve a run log with file, first result, second result, verdict and time.
