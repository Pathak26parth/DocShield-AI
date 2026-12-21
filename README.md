![DocShield AI. A document moves through capture, field checks, image analysis and officer review.](docs/assets/screening.svg)

# DocShield AI
**P8 · AI-Based Fake Identity & Document Screening**

<p align="center"><strong>React · TypeScript · Express · MySQL · FastAPI · PaddleOCR · RapidOCR · OpenCV</strong></p>

## Introduction

An officer spots two birth dates on a passport. The printed date looks plausible, but the machine-readable zone (MRZ) gives a different one. Was a digit edited or misread? DocShield brings the extracted text, consistency checks and image evidence together for review.

## The Problem

A convincing document can hide a replaced portrait, a changed expiry date or a number copied from a genuine ID. A genuine passport can also look edited when photographed through a reflective sleeve and compressed by a messaging app.

## Our Solution

DocShield separates three questions so officers can decide what to inspect next. An unreadable date calls for a clearer capture. Two legible dates that conflict call for a closer look at the original.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

## Website Screenshots

These screenshots show the build captured on 2026-12-19 with fictional data. Follow the [officer walkthrough](docs/DEMO.md#demo) to try it locally.

<table>
  <tr><td width="50%" align="center"><img src="docs/screenshots/01_landing_hero.png" alt="Home" width="100%"><br><strong>Home</strong> · Enter DocShield</td>
      <td width="50%" align="center"><img src="docs/screenshots/02_security_engines.png" alt="Screening capabilities" width="100%"><br><strong>Capabilities</strong> · Explore the checks</td></tr>
  <tr><td align="center"><img src="docs/screenshots/03_3d_enclave_sandbox.png" alt="Interactive preview" width="100%"><br><strong>Preview</strong> · See how capture works</td>
      <td align="center"><img src="docs/screenshots/04_screening_dashboard.png" alt="Screening interface" width="100%"><br><strong>Scanner</strong> · Upload a document</td></tr>
  <tr><td align="center"><img src="docs/screenshots/05_compliance_reports.png" alt="Reports" width="100%"><br><strong>Reports</strong> · Export a summary</td>
      <td align="center"><img src="docs/screenshots/06_intelligence_stack.png" alt="Intelligence" width="100%"><br><strong>Intelligence</strong> · Explore the analysis tools</td></tr>
  <tr><td align="center"><img src="docs/screenshots/07_threat_matrix.png" alt="Threats" width="100%"><br><strong>Threats</strong> · Find flagged scans</td>
      <td align="center"><img src="docs/screenshots/08_document_vault.png" alt="Vault" width="100%"><br><strong>Vault</strong> · Inspect a document version</td></tr>
  <tr><td align="center"><img src="docs/screenshots/09_admin_overview.png" alt="Admin overview" width="100%"><br><strong>Admin</strong> · Check organization activity</td>
      <td align="center"><img src="docs/screenshots/10_review_queue.png" alt="Review queue" width="100%"><br><strong>Review queue</strong> · Assign and resolve cases</td></tr>
</table>

## System Architecture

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

## How It Works

### Officer workflow

~~~mermaid
flowchart LR
    U[Upload] --> E[Extract fields] --> V[Validate] --> F[Forensics]
    F -->|Eligible| C[Face check] --> S[Verdict]
    F -->|Earlier check failed| S
    S -->|Flag or request| R[Review]
~~~

### Request flow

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

## Quick Start

> **Use synthetic data and a disposable MySQL database.** Development startup runs migrations and seeds demo accounts.

Install Node.js with npm and Python with `venv`. Create an empty MySQL database.
See the [full setup guide](docs/SETUP.md#local-setup) for key generation, camera models, PowerShell commands and demo sign-in.

If `backend/.env` is missing, copy `backend/.env.example` to it. Configure these values before starting Express.

| Setting | Environment variables |
|---|---|
| MySQL | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` |
| Independent secrets | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DOC_ENCRYPTION_KEY` |
| Cloudinary storage | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Service URLs | `AI_SERVICE_URL=http://127.0.0.1:8000`, `FRONTEND_URL=http://localhost:5173` |

Run each block from the repository root in a separate terminal on macOS or Linux.

**1. FastAPI**

~~~sh
cd AI
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

**2. Express and MySQL**

~~~sh
cd backend
npm ci
npm run migrate
npm run dev
~~~

**3. React and Vite**

~~~sh
cd frontend
npm ci
npm run dev
~~~

Open [DocShield](http://localhost:5173) and sign in with a [demo account](docs/SETUP.md#seed-accounts).

## Documentation

Before interpreting a verdict, check the limits of [synthetic calibration and uncalibrated scores](docs/FORENSICS.md#why-the-model-probability-is-disabled), [PDF signature trust](docs/FORENSICS.md#reading-the-evidence) and the [local watchlist](docs/IDENTITY_AND_WORKFLOWS.md#local-watchlist).

| Guide | What you will find | Who it is for |
|---|---|---|
| [Demo](docs/DEMO.md) | Officer walkthrough, presentation outline and gallery notes | Presenters and judges |
| [Identity and workflows](docs/IDENTITY_AND_WORKFLOWS.md) | Document families, face checks, permissions, review cases and evidence PDFs | Officers and supervisors |
| [Forensics](docs/FORENSICS.md) | Detector maps, outcome rules and calibration limits | Investigators and ML engineers |
| [Investigation examples](docs/INVESTIGATION_EXAMPLES.md) | Six suspected edits or capture problems and their controls | Reviewers and testers |
| [Architecture](docs/ARCHITECTURE.md) | Service boundaries, uploads, versioning and repository map | Contributors |
| [API](docs/API.md) | Express and FastAPI routes, handlers and permissions | Integrators |
| [Data and privacy](docs/DATA_AND_PRIVACY.md) | Database relationships and sensitive data handling | Database and security teams |
| [Setup](docs/SETUP.md) | Local services, seed accounts and troubleshooting | First-time users |
| [Testing](docs/TESTING.md) | Verification commands, forensic laboratory, regression atlas and evaluation protocol | Testers and evaluators |

---

![DocShield AI · Capture, checks, review and evidence](docs/assets/evidence-footer.svg)

<p align="center">
  <strong>DocShield AI · P8 · AI-Based Fake Identity &amp; Document Screening</strong><br>
  <a href="#docshield-ai">Back to top ↑</a> · <a href="docs/DEMO.md#demo">Demo</a> · <a href="#system-architecture">Architecture</a> · <a href="docs/API.md#api-reference">API</a> · <a href="docs/TESTING.md#evaluation-protocol">Evaluation</a>
</p>
