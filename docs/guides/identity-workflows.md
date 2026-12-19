# Identity and officer workflows

**In this guide:** [Identity checks](#identity-checks) · [Officer workflows](#officer-workflows) · [Evidence dossier](#evidence-dossier)

## Identity checks

### Printed text and machine-readable data

The [passport parser](../../backend/src/services/parsers/passportParser.js) and [visa parser](../../backend/src/services/parsers/visaParser.js) interpret structured lines alongside extracted fields. For a TD3 passport, inspect both 44-character lines, the document number, birth date, expiry and check digits. Preserve the raw value when normalizing filler characters or likely OCR substitutions.

**Worked example.** The printed date reads 14 May 1998. The encoded date appears to read 19 May 1998. Inspect the two digits and the check digit. If glare covers the printed day, ask for a retake. If both values remain legible and disagree, record the contradiction and escalate.

**Design for stronger MRZ evidence.** Compare each field with the visual inspection zone. Measure character spacing against the fixed-pitch line and flag localized deviations. Evaluate on clean scans as well as edits before introducing a new verdict rule.

### Presenter verification

The [face service](../../AI/face) separates detection, embeddings, comparison and liveness. The browser can request a challenge before submitting face evidence. A high similarity score cannot compensate for an incomplete challenge.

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

The [watchlist routes](../../backend/src/routes/watchlist.routes.js) support listing, creating and deactivating entries. The extended design combines document-number matching with name and birth date, validates CSV imports, excludes expired entries and identifies the source as the local watchlist. A mock registry must remain clearly labeled.

## Officer workflows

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

A **per-document evidence and audit dossier** reconstructs one screening decision. The [Reports generator](../../frontend/src/lib/pdfReportGenerator.ts) prepares a broader summary. Their audiences and data requirements differ.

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
