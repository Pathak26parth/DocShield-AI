![DocShield AI. A document moves through capture, field checks, image analysis and officer review.](docs/assets/screening.svg)

# DocShield AI
**P8 · AI-Based Fake Identity & Document Screening**

<p align="center"><img src="docs/assets/divider.svg" width="100%" alt=""><br>
  <strong>React · TypeScript &nbsp; ◆ &nbsp; Express · MySQL &nbsp; ◆ &nbsp; FastAPI · PaddleOCR · RapidOCR · OpenCV</strong><br>
  <img src="docs/assets/divider.svg" width="100%" alt=""></p>

## Introduction

DocShield AI helps officers spot conflicting details and possible edits in identity documents. A guided camera check can also compare the person presenting the document with its portrait.

The scanner supports passports, visas, national IDs, driving licences and permits. For each scan, officers can inspect the original file, see which checks raised concerns and decide whether to request a clearer copy or a second opinion.

## The Problem

Suppose a passport shows **14 May** as the birth date, but the scanner reads **19 May** from the two lines of letters and numbers at the bottom. Those lines form the machine-readable zone (MRZ). Did someone change a digit, or did glare cause a reading error?

## Our Solution

DocShield shows the extracted dates alongside the evidence behind each finding. An officer can check for a reading error, inspect the disputed digit and verify the presenter. Each step answers a different question.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

<img src="docs/assets/divider.svg" width="100%" alt="">

## Demo

Start with a fictional passport and follow the [officer walkthrough](docs/DEMO.md) through a single screening. In **Scanner**, choose Passport and upload a clear image. Open **Analysis** and compare the name, number and birth date with the page. Repeat with a blurred copy to see which details are still readable.

If a scan raises a flag, open **Threats** to inspect it. In **Vault**, you can review the document’s versions and export an evidence PDF for the current version. **Reports** gives a wider view by summarizing up to 100 loaded documents.

### Website Screenshots

These screenshots were captured on 2026-12-19 with fictional data.

<table>
  <tr><td width="50%" align="center"><img src="docs/screenshots/01_landing_hero.png" alt="Home" width="100%"><br><strong>Home</strong> · Enter DocShield</td><td width="50%" align="center"><img src="docs/screenshots/02_security_engines.png" alt="Screening capabilities" width="100%"><br><strong>Capabilities</strong> · Explore the checks</td></tr>
  <tr><td align="center"><img src="docs/screenshots/03_3d_enclave_sandbox.png" alt="Interactive preview" width="100%"><br><strong>Preview</strong> · See how capture works</td><td align="center"><img src="docs/screenshots/04_screening_dashboard.png" alt="Screening interface" width="100%"><br><strong>Scanner</strong> · Upload a document</td></tr>
  <tr><td align="center"><img src="docs/screenshots/05_compliance_reports.png" alt="Reports" width="100%"><br><strong>Reports</strong> · Export a summary</td><td align="center"><img src="docs/screenshots/06_intelligence_stack.png" alt="Intelligence" width="100%"><br><strong>Intelligence</strong> · Explore the analysis tools</td></tr>
  <tr><td align="center"><img src="docs/screenshots/07_threat_matrix.png" alt="Threats" width="100%"><br><strong>Threats</strong> · Find flagged scans</td><td align="center"><img src="docs/screenshots/08_document_vault.png" alt="Vault" width="100%"><br><strong>Vault</strong> · Inspect a document version</td></tr>
  <tr><td align="center"><img src="docs/screenshots/09_admin_overview.png" alt="Admin overview" width="100%"><br><strong>Admin</strong> · Check organization activity</td><td align="center"><img src="docs/screenshots/10_review_queue.png" alt="Review queue" width="100%"><br><strong>Review queue</strong> · Assign and resolve cases</td></tr>
</table>

<img src="docs/assets/divider.svg" width="100%" alt="">

## Identity and workflows

The document type determines which fields DocShield checks. For example, a visa can show both its own serial number and the passport number it refers to. The [identity and workflows guide](docs/IDENTITY_AND_WORKFLOWS.md) explains how officers check each document family and who can resolve a flagged case.

### How It Works

