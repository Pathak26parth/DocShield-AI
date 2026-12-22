# Measuring screening performance

[All guides](../README.md#technical-guides) · [Setup](setup.md) · [Forensic CLI](lab.md) · [Tests](testing.md) · [Detector coverage](regressions.md)

## Evaluation protocol

### Demo cases

Use the same fictional identities across related cases. Keep a clean original for every edited sample. These are test objectives for a repeatable demo.

| Case | Change | Evidence to inspect |
|---|---|---|
| Clean original | None | Readable fields, applicable checks and any false alarms |
| Edited birth date | Change the printed day only | MRZ disagreement and localized text response |
| Replaced portrait | Insert another synthetic portrait | Photo boundary and identity comparison |
| Altered stamp | Insert or move a seal | Candidate location and surrounding texture |
| Repeated file | Upload identical bytes twice | Earlier scan reference |
| Alternate identity | Reuse one authorized test subject with a different name | Gallery link under the intended policy |
| Passport and visa | Change the linked number on one document | Per-field comparison |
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

Measure the first request after startup separately from warm requests. The target is under 15 seconds for a typical warm image. Document hardware, input resolution, page count, model versions and retry count.

1. Check [FastAPI startup](../AI/app.py) for OCR initialization, fusion loading and face model warm-up.
2. Measure upload, model work, OCR retries, image tiles, subprocess fallback, database writes and response time.
3. Repeat each file twice with identical configuration. Compare extracted values, findings and verdicts while accounting for new IDs, timestamps and intentional reuse alerts.
4. For a batch, divide completed files by elapsed wall time. Do not add overlapping per-file durations to estimate throughput.

### Reproducible demo design

A reset command should require an explicit flag and target a disposable organization with Admin, Supervisor, Officer and Auditor accounts. A single launcher should start MySQL, FastAPI, Express and Vite, wait for readiness and run a warm-up request. Preserve a run log with file, first result, second result, verdict and time.
