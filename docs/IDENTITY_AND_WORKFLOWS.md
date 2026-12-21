# Identity and workflows

Follow an officer from document and presenter checks through review and evidence export. [Back to README](../README.md)

**Contents** · [Document families](#document-families) · [Identity checks](#identity-checks) · [Officer workflows](#officer-workflows) · [Permissions](#permission-matrix) · [Review queue](#review-queue-flow) · [Evidence dossier](#evidence-dossier)

## Document families

The [FastAPI application](../AI/app.py) registers a field extractor and validator for each of five families. The exact values available depend on the document layout and capture quality.

| Family | Fields to inspect | Common ambiguity |
|---|---|---|
| Passport | Number, holder, nationality, birth date, expiry, MRZ | OCR can turn a letter O into a zero. |
| Visa | Holder, linked passport number, validity, entries, duration | The visa number and passport number have different meanings. |
| National ID | Identifier, name, birth date | An identifier can pass a check digit and still belong to someone else. |
| Driving licence | Licence number, holder, issue and expiry dates | Regional layouts place dates beside different labels. |
| Permit | Permit identifier, holder and validity period | A stamp may cover a required date. |

## Identity checks

### Printed text and machine-readable data

The [passport parser](../backend/src/services/parsers/passportParser.js) and [visa parser](../backend/src/services/parsers/visaParser.js) interpret structured lines alongside extracted fields. For a TD3 passport, inspect both 44-character lines, the document number, birth date, expiry and check digits. Preserve the raw value when normalizing filler characters or likely OCR substitutions.

**Worked example.** The printed date reads 14 May 1998. The encoded date appears to read 19 May 1998. Inspect the two digits and the check digit. If glare covers the printed day, ask for a retake. If both values remain legible and disagree, record the contradiction and escalate.

[Document validation](../backend/src/services/validation/documentValidation.service.js) already compares available visual and MRZ values for the document number, name, nationality, birth date, expiry and gender.

**Design for stronger MRZ evidence.** Extend the comparison to every field in the visual inspection zone. Measure character spacing against the fixed-pitch line and flag localized deviations. Evaluate on clean scans as well as edits before introducing a new verdict rule.

### Presenter verification

The [face service](../AI/face) separates detection, embeddings, comparison and liveness. For a guided check, the browser requests a challenge before submitting face evidence. A high similarity score cannot compensate for an incomplete challenge.

~~~mermaid
flowchart TD
  A[Capture portrait and challenge response] --> B{Usable capture?}
  B -->|No| C[Design · Request a retake]
  B -->|Yes| D{Liveness established?}
  D -->|Uncertain| E[Hold for review]
  D -->|Yes| F[Compare presenter with document portrait]
  F --> G[Record comparison evidence]
~~~

The diagram shows the required decision policy. A successful face comparison does not authenticate the document itself. An incomplete challenge can lead to manual review without a comparison.

### Local watchlist

The [watchlist routes](../backend/src/routes/watchlist.routes.js) support listing, creating, updating, importing and deactivating entries. [Validation](../backend/src/services/validation/documentValidation.service.js) checks active, unexpired local entries by document number and by name with date of birth. If the birth date is unusable and the number yields no match, it can search by name alone. Confirm identifiers before acting on a match.

The [mock registry](../backend/src/services/watchlistRegistry.adapter.js) must remain clearly labeled. Live external searches are on the **Roadmap**.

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

## Officer workflows

### Admin panel

The single-organization console at `/admin` shows tabs by role. These include **Overview**, **Users and Roles**, **Review Queue**, **Watchlist**, **Audit Trail**, **Policies** and **System Status**. The server enforces permissions.

#### Permission matrix

~~~mermaid
flowchart LR
    O[Officer] --> S[Screen and request review]
    O --> D[Read own scans]
    V[Supervisor] --> S
    V --> Q[Claim, assign and resolve cases]
    V --> W[Manage the local watchlist]
    V --> R[Read all scans, queue and watchlist]
    A[Auditor] --> R
    A --> L[Read and export audit logs]
    M[Admin] --> P[All supervisor actions]
    M --> L
    M --> U[Manage users and policies]
    M --> T[View system status]
~~~

The diagram shows [API permissions](API.md#admin-panel-routes) within the organization. The [seeded roles](../backend/src/database/seed.js) grant Supervisors and Admins access to Overview. Auditors can read the queue. Only the uploader can request review through the document route.

| Role (slug) | Screens &amp; owns scans | Request manual review | Claim &amp; resolve queue | Read all org scans | Manage watchlist | Read &amp; export audit log | Users, policies &amp; system status |
|---|---|---|---|---|---|---|---|
| **Officer** (<code>screening_officer</code>) | Yes | Yes | No (403) | No (own only) | No (403) | No (403) | No (403) |
| **Supervisor** (<code>supervisor</code>) | Yes | Yes | Yes | Yes | Yes (add, edit, CSV import, deactivate) | No (403) | No (403) |
| **Auditor** (<code>auditor</code>) | Read-only scans | No (403) | No (403) | Yes | Read-only list | Yes (read &amp; CSV export) | No (403) |
| **Admin** (<code>super_admin</code>) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

#### Review queue flow

~~~mermaid
stateDiagram-v2
    [*] --> OPEN : Enqueue
    OPEN --> CLAIMED : Claim or assign
    CLAIMED --> APPROVED : Approve with note
    CLAIMED --> REJECTED : Reject with note
    CLAIMED --> RETAKE_REQUESTED : Request retake with note
~~~

1. The [screening service](../backend/src/services/screening/screening.service.js) enqueues a case in `review_cases` for a `REVIEW_REQUIRED` verdict, a `SUSPICIOUS` or `INCONCLUSIVE` forensic outcome, or a biometric review or inconclusive result (queued as `NEEDS_REVIEW`). Officers can also use `POST /api/v1/documents/:id/request-review`.
2. Supervisors and Admins can filter by status, document type, date range or assignee and inspect status counts and the oldest waiting case. They can claim a case atomically (`409 REVIEW_CLAIM_CONFLICT` if another reviewer holds it) or assign it through the API. The [queue screen](../frontend/src/pages/Admin/ReviewQueue.tsx) only loads the assignment list for users with `users:read`, which the seeded Admin has.
3. Resolving as `APPROVE`, `REJECT` or `REQUEST_RETAKE` requires a note. The officer decision and full event history (`review_case_events`) sit alongside the system verdict. Resolution preserves `system_verdict`. A new screening for the same version can update it.

The diagram shows the usual assignment path. The [queue repository](../backend/src/repositories/reviewQueue.repository.js) also allows reassignment and direct resolution without a claim. Resolving a case again records another event.

#### Local watchlist management

Watchlist entries support create, edit, deactivate, date-range expiry (<code>expires_at</code>), bulk CSV import with a per-row validation error report, and matching by both document number and normalized full name + date of birth. All entries identify their source as <code>local watchlist</code>. A mock external registry adapter is present as a clearly labeled **Roadmap** stub.

#### Append-only audit trail

DocShield maintains an **append-only audit log** at the application level. Tamper-evident HMAC/Merkle hash chaining remains on the **Roadmap**. Events cover login, logout, failed login, document view/download, export, screening, manual review decisions, user/role/disable/session-revocation changes, watchlist mutations/imports, and policy updates (old vs new values). Logs filter by actor, action, date range, and search text, and CSV exports are themselves audited.

#### Security and biometric policies

Effective policy defaults live in [policyDefaults](../backend/src/config/policyDefaults.js) and are overridden by validated database values in <code>policies</code>. Saving a policy immediately invalidates the short-lived cache.

| Policy key | Default | Validated range | Enforced by |
|---|---|---|---|
| <code>face_match_threshold</code> | <code>0.45</code> | <code>0.30</code> – <code>0.75</code> | Face match pass/review decision |
| <code>liveness_strictness</code> | <code>STRICT</code> | <code>STANDARD</code> \| <code>STRICT</code> | Clear-frame count, blur ratio &amp; PAD cutoff |
| <code>tampering_sensitivity</code> | <code>40</code> | <code>20</code> – <code>60</code> | Tampering suspicion escalation threshold |
| <code>session_inactivity_timeout</code> | <code>30</code> min | <code>5</code> – <code>120</code> min | Request-level token inactivity timeout |

#### System status

System status probes live MySQL latency (<code>SELECT 1</code>), FastAPI <code>/ready</code>, loaded biometric models, on-disk calibration file versions, OS metrics, and recent <code>p50</code> / <code>p95</code> stage latencies computed from the database. Offline probes report <code>unavailable</code>.

### Design for hardware isolation and external registries (Roadmap)

Hardware Trusted Execution Environments (Intel SGX / AMD SEV-SNP / AWS Nitro), FIPS 140-3 HSM key management, SOC 2 certification, cryptographic HMAC/Merkle audit chaining, multi-tenant organization switching in the admin UI, and live external watchlist integrations are **Roadmap** architecture targets and are not active in this codebase.

### Single-document review

Open the Vault record, check its version and compare the extraction with the document. Inspect tampering regions before interpreting risk. Read the screening reasons and check whether biometric capture is still pending. A completed upload alone says nothing about the identity.

In the [current screening rules](../backend/src/services/tampering/tamperingOutcome.js), a face mismatch alone calls for review. Independent rejection criteria still take precedence.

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

The Vault’s [per-document evidence and audit dossier](../frontend/src/lib/evidenceDossier.ts) reconstructs one screening decision for the current version. The [Reports generator](../frontend/src/lib/pdfReportGenerator.ts) prepares a broader summary. Their audiences and data requirements differ.

| Single case | Summary report |
|---|---|
| Which version did the officer examine? | Which records are included? |
| What did OCR read and which checks disagreed? | How are the loaded records distributed by outcome? |
| Which region needs inspection? | How many records still need attention? |
| What did the officer decide and why? | What time period and filters were used? |

### Design for the exported PDF

The current PDF includes the recorded checks and marks missing data. The full design below also calls for linked identities and a complete resolution history.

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

**Design for bilingual summaries.** Map each sentence to a recorded finding through a phrase table. If a field has no evidence, omit the corresponding conclusion. Test PDF rendering with real Hindi text before using a multilingual export.

### Design for two evidence graphs

- **Case graph** — Select a field to trace its OCR region, confidence, validation rule, forensic overlap and contribution to the verdict. Show the same information in accessible cards.
- **Identity graph** — Connect authorized face clusters, numbers, names and hashes. Highlight one face linked to multiple identities or the same name with different birth dates. Selecting a node should list the permitted scans.