1. **Read the document.** Optical character recognition (OCR) turns printed characters in an image or PDF into text. Compare the extracted name, number and dates with the original.
2. **Check the details.** A passport includes check digits calculated from the encoded fields. DocShield repeats the calculation to spot possible reading errors. It searches only the organization’s **local watchlist**. Confirm a name match against other identifiers before acting on it.
3. **Inspect possible edits.** Look at the highlighted areas beside the original. A change around one digit deserves a closer look, especially if the two dates disagree.
4. **Check the presenter.** With consent, the presenter follows camera prompts such as blinking or turning their head. This liveness check helps establish that a person is present. An incomplete challenge can send the case to review without a face comparison.

### Officer workflow

~~~mermaid
flowchart LR
    U[Upload] --> E[Extract fields] --> V[Validate] --> F[Forensics]
    F -->|Eligible| C[Face check] --> S[Verdict]
    F -->|Earlier check failed| S
    S -->|Flag or request| R[Review]
~~~

The system records **PASSED**, **REVIEW_REQUIRED** or **REJECTED**. An officer can also request manual review. In the **Review Queue**, a supervisor or admin can claim a case, approve it, reject it or request a retake. The reviewer must explain the decision, which stays alongside the system verdict.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Forensics

Forensic checks look for traces of editing in the file. The [forensics guide](docs/FORENSICS.md) shows how to read the maps that highlight unusual textures, repeated patterns and sharp edges. Compare each highlighted area with the original page. A messaging app can compress an entire image, while a change confined to one digit may warrant closer inspection.

### From an upload to an explanation

DocShield checks the whole page and, when the resolution allows, smaller areas at their original size. It maps those findings back onto the page so an officer can see where several checks agree. For PDFs, it also inspects the file structure for revisions. **PDF signature trust remains unverified.**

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

The forensic outcome describes the file alone. **GENUINE** means the checks found no reason to flag it. **INCONCLUSIVE** means the evidence was unreliable. **SUSPICIOUS** flags a possible edit. Express can mark a file **TAMPERED** when it confirms a conflict in the document’s contents.

The available calibration data comes from synthetic documents, so DocShield disables the model’s probability estimates. The **uncalibrated scores** can help prioritize cases for inspection. They cannot tell an officer the probability of fraud.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Investigation examples

A dark border around a portrait could come from a pasted photo or from genuine lamination. The [six investigation examples](docs/INVESTIGATION_EXAMPLES.md) show how to test both explanations by comparing the scan with a known clean sample under similar conditions.

| What stands out | What to compare before deciding |
|---|---|
| The printed birth date and the encoded date disagree. | Read both dates on the original and inspect the disputed digit for glare or unusual spacing. |
| A rectangle surrounds the portrait. | Compare all four edges with the frame on a clean document of the same type. |
| Two stamps look identical. | Look for the same tiny flaws in both impressions. Printed logos can repeat by design. |
| A solid patch covers a number. | Check whether a signature, stamp or printed box normally crosses the field. |
| The file history shows an edit. | Export a clean copy through the same software and see which file details change automatically. |
| A photo of a phone screen shows unusual patterns. | Compare it with a direct capture to see whether the pattern covers the entire page. |

For the passport showing **14 May** and **19 May**, ask for a clearer image if glare hides the day. If the dates remain legible and still disagree, record both values for the reviewer.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Architecture

Three services work together on each scan. The [architecture guide](docs/ARCHITECTURE.md) traces an upload through the repository, from the file picker in `frontend/` to the server in `backend/` and the analysis tools in `AI/`.

- **React and TypeScript** display the original document, extracted fields and findings so the officer can compare them side by side.
- **Express** checks access, coordinates the analysis and applies the screening rules. It saves a record of each version and its results in MySQL.
- **FastAPI** runs the Python analysis service. PaddleOCR or RapidOCR reads the text, OpenCV examines the image, and the face service handles eligible camera checks.

### System Architecture

~~~mermaid
flowchart LR
  U[Officer] --> F[React + TypeScript] --> N[Express API]
  N --> M[(MySQL)] & S[Encrypted document storage]
  N --> A[FastAPI] --> O[OCR and field extraction]
  A --> T[Image and PDF forensics] & B[Face checks]
  N --> R[Validation and screening] --> M
~~~

The storage service sends the encrypted file to Cloudinary when configured. If the upload fails, Express can still create a database record while the file exists only in server memory. Restarting the server loses that temporary copy.

<img src="docs/assets/divider.svg" width="100%" alt="">

## API

The application programming interface (API) lets Scanner upload a file and request checks on it. The [API reference](docs/API.md) lists the routes and permissions for each action. After sign-in, requests to Express include a bearer access token and the selected organization’s ID in `x-organization-id`.

