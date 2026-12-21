![DocShield AI. A document moves through capture, field checks, image analysis and officer review.](docs/assets/screening.svg)

# DocShield AI
**P8 · AI-Based Fake Identity & Document Screening**

<p align="center"><img src="docs/assets/divider.svg" width="100%" alt=""><br>
  <strong>React · TypeScript &nbsp; ◆ &nbsp; Express · MySQL &nbsp; ◆ &nbsp; FastAPI · PaddleOCR · RapidOCR · OpenCV</strong><br>
  <img src="docs/assets/divider.svg" width="100%" alt=""></p>

## Introduction

DocShield AI helps officers spot conflicting details and possible edits in identity documents. A guided camera check can also compare the person presenting the document with its portrait.

The scanner supports [five document families](docs/IDENTITY_AND_WORKFLOWS.md#document-families) covering passports, visas, national IDs, driving licences and permits. Each has its own checks, so a visa’s serial number stays separate from the number of the passport it refers to.

## The Problem

Suppose a passport shows **14 May** as the birth date, but the scanner reads **19 May** from the two lines of letters and numbers at the bottom. Those lines form the machine-readable zone (MRZ). Did someone change a digit, or did glare cause a reading error?

## Our Solution

DocShield separates three questions. In the passport example, the officer compares the [printed and machine-readable values](docs/IDENTITY_AND_WORKFLOWS.md#printed-text-and-machine-readable-data) against the original image. If glare hides the digit, request a clearer scan. If both dates are legible and disagree, record the conflict for review.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

The [six investigation examples](docs/INVESTIGATION_EXAMPLES.md) show how to test a suspicion. For instance, a replaced portrait can leave a visible border, but so can genuine lamination. Comparing that border with a clean sample of the same document type helps an officer decide what to inspect next.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Website Screenshots

Follow the [officer walkthrough](docs/DEMO.md#demo) from **Scanner**, where a case starts, to **Threats**, where flagged scans appear. Open **Vault** to inspect one document and its versions. **Reports** summarizes the loaded records, while the **Review Queue** lets a supervisor record a decision on a specific case.

These screenshots were captured on 2026-12-19 with fictional data.

<table>
  <tr><td width="50%" align="center"><img src="docs/screenshots/01_landing_hero.png" alt="Home" width="100%"><br><strong>Home</strong> · Enter DocShield</td><td width="50%" align="center"><img src="docs/screenshots/02_security_engines.png" alt="Screening capabilities" width="100%"><br><strong>Capabilities</strong> · Explore the checks</td></tr>
  <tr><td align="center"><img src="docs/screenshots/03_3d_enclave_sandbox.png" alt="Interactive preview" width="100%"><br><strong>Preview</strong> · See how capture works</td><td align="center"><img src="docs/screenshots/04_screening_dashboard.png" alt="Screening interface" width="100%"><br><strong>Scanner</strong> · Upload a document</td></tr>
  <tr><td align="center"><img src="docs/screenshots/05_compliance_reports.png" alt="Reports" width="100%"><br><strong>Reports</strong> · Export a summary</td><td align="center"><img src="docs/screenshots/06_intelligence_stack.png" alt="Intelligence" width="100%"><br><strong>Intelligence</strong> · Explore the analysis tools</td></tr>
  <tr><td align="center"><img src="docs/screenshots/07_threat_matrix.png" alt="Threats" width="100%"><br><strong>Threats</strong> · Find flagged scans</td><td align="center"><img src="docs/screenshots/08_document_vault.png" alt="Vault" width="100%"><br><strong>Vault</strong> · Inspect a document version</td></tr>
  <tr><td align="center"><img src="docs/screenshots/09_admin_overview.png" alt="Admin overview" width="100%"><br><strong>Admin</strong> · Check organization activity</td><td align="center"><img src="docs/screenshots/10_review_queue.png" alt="Review queue" width="100%"><br><strong>Review queue</strong> · Assign and resolve cases</td></tr>
</table>

<img src="docs/assets/divider.svg" width="100%" alt="">

## System Architecture

Three services share the work. The React and TypeScript interface displays the scan and its findings. The Express server checks who can access the document and coordinates the screening. The Python service uses FastAPI to receive requests, PaddleOCR or RapidOCR to read text, and OpenCV to examine images.

MySQL connects each document version to its results. The [architecture guide](docs/ARCHITECTURE.md#repository-map) maps these responsibilities to the folders in the repository.

~~~mermaid
flowchart LR
  U[Officer] --> F[React + TypeScript] --> N[Express API]
  N --> M[(MySQL)] & S[Encrypted document storage]
  N --> A[FastAPI] --> O[OCR and field extraction]
  A --> T[Image and PDF forensics] & B[Face checks]
  N --> R[Validation and screening] --> M
~~~

### Data and privacy

On upload, the server calculates a fingerprint of the original file, encrypts the file and records the [document version](docs/ARCHITECTURE.md#document-upload). A clearer replacement gets its own version so a reviewer can tell which image produced a finding. The fingerprint cannot tell whether someone edited the file before upload.

Officers see their own scans. Supervisors, auditors and admins can read scans across their organization, with different [permissions](docs/IDENTITY_AND_WORKFLOWS.md#permission-matrix) for decisions and exports. A downloaded report can still contain personal details, so check the [sensitive data guidance](docs/DATA_AND_PRIVACY.md#handling-sensitive-data) before sharing it.

<img src="docs/assets/divider.svg" width="100%" alt="">

## How It Works

### Officer workflow

1. **Read the document.** Select a document type and upload an image or PDF. Optical character recognition (OCR) turns printed characters into text. Check the extracted name, number and dates against the original.
2. **Check the details.** DocShield compares dates, uses check digits to catch reading errors and looks for matches on the [local watchlist](docs/IDENTITY_AND_WORKFLOWS.md#local-watchlist). A name match needs confirmation. The system has no live connection to external registries.
3. **Inspect possible edits.** Compare the [forensic maps](docs/FORENSICS.md#how-to-inspect-the-maps) with the original. A messaging app can change the texture of an entire page when it compresses a photo. Several unusual patterns around just one digit deserve a closer look.
4. **Check the presenter.** With consent, the person follows camera prompts such as blinking and turning their head. This [liveness check](docs/IDENTITY_AND_WORKFLOWS.md#presenter-verification) helps assess whether a live person is present. An incomplete challenge can send the case to review without a face comparison.

~~~mermaid
flowchart LR
    U[Upload] --> E[Extract fields] --> V[Validate] --> F[Forensics]
    F -->|Eligible| C[Face check] --> S[Verdict]
    F -->|Earlier check failed| S
    S -->|Flag or request| R[Review]
~~~

The screening verdict can be **PASSED**, **REVIEW_REQUIRED** or **REJECTED**. In the [review queue](docs/IDENTITY_AND_WORKFLOWS.md#review-queue-flow), a supervisor can approve, reject or request a retake and must explain why. The system keeps that decision beside its own verdict. The Vault’s [evidence PDF](docs/IDENTITY_AND_WORKFLOWS.md#evidence-dossier) summarizes the checks for the current version.

### Request flow

Scanner sends the file to Express through the [document API](docs/API.md#document-operations), a set of requests for uploading and checking documents. The server returns a document ID so later requests refer to the same record. Image analysis can still run when a field check fails. If the document checks pass, screening waits for a camera attempt or a request for manual review.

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

DocShield examines the whole page and, when resolution allows, smaller areas at their original size. This helps a reviewer locate a single changed digit even if the entire page was compressed. For a PDF, the service also [examines the file structure](docs/FORENSICS.md#6-keep-pdf-structure-separate-from-rendered-appearance) for signs of revisions. It does not verify digital signature trust.

~~~mermaid
flowchart TB
    F[Uploaded bytes] --> P{Input family}
    P -->|Image| I[Decode original pixels]
    P -->|PDF| D[Inspect structure and render pages] --> I
    D --> H[File and page observations]
    I --> W[Working image] & N[Eligible native resolution tiles]
    W --> Q[Quality and recapture checks]
    W --> R[Color spaces and residuals] --> A[Detector findings]
    N --> A
    A --> B[Map local boxes into page coordinates] --> C[Associate overlapping evidence]
    H & C & Q --> E[Combine eligible evidence] --> S[Outcome and explanation]
    C --> V[Regions for visual inspection]
~~~

The [four forensic outcomes](docs/FORENSICS.md#four-forensic-outcomes) describe the file alone. **INCONCLUSIVE** means the evidence is unreliable. **SUSPICIOUS** flags a possible edit, while **TAMPERED** requires stronger evidence. **GENUINE** means the check found no reason to flag the file. It cannot establish who issued or presented the document.

### Evaluation

The forensic scores are **uncalibrated**. The available [calibration data](docs/FORENSICS.md#why-the-model-probability-is-disabled) comes from synthetic documents. Scores can help prioritize cases for inspection, but they cannot tell an officer the probability of fraud.

To [evaluate a detector](docs/TESTING.md#evaluation-protocol), compare a clean fictional passport with a copy that has one changed digit. Save both at the same image quality. Check whether the detector points to that digit, then count missed edits, false alarms and inconclusive results separately.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Quick Start

> **Use synthetic data and a disposable MySQL database.** Development startup runs migrations and seeds demo accounts.

Install Node.js with npm and Python with `venv`, then create an empty database in MySQL. Open **three terminals** in the folder containing `AI`, `backend` and `frontend`. Leave each service running while you start the next one.

### Terminal 1 · Start FastAPI

Choose your platform. These commands create `backend/.env` only if it is missing, install the Python dependencies and start the analysis service.

<details><summary><strong>Windows · PowerShell</strong></summary>

~~~powershell
if (-not (Test-Path .\backend\.env)) { Copy-Item .\backend\.env.example .\backend\.env }
Set-Location .\AI
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

</details>

<details><summary><strong>Linux · Bash</strong></summary>

~~~bash
test -e backend/.env || cp backend/.env.example backend/.env
cd AI && python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

</details>

<details><summary><strong>macOS · Terminal (zsh)</strong></summary>

~~~zsh
test -e backend/.env || cp backend/.env.example backend/.env
cd AI && python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

</details>

Wait for the [readiness check](http://127.0.0.1:8000/ready) to return `{"ready":true}`. For live camera checks, follow the [biometric model setup](docs/SETUP.md#1-python-service).

### Terminal 2 · Configure MySQL and start Express

On all three platforms, edit `backend/.env` before starting Express. Follow the [key generation instructions](docs/SETUP.md#2-api-and-database) and keep the secrets out of Git.

| Setting | Environment variables |
|---|---|
| MySQL | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` |
| Independent secrets | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DOC_ENCRYPTION_KEY` |
| Cloudinary storage | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Service URLs | `AI_SERVICE_URL=http://127.0.0.1:8000`, `FRONTEND_URL=http://localhost:5173` |

The remaining commands work in PowerShell, Bash and zsh. If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

~~~sh
npm --prefix backend ci
npm --prefix backend run migrate
npm --prefix backend run dev
~~~

### Terminal 3 · Start the web app

Vite serves the browser interface. Once it starts, you can use one of the [demo accounts](docs/SETUP.md#seed-accounts) created by Express.

~~~sh
npm --prefix frontend ci
npm --prefix frontend run dev
~~~

Open [DocShield](http://localhost:5173), sign in and select the demo organization. Start in **Scanner** with a clear fictional document, then open **Vault** to compare the extracted values with the original.

<img src="docs/assets/divider.svg" width="100%" alt="">

![DocShield AI · Capture, checks, review and evidence](docs/assets/evidence-footer.svg)

<p align="center">
  <strong>DocShield AI · P8 · AI-Based Fake Identity &amp; Document Screening</strong><br>
  <a href="#docshield-ai">Back to top ↑</a> · <a href="#website-screenshots">Demo</a> · <a href="#system-architecture">Architecture</a> · <a href="#request-flow">API</a> · <a href="#evaluation">Evaluation</a>
</p>
