# Engineering reference

**In this guide:** [Architecture](#architecture) · [Request flow](#request-flow) · [API reference](#api-reference) · [Data and privacy](#data-and-privacy) · [Engineering decisions](#engineering-decisions)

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

- [Frontend](../../frontend/src/pages) provides Scanner, Analysis, Vault, Threats, Intelligence, Reports and administration. [API clients](../../frontend/src/lib/api) define browser requests.
- [Backend](../../backend/src/services) manages sessions, memberships, document versions, audit events, validation and screening. [Routes](../../backend/src/routes) define the HTTP interface.
- [AI service](../../AI/app.py) exposes Python analysis. See [document processing](../../AI/document_detection), [forensics](../../AI/image_tampering) and [face processing](../../AI/face).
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

See the [verification pipeline](../../backend/src/services/verification/verificationPipeline.service.js). Detection, validation and tampering are separate stages. Forensics can still run after a validation issue. An eligible scan without face input can wait for camera capture.

## API reference

Use the Express prefix <code>/api/v1</code>. Sign in through the auth routes. Supply a bearer access token and the authorized organization in <code>x-organization-id</code>. For uploads send multipart form data with the file, name and documentType. Keep tokens and file contents out of logs.

### Document operations

The handler names below link the [Express route definitions](../../backend/src/routes/document.routes.js) to the [controllers](../../backend/src/controllers).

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

See [document](../../AI/api/document.py), [face](../../AI/api/face.py) and [tampering](../../AI/api/tampering.py) for request schemas. Keep the analysis service behind the application boundary.

## Data and privacy

### Database map

The [SQL migrations](../../backend/src/database/migrations) describe the application records. Use the migration runner so dependent tables exist before inserts.

| Migration group | Records | Purpose |
|---|---|---|
| 001–008 | Users, roles, permissions, tokens and audit logs | Sessions and accountability |
| 009–011 | Organizations, members and invitations | Membership context |
| 012–015 | Documents, versions, processing status and jobs | Upload lifecycle |
| 016–019 | Extractions, analyses, findings and indicators | Source evidence |
| 020–024 | Tampering, face checks, risk, screening and watchlists | Decision inputs |
| 025–031 | Timestamps, skipped states, encryption metadata, lookup indexes and liveness statuses | Version handling and retrieval |

### Handling sensitive data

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

A re-upload can correct a poorly photographed page. It must still be possible to determine which bytes produced a finding. The [document service](../../backend/src/services/document.service.js) creates a document and its initial version within a database transaction after storage succeeds.

A subsequent version receives its own identifier, filename, size, digest and storage metadata. When reviewing a historical finding, compare the version identifier before combining it with the active preview. A successful check on an earlier version cannot certify a replacement upload.

### File storage and integrity

The [storage service](../../backend/src/services/storage.service.js) works with the [document encryption service](../../backend/src/services/security/documentEncryption.service.js). The configured Cloudinary path stores an encrypted payload. Database version records include the fields needed to interpret it.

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

The [OCR service](../../AI/document_detection/ocr/service.py) can process PDF pages. The [document stage](../../backend/src/services/verification/documentStage.service.js) compares candidate parser output across page texts for passport and visa documents. It considers populated values and MRZ validity when selecting domain fields.

When both the Python extractor and the backend parser return MRZ data, the stage examines line availability and the supplied validation object. During debugging, preserve page-level text long enough to determine where a missing field originated. Do not copy personal text into shared logs.

### Checksums and validation

The [validation service](../../backend/src/services/validation/documentValidation.service.js) handles several date representations, normalization of OCR confusions in numeric MRZ positions and Verhoeff checks for Aadhaar numbers.

- A check digit can detect some transcription errors.
- A date comparison can reveal an inconsistent chronology.
- A local watchlist hit can identify a record requiring follow-up.
- None of these checks alone establishes cryptographic issuer authenticity.

### Service boundaries and startup

The browser communicates with Express. Express keeps the account context and requests analysis. FastAPI initializes shared resources so a long-lived service can reuse them across scans.

Forensic analysis also has a command-line bridge. A fresh process can add Python import and initialization overhead. Record whether the HTTP or subprocess path handled each timing trial before comparing results.
