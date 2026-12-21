# Architecture

Trace requests across the three services and find the code responsible for each stage. [Back to README](../README.md)

**Contents** · [System diagram](#system-architecture) · [Request flow](#request-flow) · [Document upload](#document-upload) · [Engineering decisions](#engineering-decisions) · [Repository map](#repository-map)

- [Frontend](../frontend/src/pages) provides Scanner, Analysis, Vault, Threats, Intelligence, Reports and administration. [API clients](../frontend/src/lib/api) define browser requests.
- [Backend](../backend/src/services) manages sessions, memberships, document versions, audit events, validation and screening. [Routes](../backend/src/routes) define the HTTP interface.
- [AI service](../AI/app.py) exposes Python analysis. See [document processing](../AI/document_detection), [forensics](../AI/image_tampering) and [face processing](../AI/face).
- File versions carry SHA-256 digests. A digest identifies the uploaded bytes. It cannot establish whether someone edited the file before upload.

## System architecture

~~~mermaid
flowchart LR
  U[Officer] --> F[React + TypeScript] --> N[Express API]
  N --> M[(MySQL)] & S[Encrypted document storage]
  N --> A[FastAPI] --> O[OCR and field extraction]
  A --> T[Image and PDF forensics] & B[Face checks]
  N --> R[Validation and screening] --> M
~~~

## Request flow

Follow the [verification pipeline](../backend/src/services/verification/verificationPipeline.service.js). Detection, validation and tampering are separate stages. Forensics can still run after a validation issue. An eligible scan without face input can wait for camera capture.

The [Scanner](../frontend/src/pages/Scanner/index.tsx) initially requests the document stages with `skipFaceVerification` set. A successful document pass returns `awaiting_capture` without a final screening. After a guided attempt or a manual review request, the Scanner submits the saved face verification ID for screening.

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
    alt Document checks pass
        API-->>UI: Stage results, awaiting capture
        alt Guided camera capture
            UI->>API: Request challenge and submit samples
            API->>AI: Check liveness and compare if eligible
            AI-->>API: Biometric result
        else Manual review
            UI->>API: Request review without comparison
        end
        API-->>UI: Saved attempt ID
        UI->>API: Run screening with attempt ID
    else Earlier check failed
        API->>API: Skip face check
    end
    API->>DB: Record screening evidence
    API-->>UI: Screening verdict and reasons
~~~

### Document upload

~~~mermaid
sequenceDiagram
    participant UI as Scanner
    participant API as Express
    participant Store as Storage service
    participant Cloud as Cloudinary
    participant DB as MySQL
    UI->>API: Upload file and type
    API->>Store: Validate file
    Store->>Store: SHA-256 of original bytes
    Store->>Store: Encrypt with AES-256-GCM
    opt Cloudinary configured
        Store->>Cloud: Upload ciphertext
        Cloud-->>Store: Storage reference or error
    end
    Store->>Store: Cache file and metadata
    Store-->>API: Reference, digest, metadata
    API->>DB: Begin transaction
    API->>DB: Create document
    API->>DB: Insert version 1
    API->>DB: Commit
    API-->>UI: Document identifier
~~~

The [storage service](../backend/src/services/storage.service.js) caches plaintext and ciphertext in process memory. If Cloudinary is unconfigured or the remote upload fails, the API can still create a version record. That record alone cannot confirm durable storage. A restart loses the in-memory copy.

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
└── docs/                         Guides, product screenshots, logo and forensic visuals
~~~

### Why the API keeps document versions

A re-upload can correct a poorly photographed page. It must still be possible to determine which bytes produced a finding. The [document service](../backend/src/services/document.service.js) creates a document and its initial version within a database transaction after the storage service returns.

A subsequent version receives its own identifier, filename, size, digest and storage metadata. When reviewing a historical finding, compare the version identifier before combining it with the active preview. A successful check on an earlier version cannot certify a replacement upload.

### File storage and integrity

The [storage service](../backend/src/services/storage.service.js) works with the [document encryption service](../backend/src/services/security/documentEncryption.service.js). The configured Cloudinary path stores an encrypted payload. Database version records include the fields needed to interpret it.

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

Use two Officers without `documents:read_all`. The [document controller](../backend/src/controllers/document.controller.js) permits organization-wide reads for Supervisors, Auditors and Admins.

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

The [OCR service](../AI/document_detection/ocr/service.py) can process PDF pages. The [document stage](../backend/src/services/verification/documentStage.service.js) compares candidate parser output across page texts for passport and visa documents. It considers populated values and MRZ validity when selecting domain fields.

When both the Python extractor and the backend parser return MRZ data, the stage examines line availability and the supplied validation object. During debugging, preserve page-level text long enough to determine where a missing field originated. Do not copy personal text into shared logs.

### Checksums and validation

The [validation service](../backend/src/services/validation/documentValidation.service.js) handles several date representations, normalization of OCR confusions in numeric MRZ positions and Verhoeff checks for Aadhaar numbers.

- A check digit can detect some transcription errors.
- A date comparison can reveal an inconsistent chronology.
- A local watchlist hit can identify a record requiring follow-up.
- None of these checks alone establishes cryptographic issuer authenticity.

### Service boundaries and startup

The browser communicates with Express. Express keeps the account context and requests analysis. FastAPI initializes shared resources so a long-lived service can reuse them across scans.

Forensic analysis also has a command-line bridge. A fresh process can add Python import and initialization overhead. Record whether the HTTP or subprocess path handled each timing trial before comparing results.