1. **Upload.** Send `file`, `name` and `documentType` as multipart form data to `POST /api/v1/documents`. Use the returned document ID wherever `:id` appears below.
2. **Verify.** Call `POST /api/v1/documents/:id/verify-pipeline` to read the fields, validate them and inspect the file. Image analysis can still run when a field check fails.
3. **Finish screening.** If Scanner receives `awaiting_capture`, the document checks passed and the case still needs a camera attempt or manual review request. Scanner sends the saved attempt ID to `POST /api/v1/documents/:id/screening/run`.
4. **Read the result.** Call `GET /api/v1/documents/:id/screening` to retrieve the stored verdict and reasons.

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

<img src="docs/assets/divider.svg" width="100%" alt="">

## Data and privacy

Before encrypting a file, the server calculates a fingerprint (SHA-256) of its contents. The fingerprint can identify a repeated upload. It cannot establish whether someone edited the document beforehand.

The [data and privacy guide](docs/DATA_AND_PRIVACY.md) shows how MySQL links a document version to its checks and review history. When an officer adds a clearer scan as a new version, a reviewer can tell which image produced each finding.

**Access depends on the user’s role and organization.** Officers see their own scans. Supervisors, auditors and admins can read scans across their organization. Auditors can inspect the review queue and export audit records, while supervisors and admins can resolve cases.

Keep raw images, face captures, extracted text and access tokens out of logs. Check exported reports and screenshots for personal details before sharing them. Store the file encryption key separately from database backups and keep it available to read existing files.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Setup

Run the analysis service, API and web app in separate terminals so you can see which service needs attention if a scan fails. The [setup guide](docs/SETUP.md) includes key generation commands, camera model installation, demo accounts and troubleshooting. The Quick Start below covers Windows, Linux and macOS.

### Quick Start

> **Use synthetic data and a disposable MySQL database.** Development startup runs migrations and seeds demo accounts.

Install Node.js with npm and Python with `venv`, then create an empty database in MySQL. Open **three terminals** in the folder containing `AI`, `backend` and `frontend`. Leave each service running while you start the next one.

#### Terminal 1 · Start FastAPI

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

Wait for the [readiness check](http://127.0.0.1:8000/ready) to return `{"ready":true}`. Before using the camera, install the biometric models and check liveness readiness as described in the setup guide.

#### Terminal 2 · Configure MySQL and start Express

On all three platforms, edit `backend/.env` before starting Express. Use separate random values for the two token secrets and a dedicated 32-byte encryption key encoded as hexadecimal. Keep these values out of Git.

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

#### Terminal 3 · Start the web app

Vite serves the browser interface. Once it starts, you can use one of the demo accounts created by Express.

~~~sh
npm --prefix frontend ci
npm --prefix frontend run dev
~~~

Open [DocShield](http://localhost:5173), sign in and select the demo organization. Start in **Scanner** with a clear fictional document, then open **Vault** to compare the extracted values with the original.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Testing

If two supervisors try to claim the same case, the first claim should succeed and the second should report a conflict. An automated test checks that rule. The [testing guide](docs/TESTING.md) also shows how to repeat image checks on known samples so you can spot changes after an update.

| Run from | Command | What it checks |
|---|---|---|
| `backend/` | `npm test` | Permissions, document validation, review decisions and screening rules |
| `AI/` with its virtual environment active | `python -m pytest -q` | Text extraction, image and PDF analysis, and camera checks |
| `frontend/` | `npm run build` | Whether the web app builds for production |

### Evaluation

To test a detector, make a copy of a fictional passport and change one digit. Save both images at the same quality. Check whether the detector highlights the changed digit and whether it also flags the clean original.

Count missed edits, false alarms and inconclusive results separately. A passing test suite confirms the behaviors it covers. Measuring accuracy in real use requires separate trials with representative documents and capture conditions.

<img src="docs/assets/divider.svg" width="100%" alt="">

![DocShield AI · Capture, checks, review and evidence](docs/assets/evidence-footer.svg)

<p align="center">
  <strong>DocShield AI · P8 · AI-Based Fake Identity &amp; Document Screening</strong><br>
  <a href="#docshield-ai">Back to top ↑</a> · <a href="#demo">Demo</a> · <a href="#architecture">Architecture</a> · <a href="#api">API</a> · <a href="#testing">Evaluation</a>
</p>
