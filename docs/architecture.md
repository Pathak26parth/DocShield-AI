# System architecture and request flow

[All guides](../README.md#technical-guides) · [API](api.md) · [Privacy and storage](privacy.md) · [Repository map](engineering.md)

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

- [Frontend](../frontend/src/pages) provides Scanner, Analysis, Vault, Threats, Intelligence, Reports and administration. [API clients](../frontend/src/lib/api) define browser requests.
- [Backend](../backend/src/services) manages sessions, memberships, document versions, audit events, validation and screening. [Routes](../backend/src/routes) define the HTTP interface.
- [AI service](../AI/app.py) exposes Python analysis. See [document processing](../AI/document_detection), [forensics](../AI/image_tampering) and [face processing](../AI/face).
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

See the [verification pipeline](../backend/src/services/verification/verificationPipeline.service.js). Detection, validation and tampering are separate stages. Forensics can still run after a validation issue. An eligible scan without face input can wait for camera capture.

## Service boundaries and startup

The browser communicates with Express. Express keeps the account context and requests analysis. FastAPI initializes shared resources so a long-lived service can reuse them across scans.

Forensic analysis also has a command-line bridge. A fresh process can add Python import and initialization overhead. Record whether the HTTP or subprocess path handled each timing trial before comparing results.
