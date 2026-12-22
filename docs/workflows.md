# Officer and administrator workflows

[All guides](../README.md#technical-guides) · [Gallery](demo.md) · [Evidence dossier](dossier.md)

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

Effective policy defaults live in [policyDefaults](../backend/src/config/policyDefaults.js) and are overridden by validated database values in <code>policies</code> (with a short cache invalidated immediately upon save):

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
