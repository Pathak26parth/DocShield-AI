![DocShield AI. A document moves through capture, field checks, image analysis and officer review.](docs/assets/screening.svg)

# DocShield AI
**P8 · AI-Based Fake Identity & Document Screening**

An officer receives a passport image. The date of birth looks plausible, but the machine-readable zone says something different. Was the date edited, or did the scanner misread a digit? DocShield brings the extracted text, consistency checks and image evidence into one screening workflow so an officer can decide what to inspect next.


<p align="center">
  <strong>React · TypeScript · Express · MySQL · FastAPI · PaddleOCR · OpenCV</strong>
</p>

## Guide

| For judges and presenters | For engineers |
|---|---|
| [The screening problem](#the-screening-problem) | [Architecture](#architecture) |
| [Officer walkthrough](#demo) | [Request flow](#request-flow) |
| [Product gallery](#product-gallery) | [API reference](#api-reference) |
| [Forensic evidence](#reading-the-evidence) | [Data and privacy](#data-and-privacy) |
| [Identity checks](#identity-checks) | [Local setup](#local-setup) |
| [Officer workflows](#officer-workflows) | [Verification](#verification) |
| [Evidence dossier](#evidence-dossier) | [Evaluation protocol](#evaluation-protocol) |

### Technical reading paths

- [Forensic innovations](#forensic-innovations) — follow an edit from native pixels to a localized explanation.
- [Six investigation examples](#six-investigation-examples) — compare suspicious evidence with legitimate alternatives.
- [Calibration and decision logic](#calibration-and-decision-logic) — understand what can influence an outcome.
- [Engineering decisions](#engineering-decisions) — inspect storage, versioning, OCR and service boundaries.
- [Forensic laboratory](#forensic-laboratory) — reproduce a file analysis and inspect its evidence.
- [Regression atlas](#regression-atlas) — find focused tests for each detector.

## The screening problem

A convincing identity document can contain a substituted portrait, a changed expiry date or a number copied from a genuine document. The opposite problem matters just as much. A genuine passport photographed through a reflective sleeve can look edited after messaging software compresses it.

DocShield separates three questions that call for different evidence.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

The officer needs a reason and a next action for each finding. A missing date calls for a better capture. Two clearly legible but contradictory dates call for a closer inspection of the original.

> **How to read this guide**
> The walkthrough and API reference follow repository code. Sections marked **Design** describe the extended P8 workflow and its acceptance criteria. The worked cases are illustrations. Performance claims require measured trials.

### Document families

The [FastAPI application](AI/app.py) registers a field extractor and validator for each of five families. The exact values available depend on the document layout and capture quality.

| Family | Fields to inspect | Common ambiguity |
|---|---|---|
| Passport | Number, holder, nationality, birth date, expiry, MRZ | OCR can turn a letter O into a zero. |
| Visa | Holder, linked passport number, validity, entries, duration | The visa number and passport number have different meanings. |
| National ID | Identifier, name, birth date | An identifier can pass a check digit and still belong to someone else. |
| Driving licence | Licence number, holder, issue and expiry dates | Regional layouts place dates beside different labels. |
| Permit | Permit identifier, holder and validity period | A stamp may cover a required date. |

### Presentation outline

| Slide | Main point | Visual to use |
|---|---|---|
| 1 · Problem | One changed field can alter an identity decision. | Enlarge the birth date and MRZ on a fictional passport. |
| 2 · Capture | Document type determines which values to extract. | Scanner screenshot and the five document families. |
| 3 · Document checks | Compare independent representations of the same value. | Printed date beside its MRZ equivalent. |
| 4 · Forensics | Inspect where detectors agree and what could explain a false alarm. | The six maps below. |
| 5 · Identity | Document validity, liveness and similarity answer different questions. | The request sequence and face challenge. |
| 6 · Decision | A poor capture needs another attempt. | The worked low-quality example. |
| 7 · Evidence | A single case and a collection of scans require different exports. | Dossier anatomy and Reports view. |
| 8 · Evaluation | Count missed edits, false alarms and inconclusive cases separately. | The evaluation protocol and measured results when available. |

## Demo

Use fictional identities and a disposable database. The screenshots were captured from the current build on 2026-12-19 using fictional data. Use live scan results for evaluation.

1. **Scanner** — Select a document type and upload a clear image. Check the name, number and dates against the original. For a passport, inspect the machine-readable zone (MRZ) and its check digits.
2. **Analysis** — Compare the printed fields with the extracted values. Inspect any flagged regions alongside the original. A compression boundary can also come from scanning or re-saving.
3. **Threats** — Inspect potential matches against the **local watchlist**. An officer should confirm identifiers before acting on a name match.
4. **Vault** — Open the stored document and its version history. Repeat with a blurred copy. If a required value cannot be read, request a new capture. Treat any green default on an unfinished record as unreliable.
5. **Reports** — Inspect the loaded records and export the summary. This view requests up to 100 documents. A per-document evidence and audit dossier answers a different question — what happened to one scan?

![Screening interface](docs/screenshots/04_screening_dashboard.png)


## Product gallery

The images below are repository screenshots captured from the current build on 2026-12-19. They illustrate navigation and layout using fictional demo records.

### Home

Introduce the screening problem and enter the application.

![Home](docs/screenshots/01_landing_hero.png)

### Screening capabilities

Explain how OCR, image analysis and face comparison contribute different evidence.

![Screening capabilities](docs/screenshots/02_security_engines.png)

### Interactive preview

Use the animation to introduce capture. Only an uploaded test file exercises the analysis services.

![Interactive preview](docs/screenshots/03_3d_enclave_sandbox.png)

### Intelligence

Discuss how patterns across cases could help an investigator. Use measured server logs for latency.

![Intelligence](docs/screenshots/06_intelligence_stack.png)

### Threats

Review the local watchlist and inspect the underlying identifiers.

![Threats](docs/screenshots/07_threat_matrix.png)

### Vault

Select an artifact, inspect its version and open extraction, tampering, face, risk or screening details.

![Vault](docs/screenshots/08_document_vault.png)

### Reports

Compare the scope of the summary export with a single-document dossier.

![Reports](docs/screenshots/05_compliance_reports.png)

### Admin overview

Summarize organization users, completed scans, pending review cases, local watchlist entries and recent audit events.

![Admin overview](docs/screenshots/09_admin_overview.png)

### Review queue

Filter flagged or inconclusive cases, claim or assign ownership and record mandatory supervisor decisions beside the system verdict.

![Review queue](docs/screenshots/10_review_queue.png)

## Reading the evidence

| Question | Signal available in the code | What remains uncertain |
|---|---|---|
| What does the document say? | OCR, passport and visa parsers, dates, MRZ and check digits | A correct checksum cannot establish who issued it. |
| Could part of the image have changed? | Compression differences, noise, copy-move matches, boundaries, text and stamp candidates | Genuine scans can trigger the same signals. |
| Has a PDF been revised? | Structure, metadata and text-layer observations | Digital signature trust is unverified. |
| Does the presenter resemble the portrait? | Face comparison and challenge-based liveness paths | Performance on replay attacks needs recorded trials. |
| What should the officer inspect? | Semantic checks, screening summary, risk and tampering findings | An uncalibrated index is not a probability of fraud. |

| Compression differences | Repeated image features | Localized findings |
|:---:|:---:|:---:|
| ![ELA](docs/assets/forensics/ela_heatmap.jpg) | ![Feature matches](docs/assets/forensics/copy_move_matches.jpg) | ![Regions](docs/assets/forensics/localized_tampering.jpg) |

**Decision guide.** Keep unfinished work in processing. Route unreadable or conflicting evidence to review. Examine confirmed mismatches before rejection. Only consider clearance when required checks have finished and no contradictions remain. Consistent enforcement across all screens and exports is still being verified.


### How to inspect the maps

| Noise residual | Boundary response | Stamp candidates |
|:---:|:---:|:---:|
| ![Noise](docs/assets/forensics/noise_heatmap.jpg) | ![Boundary map](docs/assets/forensics/splicing_map.jpg) | ![Stamp candidates](docs/assets/forensics/stamp_candidates.jpg) |

A useful comparison starts with the original. Locate the flagged rectangle, identify the field underneath it and check whether a natural edge, seal, fold or printed rule explains the response. Then compare other signals over the same area.

#### [Capture quality](AI/image_tampering/forensic/quality.py)

Inspect sharpness, exposure and contrast before interpreting local artifacts. A blurred photograph can hide both genuine texture and editing traces.

#### [Screen recapture](AI/image_tampering/forensic/recapture.py)

Look for evidence associated with photographing a display or another representation. Recapture can arise from a legitimate workflow.

#### [Error level analysis](AI/image_tampering/forensic/ela.py)

Recompress the image and examine where pixel differences concentrate. High-contrast lettering can produce a strong response on a clean page.

#### [Repeated JPEG compression](AI/image_tampering/forensic/double_jpeg.py)

Look for compression history consistent with multiple encodes. Messaging applications routinely re-encode an entire image.

#### [Noise residuals](AI/image_tampering/forensic/noise.py)

Compare fine texture across nearby areas, especially around values and portraits. Smooth paper and printed photographs have naturally different texture.

#### [Copy and move](AI/image_tampering/forensic/copy_move.py)

Compare repeated local features that may indicate a copied patch. Security patterns and repeated logos also produce correspondences.

#### [Splicing](AI/image_tampering/forensic/splicing.py)

Inspect abrupt transitions around a region that might have been inserted. A physical photo border or laminate edge can resemble a splice.

#### [Portrait replacement](AI/image_tampering/forensic/photo_replacement.py)

Inspect the portrait region for evidence of a changed image boundary. A border anomaly alone cannot establish who is pictured.

#### [Writing and erasure](AI/image_tampering/forensic/content_alteration.py)

Look for added strokes and disrupted paper backgrounds over text. Legitimate signatures and stamps can cross printed fields.

#### [Text manipulation](AI/image_tampering/forensic/text_tampering.py)

Inspect local text consistency around dates, names and identifiers. Dense QR modules, barcodes and table lines are important negative controls.

#### [Stamps and seals](AI/image_tampering/forensic/stamp.py)

Identify candidate stamp regions for comparison with the printed page. An image candidate cannot authenticate a consular seal.

#### [File history](AI/image_tampering/forensic/metadata.py)

Read available file metadata for editing and encoding clues. Export tools can legitimately change or remove metadata.

#### [PDF structure](AI/image_tampering/forensic/pdf_structure.py)

Examine revision markers, font resources and the relationship between the text layer and rendered content. A revision can be legitimate. Signature validation requires separate trust checks.

#### [Localization](AI/image_tampering/forensic/localization.py)

Connect findings to a region so an officer can inspect the original pixels. Preserve the page number for multipage PDFs.

#### [Combining signals](AI/image_tampering/forensic/fusion.py)

Consider evidence from several detectors together with reliability and capture quality. Related compression features must not be interpreted as independent proof.

## Forensic innovations

**The central question is where the evidence agrees.** Imagine a passport whose entire page was compressed by a messaging app. The page also contains a tiny replacement digit. A page-wide compression score cannot tell an officer which digit to inspect. DocShield keeps local regions alongside document-wide signals so a reviewer can examine the physical location of a finding.

### From an upload to an explanation

~~~mermaid
flowchart TB
    F[Uploaded bytes] --> P{Input family}
    P -->|Image| I[Decode original pixels]
    P -->|PDF| D[Inspect structure and render pages]
    D --> I
    D --> H[File and page observations]
    I --> W[Working image]
    I --> N[Eligible native resolution tiles]
    W --> Q[Quality and recapture checks]
    W --> R[Color spaces and residuals]
    R --> A[Detector findings]
    N --> A
    A --> B[Map local boxes into page coordinates]
    B --> C[Associate overlapping evidence]
    H --> E[Combine eligible evidence]
    C --> E
    Q --> E
    E --> S[Outcome and explanation]
    C --> V[Regions for visual inspection]
~~~

The [pipeline entry point](AI/image_tampering/forensic/pipeline.py) handles image and PDF inputs. The following distinctions matter when demonstrating the system.

### 1. Preserve the page and inspect the detail

Downscaling is useful when matching features across a large page. It can also erase the difference between an original character and a pasted replacement. The image pipeline keeps the original dimensions and a working representation.

For eligible high-resolution inputs, overlapping tiles expose original pixels to selected detectors. The working image remains useful for SIFT matching and display. The [forensic configuration](AI/image_tampering/forensic/config.py) limits pixel and region workloads.

| Operation | Why the scale matters |
|---|---|
| Page-wide feature matching | Repeated patches may be far apart. Comparing isolated tiles could miss the relationship. |
| Text and erasure checks | A changed stroke can occupy only a few source pixels. |
| Noise comparison | Resampling changes the texture that the detector is trying to measure. |
| Boundary inspection | A paste edge can cross a tile boundary. Overlap helps retain its neighborhood. |
| Display | The box has to follow the original field when a reviewer changes zoom. |

**Demonstration.** Start with a clean synthetic page and create a copy with one changed digit. Compare the original-resolution field crops beside the reduced full-page view. Keep the same scale for both crops. A convincing demonstration shows the location even when the detector misses it.

### 2. Read the same pixels in several ways

The [representation builder](AI/image_tampering/forensic/representations.py) prepares multiple views of the working image. Each view preserves or emphasizes different information.

| Representation | What it emphasizes | Useful question |
|---|---|---|
| RGB | Visible color | What does the officer see in the source? |
| Grayscale | Intensity, strokes and edges | Does the number sit on a different background? |
| HSV | Hue and saturation | Does colored ink cross otherwise similar text? |
| LAB | Lightness and color differences | Does a patch change color independently of brightness? |
| Noise residual | Fine variation left after smoothing | Does texture disappear around one edited field? |

These views share the same source image. Agreement between them can localize a clue, but it does not produce independent statistical proof.

### 3. Separate image quality from suspicion

The [reliability estimator](AI/image_tampering/forensic/reliability.py) combines size, blur, JPEG quality, recapture likelihood and screenshot likelihood. A small image with strong blur may have very little trustworthy texture left.

~~~text
reliability = size factor
            × blur factor
            × compression factor
            × recapture factor
            × screenshot factor
~~~

The implementation bounds the result between zero and one. This quantity describes the usability of image evidence. It cannot tell an officer the probability that a person submitted a fake document.

| Capture problem | What may disappear | Useful next capture |
|---|---|---|
| Motion blur | Thin digit strokes and portrait edges | Stabilize the camera and refocus. |
| Reflections | A date or part of the machine-readable line | Change the lighting angle and keep the page flat. |
| Heavy compression | Texture and subtle boundary differences | Request the original upload. |
| Screenshot | Native metadata and acquisition history | Request the original file or a fresh scan. |
| Photograph of a screen | Genuine print texture beneath display patterns | Capture the physical document directly. |

### 4. Locate agreement across detectors

A date box and a whole-page finding are different objects. The [localizer](AI/image_tampering/forensic/localization.py) handles region overlap and merging. [Spatial correlation](AI/image_tampering/fusion/spatial_correlation.py) provides coordinate normalization and overlap calculations. [Region fusion](AI/image_tampering/fusion/region_fusion.py) attributes supporting signals and builds region reasons.

Two useful geometric quantities answer different questions.

~~~text
Intersection over union = shared area / area covered by either box

Overlap of smaller box = shared area / area of the smaller box
~~~

A character box fully inside a much larger text-line box has complete containment but low intersection over union. Preserving that distinction helps explain why a small field deserves attention even when the containing line is large.

**Worked geometry.** Suppose two hypothetical boxes each cover 100 square pixels and share 60. Their union covers 140. The intersection over union is 60/140, while the smaller-box overlap is 60/100. These are geometric examples, not model thresholds.

### 5. Trace the fusion decision

The [fusion engine](AI/image_tampering/fusion/engine.py) carries the analysis through several distinct operations.

1. [Normalize detector scores](AI/image_tampering/fusion/normalizer.py) into comparable representations.
2. Keep raw detector regions available for attribution.
3. Associate supporting signals with localized boxes on the page.
4. Evaluate regional support when combining evidence.
5. Compute the overall score using the applicable fusion rules.
6. Identify disagreement between signals.
7. Generate [human-readable explanations](AI/image_tampering/fusion/explanation_engine.py) and assemble evidence.

A useful explanation should let an officer return to a specific location. “Inspect the portrait boundary on page two” gives the officer a concrete action. A single high score leaves that work unexplained.

### 6. Keep PDF structure separate from rendered appearance

A PDF can contain selectable text, a scan, multiple embedded images or a mixture. Rasterizing it creates pixels that did not necessarily exist as a camera image. The PDF branch distinguishes digital input from other classes and can mark individual image checks as inapplicable.

| Layer | Evidence | Interpretation |
|---|---|---|
| File | Producer, creator and revision clues | How the file may have been assembled |
| Page | Text layer, font resources and rendered content | Whether visible and embedded representations warrant comparison |
| Region | Local detector findings and coordinates | Which area the officer should inspect |
| Document | Strongest page and detector observations | Which page deserves attention first |

The implementation tags regions by page, identifies suspicious pages, assigns unique region identifiers and combines findings across pages. The strongest result for one detector can come from a different page than the strongest result for another. Always retain page provenance when comparing them.

**Example.** A two-page file includes a clean bio page and an edited supporting page. A useful test checks both whether the edit was detected and whether the system placed it on page two. A document-level warning alone cannot establish localization quality.

## Six investigation examples

The following walkthroughs are evaluation scenarios. Each pairs a suspected modification with a plausible innocent explanation and a control.

### A. Date of birth edited after scanning

**Question** — Can the reviewer distinguish a changed digit from an OCR substitution?

1. Compare the printed date with the extracted value.
2. Read the encoded date and inspect its check digit.
3. Inspect spacing, stroke width and background continuity around the disputed digit.
4. Look for agreement between text, residual and boundary findings.
5. Repeat with the same clean page saved at the same JPEG quality.

A legible conflict deserves investigation. If the printed digit is obscured, retain the uncertainty and request a clearer original.

### B. Portrait pasted into an existing frame

**Question** — Is the photograph inconsistent with the area around it?

1. Inspect the four borders and corners at the source resolution.
2. Check for abrupt changes in texture or an unnatural rectangular seam.
3. Compare the photograph with a genuine control from a similar layout.
4. Evaluate presenter similarity separately after the required liveness step.

A genuine laminated photograph can have strong edges. Conversely, a replacement portrait may match the presenter perfectly. The portrait comparison and the document-integrity check address different risks.

### C. Stamp copied from another part of a page

**Question** — Do two seal impressions contain unexpectedly similar detail?

1. Locate stamp candidates and check their overlap with text.
2. Inspect repeated local features in the surrounding regions.
3. Compare the apparent orientation and exact placement of imperfections.
4. Include a control with repeated printed logos or security motifs.

Repeated artwork is common on official stationery. A candidate requires context and, where available, an authorized reference specimen.

### D. Text covered with a solid patch or colored stroke

**Question** — Did a mark obscure an important value?

1. Compare the patch with the surrounding paper color.
2. Check whether the mark crosses a required identifier.
3. Review loss of background texture and any new writing.
4. Test clean tables, QR codes, barcodes, signatures and colored stamps.

An unreadable field remains unreadable even if the cause is unknown. The content-alteration detector has a restricted role in the provisional configuration described below.

### E. Metadata changed without visible pixel edits

**Question** — Does the file history justify closer inspection?

1. Preserve the source bytes and digest.
2. Compare available editing and encoding metadata.
3. Inspect for a localized change in the visible content.
4. Compare a clean file exported through the same software.

Metadata may change during routine conversion. Missing metadata is also common. Keep provenance observations distinct from a confirmed visible modification.

### F. Clean document photographed from a phone

**Question** — Can the officer recognize when the capture destroyed useful evidence?

1. Inspect scale, blur, compression and screen recapture observations.
2. Compare the photo with an original digital copy where authorized.
3. Look for page-wide display artifacts rather than isolated field changes.
4. Request a direct capture when confidence in the evidence is insufficient.

A retake is a meaningful operational outcome. Count it separately from both successful clearance and detection.

## Calibration and decision logic

### Detector roles

The [detector calibration file](AI/image_tampering/calibration/detectors_v1.json) records provisional decisions from synthetic comparisons.

| Detector | Role | Reason |
|---|---|---|
| Content alteration | Informational only | A clean portrait triggered the detector in the small validation slice. Its findings are excluded from the fusion decision. |
| Double JPEG | Supporting only | Routine rescanning and upload conversion can create the same signature. It cannot independently justify escalation. |

The distinction between generating a signal and allowing it to affect a decision is important. A detector may remain useful for investigation while its influence on the verdict is restricted.

### Four forensic outcomes

The [outcome selector](AI/image_tampering/calibration/outcomes.py) returns both a label and the source of that decision.

| First applicable condition | Result | Provenance |
|---|---|---|
| Forensic evidence is unreliable | INCONCLUSIVE | Quality fallback |
| Semantic signals are present | SUSPICIOUS | Semantic fallback |
| Eligible calibrated model and valid thresholds | GENUINE, SUSPICIOUS or TAMPERED according to the thresholds | Versioned calibrated fusion |
| Rule-based risk is medium, high or critical | SUSPICIOUS | Hand-rule fallback |
| Remaining low-risk fallback | GENUINE | Hand-rule fallback |

A fallback GENUINE label only describes this detector path. It does not establish that every field was read or that the presenter was verified. The screening decision must also consider missing evidence.

### Why the model probability is disabled

The [fusion calibration record](AI/image_tampering/calibration/fusion_v1.json) documents six synthetic training source documents and two synthetic validation sources. That evidence is too limited to establish real-world probabilities. The configuration disables the learned artifact for operational probability and threshold decisions.

The distinction matters when presenting results. A detector index can rank cases for inspection. Claiming that the same index is the chance of fraud would require a separate calibration study.

### How to evaluate a detector change

1. Freeze a source-grouped split before changing detector settings.
2. Record results with the existing detector configuration.
3. Change one detector role or one configured threshold at a time.
4. Re-run the same controls, edited files and degraded variants.
5. Count the cases that changed from correct to incorrect and the reverse.
6. Inspect false positives by field type and capture method.
7. Report the number of inconclusive cases even when the detection rate improves.
8. Keep a new configuration only when independent evidence supports the change.

## Identity checks

### Printed text and machine-readable data

The [passport parser](backend/src/services/parsers/passportParser.js) and [visa parser](backend/src/services/parsers/visaParser.js) interpret structured lines alongside extracted fields. For a TD3 passport, inspect both 44-character lines, the document number, birth date, expiry and check digits. Preserve the raw value when normalizing filler characters or likely OCR substitutions.

**Worked example.** The printed date reads 14 May 1998. The encoded date appears to read 19 May 1998. Inspect the two digits and the check digit. If glare covers the printed day, ask for a retake. If both values remain legible and disagree, record the contradiction and escalate.

**Design for stronger MRZ evidence.** Compare each field with the visual inspection zone. Measure character spacing against the fixed-pitch line and flag localized deviations. Evaluate on clean scans as well as edits before introducing a new verdict rule.

### Presenter verification

The [face service](AI/face) separates detection, embeddings, comparison and liveness. The browser can request a challenge before submitting face evidence. A high similarity score cannot compensate for an incomplete challenge.

~~~mermaid
flowchart TD
  A[Capture portrait and challenge response] --> B{Usable capture?}
  B -->|No| C[Request a retake]
  B -->|Yes| D{Liveness established?}
  D -->|Uncertain| E[Hold for review]
  D -->|Yes| F[Compare presenter with document portrait]
  F --> G[Record comparison evidence]
~~~

This diagram describes the required decision policy. A successful face comparison does not authenticate the document itself.

### Design for linked identities

| Evidence | Comparison | Information for the officer |
|---|---|---|
| DUPLICATE_FILE | Equal SHA-256 within one organization | Earlier scan, time, officer and verdict, subject to access rights |
| NEAR_DUPLICATE_FILE | Perceptual hashes within a configured Hamming distance | Candidate resized or recompressed copies to inspect |
| IDENTITY_CONFLICT | Same number with conflicting name, birth date or portrait | Original and conflicting values with source quality |
| REUSE_ALERT | Number or face seen at another checkpoint within a configured window | Checkpoints and elapsed time |
| MULTIPLE_IDENTITY | A liveness-gated face match linked to different identity details | Authorized links to the relevant scans |
| CROSS_DOCUMENT_MISMATCH | Legible passport and visa fields disagree | Side-by-side values and OCR confidence |

A repeated file can be a legitimate resubmission. Escalate a conflict for review and reserve rejection for confirmed contradictions. Organization-level matching must respect access rights even when two officers submit related documents.

#### Gallery search and retention

The proposed one-to-many search uses encrypted 512-dimensional ArcFace embeddings linked to scan IDs and document numbers. Only a successful liveness-gated match qualifies for enrollment. Compare cosine similarity on same-person and different-person pairs before selecting a threshold. Restrict searches by role, log each query, expire records by retention policy and support deletion by scan.

#### Passport and visa comparison

| Field | Comparison rule |
|---|---|
| Passport number | Compare with the visa's linked passport field. Keep the visa serial separate. |
| Surname and given names | Normalize spacing, case and MRZ fillers. Preserve raw spellings. |
| Birth date | Compare parsed dates only after resolving ambiguous formats. |
| Nationality | Map recognized codes to a consistent representation. |
| Validity | Inspect the visa validity period against passport expiry. |
| Unreadable value | Display NOT COMPARED and request a clearer view. |

#### Local watchlist

The [watchlist routes](backend/src/routes/watchlist.routes.js) support listing, creating and deactivating entries. The extended design combines document-number matching with name and birth date, validates CSV imports, excludes expired entries and identifies the source as the local watchlist. A mock registry must remain clearly labeled.

## Officer workflows

### Admin panel

The single-organization operations console at <code>/admin</code> (tabs: **Overview**, **Users and Roles**, **Review Queue**, **Watchlist**, **Audit Trail**, **Policies**, and **System Status**) enforces all authorization checks on the server while filtering UI navigation per role.

#### Permission matrix

| Role (slug) | Screens &amp; owns scans | Request manual review | Claim &amp; resolve queue | Read all org scans | Manage watchlist | Read &amp; export audit log | Users, policies &amp; system status |
|---|---|---|---|---|---|---|---|
| **Officer** (<code>screening_officer</code>) | Yes | Yes | No (403) | No (own only) | No (403) | No (403) | No (403) |
| **Supervisor** (<code>supervisor</code>) | Yes | Yes | Yes | Yes | Yes (add, edit, CSV import, deactivate) | No (403) | No (403) |
| **Auditor** (<code>auditor</code>) | Read-only scans | No (403) | No (403) | Yes | Read-only list | Yes (read &amp; CSV export) | No (403) |
| **Admin** (<code>super_admin</code>) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

#### Review queue flow

1. Screenings yielding <code>REVIEW_REQUIRED</code>, <code>SUSPICIOUS</code>, <code>INCONCLUSIVE</code>, or <code>NEEDS_REVIEW</code> auto-enqueue into <code>review_cases</code>, or an Officer can submit a case via <code>POST /api/v1/documents/:id/request-review</code>.
2. Supervisors filter by status, document type, date range, or assignee, inspect status counts and the oldest waiting case, and atomically claim (<code>409 REVIEW_CLAIM_CONFLICT</code> if claimed by another supervisor) or assign the case.
3. Resolving as <code>APPROVE</code>, <code>REJECT</code>, or <code>REQUEST_RETAKE</code> requires a mandatory note. The officer decision and full event history (<code>review_case_events</code>) sit alongside the original <code>system_verdict</code>, which is never overwritten.

#### Local watchlist management

Watchlist entries support create, edit, deactivate, date-range expiry (<code>expires_at</code>), bulk CSV import with a per-row validation error report, and matching by both document number and normalized full name + date of birth. All entries identify their source as <code>local watchlist</code>. A mock external registry adapter is present as a clearly labeled **Roadmap** stub.

#### Append-only audit trail

DocShield maintains an **append-only audit log** (not a cryptographic HMAC/Merkle ledger; tamper-evident hash chaining remains on the **Roadmap**). Events cover login, logout, failed login, document view/download, export, screening, manual review decisions, user/role/disable/session-revocation changes, watchlist mutations/imports, and policy updates (old vs new values). Logs filter by actor, action, date range, and search text, and CSV exports are themselves audited.

#### Security and biometric policies

Effective policy defaults live in [policyDefaults](backend/src/config/policyDefaults.js) and are overridden by validated database values in <code>policies</code> (with a short cache invalidated immediately upon save):

| Policy key | Default | Validated range | Enforced by |
|---|---|---|---|
| <code>face_match_threshold</code> | <code>0.45</code> | <code>0.30</code> – <code>0.75</code> | Face match pass/review decision |
| <code>liveness_strictness</code> | <code>STRICT</code> | <code>STANDARD</code> \| <code>STRICT</code> | Clear-frame count, blur ratio &amp; PAD cutoff |
| <code>tampering_sensitivity</code> | <code>40</code> | <code>20</code> – <code>60</code> | Tampering suspicion escalation threshold |
| <code>session_inactivity_timeout</code> | <code>30</code> min | <code>5</code> – <code>120</code> min | Request-level token inactivity timeout |

#### System status

System status probes live MySQL latency (<code>SELECT 1</code>), FastAPI <code>/ready</code>, loaded biometric models, on-disk calibration file versions, OS metrics, and recent <code>p50</code> / <code>p95</code> stage latencies computed from the database (reporting <code>unavailable</code> rather than placeholder metrics when offline).

### Design for hardware isolation and external registries (Roadmap)

Hardware Trusted Execution Environments (Intel SGX / AMD SEV-SNP / AWS Nitro), FIPS 140-3 HSM key management, SOC 2 certification, cryptographic HMAC/Merkle audit chaining, multi-tenant organization switching in the admin UI, and live external watchlist integrations are **Roadmap** architecture targets and are not active in this codebase.

### Single-document review

Open the Vault record, check its version and compare the extraction with the document. Inspect tampering regions before interpreting risk. Read the screening reasons and check whether biometric capture is still pending. A completed upload alone says nothing about the identity.

### Design for consistent decisions

| Observation | Display or action |
|---|---|
| Work still running | PROCESSING with the current stage |
| Expiry or nationality unread | NOT READ for that field |
| No usable forensic result | INCONCLUSIVE, with the reason when available |
| Missing required evidence or unresolved suspicion | REVIEW_REQUIRED |
| Confirmed tampering, checksum failure, watchlist hit, type or face mismatch | REJECTED with the triggering evidence |
| All required checks complete and no unresolved evidence | PASSED |
| Service unavailable | Explicit error and retry path |

Keep the raw forensic outcome separate from the screening verdict. GENUINE, SUSPICIOUS, TAMPERED and INCONCLUSIVE describe forensic evidence. Label an uncalibrated index clearly. Never invent a numerical risk for an unfinished scan.

### Design for batch screening

1. Select up to 20 files. A batch submission returns a batch ID and a record for each item.
2. Process files with bounded concurrency. Report progress per file and retry only the failed items.
3. Group results into Cleared, Review, Rejected and Inconclusive. Sort within each group by risk where available.
4. Report counts, average processing time, total elapsed time and throughput. Export the same filtered rows to CSV.
5. Demonstrate with ten files including a failed upload, a retry and a scan requiring review.

### Design for manual decisions

A review queue collects REVIEW_REQUIRED, SUSPICIOUS, INCONCLUSIVE and NEEDS_REVIEW cases. A supervisor can claim or assign a case, inspect the evidence and record approval, rejection or a retake request with a mandatory note. Preserve assignment history and show the officer decision beside the original system verdict.

| Role | Intended access |
|---|---|
| Officer | Submit scans, inspect authorized records and request review |
| Supervisor | Assign and resolve cases with documented reasons |
| Administrator | Manage validated policies and service settings |
| Auditor | Read authorized decisions and audit history |

### Design for policy and timing

Policy changes should persist in MySQL with actor, time and validation ranges. Apply face threshold, liveness strictness, tampering sensitivity and session timeout in the services that enforce them. Measure database and AI readiness, model versions and recent scan latency.

Record start, end, duration and outcome for upload, OCR, validation, tampering, liveness, face comparison, risk and verdict. Keep stage details free of images and personal values. Display elapsed wall time separately because concurrent operations can overlap.

## Evidence dossier

A **per-document evidence and audit dossier** reconstructs one screening decision. The [Reports generator](frontend/src/lib/pdfReportGenerator.ts) prepares a broader summary. Their audiences and data requirements differ.

| Single case | Summary report |
|---|---|
| Which version did the officer examine? | Which records are included? |
| What did OCR read and which checks disagreed? | How are the loaded records distributed by outcome? |
| Which region needs inspection? | How many records still need attention? |
| What did the officer decide and why? | What time period and filters were used? |

### Design for the exported PDF

1. **Case details** — Scan ID, document type, version, officer, timestamp and full SHA-256.
2. **Decision** — System verdict, separate officer resolution, score breakdown and outstanding checks.
3. **Visual evidence** — Role-permitted document image, heatmap, flagged boxes and page references.
4. **Field evidence** — OCR confidence, normalized values, validation rules and MRZ discrepancies.
5. **Linked evidence** — Duplicate, reuse, identity and passport–visa findings with authorized references.
6. **Audit trail** — Stage timing, resolution notes, limitations and recommended action. Exclude live selfies and liveness footage.

### Worked case · unreadable capture

**Observation** — Glare obscures the expiry date. The machine-readable line cannot be reconstructed reliably. The photograph alone cannot resolve those fields.

**Officer summary in English** — The expiry date could not be read. Request a clearer image of the original document.

**Officer summary in Hindi** — समाप्ति तिथि पढ़ी नहीं जा सकी। मूल दस्तावेज़ की अधिक स्पष्ट तस्वीर माँगें।

The bilingual design maps each sentence to a recorded finding through a phrase table. If a field has no evidence, omit the corresponding conclusion. Test PDF rendering with real Hindi text before using a multilingual export.

### Design for two evidence graphs

- **Case graph** — Select a field to trace its OCR region, confidence, validation rule, forensic overlap and contribution to the verdict. Show the same information in accessible cards.
- **Identity graph** — Connect authorized face clusters, numbers, names and hashes. Highlight one face linked to multiple identities or the same name with different birth dates. Selecting a node should list the permitted scans.

## Architecture

~~~mermaid
flowchart LR
  U[Officer] --> F[React + TypeScript]
  F --> N[Express API]
  N --> M[(MySQL)]
  N --> S[Encrypted document storage]
  N --> A[FastAPI]
  A --> O[OCR and field extraction]
  A --> T[Image and PDF forensics]
  A --> B[Face checks]
  N --> R[Validation and screening]
  R --> M
~~~

- [Frontend](frontend/src/pages) provides Scanner, Analysis, Vault, Threats, Intelligence, Reports and administration. [API clients](frontend/src/lib/api) define browser requests.
- [Backend](backend/src/services) manages sessions, memberships, document versions, audit events, validation and screening. [Routes](backend/src/routes) define the HTTP interface.
- [AI service](AI/app.py) exposes Python analysis. See [document processing](AI/document_detection), [forensics](AI/image_tampering) and [face processing](AI/face).
- File versions carry SHA-256 digests. A digest identifies the uploaded bytes. It cannot establish whether someone edited the file before upload.

## Request flow

~~~mermaid
sequenceDiagram
    participant UI as Scanner
    participant API as Express
    participant DB as MySQL
    participant AI as Python service
    UI->>API: Upload file and selected type
    API->>DB: Create document and version
    API-->>UI: Document identifier
    UI->>API: Verify document
    API->>AI: Read text and identify document
    AI-->>API: Fields and OCR observations
    API->>API: Validate fields and local rules
    API->>AI: Inspect image or PDF
    AI-->>API: Findings and regions
    opt Face input supplied
        API->>AI: Request face comparison
    end
    API->>DB: Record screening evidence
    API-->>UI: Stage results and reasons
~~~

See the [verification pipeline](backend/src/services/verification/verificationPipeline.service.js). Detection, validation and tampering are separate stages. Forensics can still run after a validation issue. An eligible scan without face input can wait for camera capture.

## API reference

Use the Express prefix <code>/api/v1</code>. Sign in through the auth routes. Supply a bearer access token and the authorized organization in <code>x-organization-id</code>. For uploads send multipart form data with the file, name and documentType. Keep tokens and file contents out of logs.

### Document operations

The handler names below link the [Express route definitions](backend/src/routes/document.routes.js) to the [controllers](backend/src/controllers).

| Method | Relative path | Handler |
|---|---|---|
| POST | <code>/documents/</code> | uploadDocument |
| GET | <code>/documents/</code> | listDocuments |
| GET | <code>/documents/:id</code> | getDocumentById |
| GET | <code>/documents/:id/download</code> | downloadDocument |
| GET | <code>/documents/:id/preview</code> | previewDocument |
| PATCH | <code>/documents/:id</code> | updateMetadata |
| DELETE | <code>/documents/:id</code> | deleteDocument |
| POST | <code>/documents/:id/versions</code> | uploadNewVersion |
| GET | <code>/documents/:id/versions</code> | listVersions |
| GET | <code>/documents/:id/versions/:versionNumber/download</code> | downloadVersion |
| POST | <code>/documents/:id/process</code> | triggerProcessing |
| GET | <code>/documents/:id/processing-status</code> | getProcessingStatus |
| GET | <code>/documents/:id/extraction</code> | getExtraction |
| POST | <code>/documents/:id/analysis/run</code> | runAnalysis |
| GET | <code>/documents/:id/analysis</code> | getLatestAnalysis |
| GET | <code>/documents/:id/findings</code> | getFindings |
| GET | <code>/documents/:id/risk-indicators</code> | getRiskIndicators |
| POST | <code>/documents/:id/tampering/analyze</code> | runTamperingAnalysis |
| GET | <code>/documents/:id/tampering</code> | getTamperingAnalysis |
| POST | <code>/documents/:id/face-verification/liveness-challenge</code> | createLivenessChallenge, |
| POST | <code>/documents/:id/face-verification</code> | runFaceVerification |
| GET | <code>/documents/:id/face-verification</code> | getFaceVerification |
| POST | <code>/documents/:id/risk/calculate</code> | calculateRisk |
| GET | <code>/documents/:id/risk</code> | getRiskScore |
| POST | <code>/documents/:id/screening/run</code> | runScreening |
| GET | <code>/documents/:id/screening</code> | getScreening |
| POST | <code>/documents/:id/verify-pipeline</code> | runVerificationPipeline |

### Admin panel routes

Admin and governance routes under <code>/api/v1</code> enforce JWT authentication and route-level permissions via <code>requirePermission</code>:

| Method | Relative path | Minimum role(s) | Permission |
|---|---|---|---|
| POST | <code>/documents/:id/request-review</code> | Officer, Supervisor, Admin | <code>screening:run</code> / <code>documents:read</code> |
| GET | <code>/admin/review-queue</code> | Supervisor, Auditor, Admin | <code>review_queue:read</code> |
| GET | <code>/admin/review-queue/:caseId</code> | Supervisor, Auditor, Admin | <code>review_queue:read</code> |
| POST | <code>/admin/review-queue/:caseId/claim</code> | Supervisor, Admin | <code>review_queue:claim</code> |
| POST | <code>/admin/review-queue/:caseId/assign</code> | Supervisor, Admin | <code>review_queue:claim</code> |
| POST | <code>/admin/review-queue/:caseId/resolve</code> | Supervisor, Admin | <code>review_queue:resolve</code> |
| GET | <code>/watchlists</code> | Supervisor, Auditor, Admin | <code>watchlist:read</code> |
| POST | <code>/watchlists</code> | Supervisor, Admin | <code>watchlist:create</code> |
| PATCH | <code>/watchlists/:id</code> | Supervisor, Admin | <code>watchlist:update</code> |
| POST | <code>/watchlists/import</code> | Supervisor, Admin | <code>watchlist:import</code> |
| DELETE | <code>/watchlists/:id</code> | Supervisor, Admin | <code>watchlist:delete</code> |
| GET | <code>/audit-logs</code> | Auditor, Admin | <code>audit_logs:read</code> |
| GET | <code>/audit-logs/export</code> | Auditor, Admin | <code>audit_logs:export</code> |
| GET | <code>/users</code>, <code>/users/:id</code> | Admin | <code>users:read</code> |
| GET | <code>/users/roles</code> | Admin | <code>roles:read</code> |
| POST | <code>/users/invite</code>, <code>/users</code> | Admin | <code>users:create</code> |
| PATCH | <code>/users/:id</code> | Admin | <code>users:update</code> |
| POST | <code>/users/:id/revoke-sessions</code> | Admin | <code>users:update</code> |
| GET | <code>/admin/overview</code> | Supervisor, Admin | <code>admin:overview</code> |
| GET | <code>/admin/telemetry</code> | Admin | <code>system_status:read</code> |
| GET | <code>/admin/policies</code> | Admin | <code>policies:read</code> |
| PUT | <code>/admin/policies</code> | Admin | <code>policies:update</code> |

### AI service

| Method | Path | Purpose |
|---|---|---|
| GET | /health | Check the running process |
| GET | /ready | Inspect service readiness |
| GET | /api/v1/document/document-types | Discover supported document types |
| POST | /api/v1/document/screen-document | Run document processing |
| GET | /api/v1/tampering/health | Check the forensic module |
| POST | /api/v1/tampering/analyze | Inspect image or PDF evidence |
| POST | /api/v1/face/detect | Locate faces |
| POST | /api/v1/face/verify | Compare faces |
| POST | /api/v1/face/liveness/challenge | Request a challenge |
| POST | /api/v1/face/liveness | Evaluate liveness |

See [document](AI/api/document.py), [face](AI/api/face.py) and [tampering](AI/api/tampering.py) for request schemas. Keep the analysis service behind the application boundary.

## Data and privacy

### Database map

The [SQL migrations](backend/src/database/migrations) describe the application records. Use the migration runner so dependent tables exist before inserts.

| Migration group | Records | Purpose |
|---|---|---|
| 001–008 | Users, roles, permissions, tokens and audit logs | Sessions and accountability |
| 009–011 | Organizations, members and invitations | Membership context |
| 012–015 | Documents, versions, processing status and jobs | Upload lifecycle |
| 016–019 | Extractions, analyses, findings and indicators | Source evidence |
| 020–024 | Tampering, face checks, risk, screening and watchlists | Decision inputs |
| 025–031 | Timestamps, skipped states, encryption metadata, lookup indexes and liveness statuses | Version handling and retrieval |
| 032–034 | Review queue cases/events, watchlist DOB/expiry/source, policies and session activity | Admin governance and enforced settings |

### Handling sensitive data

- **Audit log privacy**: Audit entries store actor ID, action, resource type/ID, timestamp, IP/user-agent summary, sanitized policy diffs (old vs new), and status metadata. The audit serializer recursively strips and **never stores** raw images, selfies, video frames, face crops, portraits, extracted OCR/document text, passwords, or raw access/refresh tokens.

- Keep file encryption keys separate from database backups. Losing the key can make stored versions unreadable.
- Use fictional documents for demos. Review exported files for identifiers before sharing screenshots.
- Enforce account and organization access on the server for lists, counts, previews and downloads.
- Keep live selfies, video frames and face crops out of persistent metadata and logs. Remove temporary files even on failure.
- Treat embeddings as sensitive data. Require explicit retention and deletion controls before gallery enrollment.

## Engineering decisions

### Repository map

~~~text
DocShield-AI/
├── AI/
│   ├── app.py                    FastAPI application and startup resources
│   ├── api/                      Document, tampering and face routes
│   ├── core/                     Configuration and application middleware
│   ├── document_detection/       OCR, preprocessing and validation
│   ├── face/                     Detection, embeddings, liveness and comparison
│   ├── image_tampering/
│   │   ├── forensic/             File analysis, detector modules and region maps
│   │   ├── fusion/               Normalization, attribution and explanations
│   │   ├── calibration/          Versioned evidence policies
│   │   └── tools/                Benchmarking and evaluation utilities
│   └── tests/                    Regression fixtures and evaluation scripts
├── backend/
│   ├── src/
│   │   ├── controllers/          HTTP input and response handling
│   │   ├── database/             SQL schema, migration runner and seed data
│   │   ├── middleware/           Authentication and organization context
│   │   ├── repositories/         Parameterized persistence queries
│   │   ├── routes/               Endpoint definitions
│   │   └── services/             Screening, validation and storage logic
│   └── tests/                    Node unit and integration suites
├── frontend/
│   └── src/
│       ├── components/           Shared interface and scanner components
│       ├── context/              Session and application state
│       ├── lib/                  API clients, reporting and result helpers
│       ├── pages/                Officer and administrator views
│       └── types/                TypeScript response contracts
└── docs/                         Product screenshots, logo and forensic visuals
~~~

### Why the API keeps document versions

A re-upload can correct a poorly photographed page. It must still be possible to determine which bytes produced a finding. The [document service](backend/src/services/document.service.js) creates a document and its initial version within a database transaction after storage succeeds.

A subsequent version receives its own identifier, filename, size, digest and storage metadata. When reviewing a historical finding, compare the version identifier before combining it with the active preview. A successful check on an earlier version cannot certify a replacement upload.

### File storage and integrity

The [storage service](backend/src/services/storage.service.js) works with the [document encryption service](backend/src/services/security/documentEncryption.service.js). The configured Cloudinary path stores an encrypted payload. Database version records include the fields needed to interpret it.

| Value | Purpose |
|---|---|
| SHA-256 | Compare original file bytes with retrieved plaintext |
| AES-256-GCM | Encrypt the document and authenticate the ciphertext |
| Initialization vector | Supply the per-encryption input required for decryption |
| Authentication tag | Detect a failed authenticated decryption |
| Key version | Identify which key version belongs to the stored payload |
| Storage reference | Locate the corresponding object |

Always configure an independent key. The repository includes development fallback behavior that must be removed or disabled before handling real identity material. Replacing an encryption key without migrating existing records can make historical versions unreadable.

### Organization membership and personal history

An organization establishes a workspace. A personal history screen should only list the signed-in uploader's own documents. The same restriction needs to apply to pagination counts, search, direct links, previews, version downloads and derived evidence.

**Two-account acceptance test**

1. Create two fictional accounts with membership in the same organization.
2. Sign in as the first account and upload a uniquely named fixture.
3. Confirm the uploader can open the document and its version history.
4. Sign out and enter the second account in the same browser.
5. Check the Vault, Analysis, Threats and Reports document lists.
6. Search for the unique filename and inspect the total count.
7. Try the original document link. It should disclose no document metadata.
8. Upload a different fixture as the second account and verify separation in both directions.

A shared operational review queue needs a separate authorized access policy. Never grant broad visibility through an uploader query parameter.

### Field extraction across pages

The [OCR service](AI/document_detection/ocr/service.py) can process PDF pages. The [document stage](backend/src/services/verification/documentStage.service.js) compares candidate parser output across page texts for passport and visa documents. It considers populated values and MRZ validity when selecting domain fields.

When both the Python extractor and the backend parser return MRZ data, the stage examines line availability and the supplied validation object. During debugging, preserve page-level text long enough to determine where a missing field originated. Do not copy personal text into shared logs.

### Checksums and validation

The [validation service](backend/src/services/validation/documentValidation.service.js) handles several date representations, normalization of OCR confusions in numeric MRZ positions and Verhoeff checks for Aadhaar numbers.

- A check digit can detect some transcription errors.
- A date comparison can reveal an inconsistent chronology.
- A local watchlist hit can identify a record requiring follow-up.
- None of these checks alone establishes cryptographic issuer authenticity.

### Service boundaries and startup

The browser communicates with Express. Express keeps the account context and requests analysis. FastAPI initializes shared resources so a long-lived service can reuse them across scans.

Forensic analysis also has a command-line bridge. A fresh process can add Python import and initialization overhead. Record whether the HTTP or subprocess path handled each timing trial before comparing results.

## Local setup

Use Node.js with npm, Python with venv and a running MySQL instance. Run each block from the repository root in a separate terminal.

**1. Python service** (PowerShell)

~~~powershell
cd AI
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

On Linux or macOS use .venv/bin/python. Check http://127.0.0.1:8000/docs and allow time for model initialization.

**2. API and database**

Create an empty MySQL database. Copy [backend/.env.example](backend/.env.example) to backend/.env only if missing. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. Use independent random JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values. Generate DOC_ENCRYPTION_KEY with the command below and retain it securely for existing files.

~~~sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
~~~

Configure the Cloudinary cloud name, API key and secret for storage. Set AI_SERVICE_URL to http://127.0.0.1:8000 and FRONTEND_URL to the Vite origin. Keep credentials out of Git and screenshots.

~~~sh
cd backend
npm ci
npm run migrate
npm run dev
~~~

For a disposable development database, inspect [the seed script](backend/src/database/seed.js) before running <code>npm run seed</code> from <code>backend</code>. Seeding provisions one demo organization (<code>global-security</code>) with 57 permissions and 4 demo role accounts (credentials are defined in [the seed script](backend/src/database/seed.js); change them immediately outside local demos):

- **Admin**: <code>admin@docshield.ai</code> (<code>super_admin</code>)
- **Supervisor**: <code>supervisor@docshield.ai</code> (<code>supervisor</code>)
- **Officer**: <code>officer@docshield.ai</code> (<code>screening_officer</code>)
- **Auditor**: <code>auditor@docshield.ai</code> (<code>auditor</code>)

Check MySQL connectivity if migration fails. Check storage credentials if uploads fail.

**3. Browser**

~~~sh
cd frontend
npm ci
npm run dev
~~~

Open the Vite URL, normally http://localhost:5173. Sign in and select an organization. Use synthetic data until access isolation, retention and export permissions have been verified.

## Verification

Run from the indicated directory. A passing unit suite alone cannot establish field accuracy.

| Directory | Command | Evidence |
|---|---|---|
| backend | npm test | [Registered Node suites](backend/tests/run_all.js) |
| backend | node --test tests/verificationPipeline.test.js | Pipeline behavior |
| AI | python -m pytest -q | Python regressions in the activated environment |
| frontend | npm run build | Production build |

### Focused regression checks

| Concern | Test source |
|---|---|
| Role matrix &amp; 403/401 enforcement | [RBAC matrix](backend/tests/rbac.test.js) · [Admin telemetry](backend/tests/admin.test.js) |
| User lifecycle &amp; token revocation | [User management](backend/tests/userManagement.test.js) |
| Review queue &amp; claim conflicts | [Review queue](backend/tests/reviewQueue.test.js) |
| Local watchlist, CSV &amp; expiry | [Watchlist](backend/tests/watchlist.test.js) |
| Append-only audit &amp; redaction | [Audit trail](backend/tests/auditTrail.test.js) |
| Policy enforcement &amp; session timeout | [Policies](backend/tests/policies.test.js) · [Biometric session](backend/tests/biometricSession.test.js) |
| Passport and visa parsing | [Passport](backend/tests/passportFormat.test.js) · [Visa](backend/tests/visaMrz.test.js) |
| OCR across pages | [Multipage OCR](AI/tests/test_document_ocr_multipage.py) |
| Semantic and optical evidence | [Semantic checks](backend/tests/semanticTampering.test.js) · [Outcomes](backend/tests/tamperingOutcome.test.js) |
| PDF revisions and images | [Structure](AI/tests/test_pdf_structure.py) · [PDF analysis](AI/tests/test_tampering_pdf.py) |
| Portrait changes | [Replacement fixtures](AI/tests/test_tampering_photo_replacement.py) |
| Challenge enforcement | [Backend challenge](backend/tests/livenessChallenge.test.js) · [Python gate](AI/tests/test_liveness_server_gate.py) |
| Risk and screening | [Risk](backend/tests/risk.test.js) · [Screening](backend/tests/screening.test.js) |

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

The [CLI bridge](AI/image_tampering/forensic/cli.py) keeps machine-readable output on standard output and diagnostic messages on standard error. Avoid redirecting both streams into a JSON parser.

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
| [Tampered sample generator](AI/image_tampering/tools/make_tampered.py) | Inspect how controlled edits are generated. |
| [Benchmark runner](AI/image_tampering/tools/run_benchmark.py) | Exercise the benchmark workflow. |
| [Real-data evaluator](AI/image_tampering/tools/eval_real.py) | Review evaluation logic for separately supplied labeled data. |
| [Fusion training](AI/image_tampering/tools/train_fusion.py) | Inspect how feature-based training is separated from runtime selection. |
| [Calibration loader](AI/image_tampering/calibration/loader.py) | Trace which configuration supplies the detector rules. |

## Regression atlas

The expandable groups below map concrete test scenarios to source files. They describe coverage. Run the listed commands to establish results for your checkout.

<details>
<summary><strong>Capture quality</strong></summary>

Check whether the capture is usable before evaluating individual regions.

[Open test source](AI/tests/test_tampering_quality.py)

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

[Open test source](AI/tests/test_tampering_recapture.py)

~~~sh
python -m pytest -q tests/test_tampering_recapture.py
~~~

- Recapture detects periodic screen like pattern
- Recapture keeps random texture low

</details>

<details>
<summary><strong>Compression residuals</strong></summary>

Check error maps on controls and modified patches.

[Open test source](AI/tests/test_tampering_ela.py)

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

[Open test source](AI/tests/test_tampering_double_jpeg.py)

~~~sh
python -m pytest -q tests/test_tampering_double_jpeg.py
~~~

- Double jpeg flags a region with a shifted block grid
- Double jpeg leaves uniform clean image unflagged

</details>

<details>
<summary><strong>Local texture</strong></summary>

Inspect differences in neighboring image regions.

[Open test source](AI/tests/test_tampering_noise.py)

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

[Open test source](AI/tests/test_tampering_copy_move.py)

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

[Open test source](AI/tests/test_tampering_splicing.py)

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

[Open test source](AI/tests/test_tampering_photo_replacement.py)

~~~sh
python -m pytest -q tests/test_tampering_photo_replacement.py
~~~

- Photo replacement flags a mismatched portrait patch
- Photo replacement keeps a uniform clean card low

</details>

<details>
<summary><strong>Scribbles and cover-ups</strong></summary>

Check colored and neutral modifications alongside clean controls.

[Open test source](AI/tests/test_tampering_content_alteration.py)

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

[Open test source](AI/tests/test_tampering_text.py)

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

[Open test source](AI/tests/test_tampering_stamp.py)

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

[Open test source](AI/tests/test_tampering_metadata.py)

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

[Open test source](AI/tests/test_tampering_pdf.py)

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

[Open test source](AI/tests/test_tampering_localization.py)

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

[Open test source](AI/tests/test_tampering_spatial_correlation.py)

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

[Open test source](AI/tests/test_tampering_fusion.py)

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

[Open test source](AI/tests/test_tampering_calibration.py)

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

[Open test source](AI/tests/test_tampering_generalized.py)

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

Use the [recording instructions](AI/tests/liveness/README.md), [manifest](AI/tests/liveness/manifest.csv) and [evaluation script](AI/tests/liveness/eval_liveness.py). Separate genuine subjects, printed photos, phone photos, cartoons on a phone and looped video. Report every accepted spoof. A manifest without trials leaves performance inconclusive.

### Latency and repeatability

Measure the first request after startup separately from warm requests. The target is under 15 seconds for a typical warm image. Document hardware, input resolution, page count, model versions and retry count.

1. Check [FastAPI startup](AI/app.py) for OCR initialization, fusion loading and face model warm-up.
2. Measure upload, model work, OCR retries, image tiles, subprocess fallback, database writes and response time.
3. Repeat each file twice with identical configuration. Compare extracted values, findings and verdicts while accounting for new IDs, timestamps and intentional reuse alerts.
4. For a batch, divide completed files by elapsed wall time. Do not add overlapping per-file durations to estimate throughput.

### Reproducible demo design

A reset command should require an explicit flag and target a disposable organization with Admin, Supervisor, Officer and Auditor accounts. A single launcher should start MySQL, FastAPI, Express and Vite, wait for readiness and run a warm-up request. Preserve a run log with file, first result, second result, verdict and time.

## Troubleshooting

| Symptom | First check |
|---|---|
| Database connection refused | Confirm MySQL is running and the configured host, port and database match the environment. |
| Login succeeds but document requests fail | Verify membership and the active organization header. |
| First scan is slow | Check model download logs, readiness and whether the Python process restarts between requests. |
| Image upload fails | Check MIME type, upload limits, storage credentials and encryption key format. |
| Download fails after a configuration change | Check the key used for that file version before replacing any secrets. |
| Camera opens in manual review | See [Module 4 setup and test results](docs/module4.md). In development, consenting to verification sends sampled preview frames and a six-second recording to the local services. A provisional cosine requires all research checks. Human review remains mandatory without a validated profile. |
| Camera challenge unavailable | Check AI service connectivity. For camera access, check browser permissions and use localhost or a secure origin. |
| Summary differs from a case | Check filters, pagination, document version and whether screening has completed. |

---

![DocShield AI · Capture, checks, review and evidence](docs/assets/evidence-footer.svg)

<p align="center">
  <strong>DocShield AI · P8 · AI-Based Fake Identity &amp; Document Screening</strong><br>
  <a href="#docshield-ai">Back to top ↑</a> · <a href="#demo">Demo</a> · <a href="#architecture">Architecture</a> · <a href="#api-reference">API</a> · <a href="#evaluation-protocol">Evaluation</a>
</p>
