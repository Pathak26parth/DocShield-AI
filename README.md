# DocShield AI

DocShield helps border officers spot conflicting identity details and investigate possible edits.

**P8 · AI-Based Fake Identity & Document Screening**

[Two-passport demo](#demo-walkthrough) · [Run locally](#quick-start) · [How it works](#how-it-works)

![DocShield AI. A document moves through capture, field checks, image analysis and officer review.](docs/assets/screening.svg)

![Scanner flags an unreadable name on a fictional passport and shows the validation and image checks behind the decision.](docs/assets/screening-result.png)

**Why did both passports fail when only one was edited?** In this local demo, the scanner couldn’t read the holder’s name on either fictional passport. The risk index helps prioritize reviews. It cannot tell an officer the probability of fraud.

## The problem

A passport shows **14 May** as the birth date. The scanner reads **19 May** from the machine-readable zone (MRZ), the two lines of letters and numbers at the bottom. Did someone change a digit, or did glare cause a reading error?

## Solution

DocShield lets an officer compare the original page with the extracted text and the regions flagged by image analysis. If glare obscures a digit, ask for a clearer scan. If both dates are legible and still disagree, record the conflict for review.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

<img src="docs/assets/divider.svg" width="100%" alt="">

## Features

### Identity and workflows

**Check the right fields for each document.** Scanner accepts passports, visas, national IDs, driving licences and permits. The [identity and workflows guide](docs/IDENTITY_AND_WORKFLOWS.md) explains the differences. For example, a visa’s serial number and the passport number printed on it serve different purposes.

Optical character recognition (OCR) reads the text. DocShield recalculates passport check digits to catch possible reading errors and checks the organization’s local watchlist. Confirm any name match against other identifiers.

### Forensics

**Find the part of the page that needs inspection.** The [forensics guide](docs/FORENSICS.md) shows how to read maps of unusual textures, sharp borders and repeated patterns. DocShield checks the whole page and, where resolution allows, small regions at their original size. Several findings around one digit can help focus a review.

The image checks can flag a possible edit (`SUSPICIOUS`) or return `INCONCLUSIVE` when the evidence is unreliable. Confirmed evidence can lead to `TAMPERED`. A `GENUINE` result means the file checks found no reason to flag it. The presenter still needs a separate check.

### Presenter verification

**Compare the presenter with the portrait.** When document checks pass, the presenter can consent to a guided camera check. The prompts include a blink and head turns. An incomplete challenge can lead to review without a face comparison. Officers can also request manual review without opening the camera.

### Review and evidence

**Keep the reasons behind a decision.** The system records `PASSED`, `REVIEW_REQUIRED` or `REJECTED`. In the **Review Queue**, supervisors and admins can claim a case, approve it, reject it or request a retake. They must record a reason, which stays alongside the system verdict.

**Vault** exports an evidence PDF for the current version. **Reports** summarizes up to 100 loaded records. **Threats** lists flagged scans for follow-up.

### Data and privacy

**Trace a finding to the exact upload.** The [data and privacy guide](docs/DATA_AND_PRIVACY.md) shows how each version keeps its own checks. Before encryption, the server calculates a SHA-256 fingerprint of the file. It identifies the uploaded bytes but cannot establish what happened before upload.

Officers see their own scans. Supervisors, auditors and admins can read scans across their organization. Auditors can export audit records. Keep images, extracted text and access tokens out of logs, and check shared exports for personal details.

<img src="docs/assets/divider.svg" width="100%" alt="">

## How it works

~~~mermaid
flowchart LR
    A[Upload file] --> B[Check fields<br/>and image]
    B -->|Passed| C[Camera or<br/>review request]
    B -->|Failed| D[Verdict<br/>and reasons]
    C --> D
    D --> E[Evidence PDF]
    D -->|Flag or request| F[Review queue]
    classDef primary fill:#103942,stroke:#14b8a6,color:#ffffff
    classDef step fill:#e6f9f6,stroke:#0d9488,color:#103942
    class A,D primary
    class B,C,E,F step
~~~

A field can fail validation while image analysis still runs. The officer can then see both the unreadable field and any signs of editing. Only eligible scans proceed to the camera step.

### Architecture

The browser sends the file to Express, which checks permissions and calls the Python service. The [architecture guide](docs/ARCHITECTURE.md) follows the request through `frontend/`, `backend/` and `AI/`. Express combines the findings and stores each version’s results in MySQL.

### API

Scanner uses the [document API](docs/API.md) to upload a file, start verification and retrieve the verdict. Express returns a document ID that links these requests. A response of `awaiting_capture` means the document checks passed and the final decision is still pending.

<details><summary>Follow one document through the API</summary>

After sign-in, send a bearer token and the authorized organization’s ID in `x-organization-id`.

1. **Upload.** Send `file`, `name` and `documentType` as multipart form data to `POST /api/v1/documents`. Use the returned document ID wherever `:id` appears below.
2. **Verify.** Call `POST /api/v1/documents/:id/verify-pipeline` to read the fields, validate them and inspect the file. Image analysis can still run when a field check fails.
3. **Finish screening.** If Scanner receives `awaiting_capture`, the document checks passed and the case still needs a camera attempt or manual review request. Scanner sends the saved attempt ID to `POST /api/v1/documents/:id/screening/run`.
4. **Read the result.** Call `GET /api/v1/documents/:id/screening` to retrieve the stored verdict and reasons.

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## Tech stack

| Layer | Technology | Why it fits the workflow |
|---|---|---|
| Web app | React, TypeScript, Vite | Keeps the scan, extracted fields and findings together as each check finishes. |
| Application server | Node.js, Express | Applies permissions and screening rules to requests from the browser. |
| Text extraction | FastAPI, PaddleOCR or RapidOCR | Reuses the OCR engine across scans. The supplied Python requirements install RapidOCR as the fallback. |
| Image and face checks | OpenCV, MediaPipe, InsightFace | Examines local image changes, tracks guided movement and compares one face with one portrait. |
| Records and files | MySQL, optional Cloudinary | Links checks to a document version and stores encrypted files separately. |

<img src="docs/assets/divider.svg" width="100%" alt="">

## Quick start

### Setup

Use **Node.js 24 with npm, Python 3.12 and a running MySQL server** for the local demo. The [setup guide](docs/SETUP.md) covers camera models, demo accounts and troubleshooting. The sample walkthrough works without a webcam or cloud account.

> **Use fictional documents and a disposable database.** Development startup runs migrations and seeds accounts. Open three terminals in the repository root and keep each service running.

**1. Start FastAPI.** Choose your platform. The commands copy the example environment file only if `backend/.env` is missing.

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

Wait for the [readiness check](http://127.0.0.1:8000/ready) to return `{"ready":true}`. Camera verification also requires the separate biometric models described in the setup guide.

**2. Configure MySQL and start Express.** Use a MySQL account that can create and migrate the demo database. In terminal two, generate the two token secrets and the file encryption key.

~~~sh
node -e "for (const key of ['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','DOC_ENCRYPTION_KEY']) console.log(key+'='+require('node:crypto').randomBytes(32).toString('hex'))"
~~~

<details><summary><strong>Required</strong> · Configure <code>backend/.env</code> before starting Express</summary>

Replace the example settings with the values below. Fill in your MySQL credentials and paste the three generated lines over their placeholders. Keep the file out of Git and store the encryption key separately from database backups.

Leave the Cloudinary fields empty for an in-memory demo. Restarting Express clears those files. For persistent uploads, supply the three Cloudinary settings.

~~~dotenv
NODE_ENV=development
PORT=5000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=docshield_demo
DB_USER=<local MySQL user>
DB_PASSWORD=<local MySQL password>
JWT_ACCESS_SECRET=<generated access secret>
JWT_REFRESH_SECRET=<generated refresh secret>
DOC_ENCRYPTION_KEY=<generated encryption key>
AI_SERVICE_URL=http://127.0.0.1:8000
FRONTEND_URL=http://localhost:5173
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
~~~

</details>

~~~sh
npm --prefix backend ci
npm --prefix backend run migrate
npm --prefix backend run dev
~~~

**3. Start the web app.** These npm commands work on all three platforms. If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

~~~sh
npm --prefix frontend ci
npm --prefix frontend run dev
~~~

Open [DocShield sign-in](http://localhost:5173/login). Use `officer@docshield.ai` and the password defined just below `officerEmail` in the [local seed script](backend/src/database/seed.js). If prompted, select **DocShield Global Security Operations**.

<img src="docs/assets/divider.svg" width="100%" alt="">

## Demo walkthrough

Compare two fictional passports from the repository. Both have faint text and a pattern in place of a portrait. The [officer walkthrough](docs/DEMO.md) explains how to inspect the results and present the case.

1. In **Scanner**, select **Passport** and upload [passport.jpg](AI/image_tampering/samples/clean/passport.jpg).
2. Click **Initiate AI Border Screening Enclave**. Compare the extracted fields with the page. Check which required values the scanner could read.
3. Choose **Scan Another Document** and repeat with [passport_edited.jpg](AI/image_tampering/samples/tampered/passport_edited.jpg). Look for the square inside the portrait area and the extra blue circle.
4. In **Vault**, select `passport_edited.jpg`. Compare **Tampering** with **Screening Verdict**, then click **Evidence PDF** to export the case.

In a local run, both files returned `REJECTED` because required fields were missing. The camera step was skipped. The shared verdict alone cannot tell you which image changed.

### Investigation examples

A dark portrait border can come from genuine lamination or a pasted photo. The [six investigation examples](docs/INVESTIGATION_EXAMPLES.md) pair each suspicion with a comparison an officer can make before deciding whether to escalate.

<details><summary>Compare six common findings with an innocent explanation</summary>

| What stands out | What to compare before deciding |
|---|---|
| The printed birth date and the encoded date disagree. | Read both dates on the original and inspect the disputed digit for glare or unusual spacing. |
| A rectangle surrounds the portrait. | Compare all four edges with the frame on a clean document of the same type. |
| Two stamps look identical. | Look for the same tiny flaws in both impressions. Printed logos can repeat by design. |
| A solid patch covers a number. | Check whether a signature, stamp or printed box normally crosses the field. |
| The file history shows an edit. | Export a clean copy through the same software and see which file details change automatically. |
| A photo of a phone screen shows unusual patterns. | Compare it with a direct capture to see whether the pattern covers the entire page. |

</details>

### Website screenshots

<details><summary>Explore ten screens from Scanner to the review queue</summary>

These screenshots were captured on 2026-12-19 with fictional data. Percentages on the standby screen are illustrative.

<table>
  <tr><td width="50%" align="center"><img src="docs/screenshots/01_landing_hero.png" alt="Home" width="100%"><br><strong>Home</strong> · Enter DocShield</td><td width="50%" align="center"><img src="docs/screenshots/02_security_engines.png" alt="Screening capabilities" width="100%"><br><strong>Capabilities</strong> · Explore the checks</td></tr>
  <tr><td align="center"><img src="docs/screenshots/03_3d_enclave_sandbox.png" alt="Interactive preview" width="100%"><br><strong>Preview</strong> · See how capture works</td><td align="center"><img src="docs/screenshots/04_screening_dashboard.png" alt="Screening interface" width="100%"><br><strong>Scanner</strong> · Upload a document</td></tr>
  <tr><td align="center"><img src="docs/screenshots/05_compliance_reports.png" alt="Reports" width="100%"><br><strong>Reports</strong> · Export a summary</td><td align="center"><img src="docs/screenshots/06_intelligence_stack.png" alt="Intelligence" width="100%"><br><strong>Intelligence</strong> · Explore the analysis tools</td></tr>
  <tr><td align="center"><img src="docs/screenshots/07_threat_matrix.png" alt="Threats" width="100%"><br><strong>Threats</strong> · Find flagged scans</td><td align="center"><img src="docs/screenshots/08_document_vault.png" alt="Vault" width="100%"><br><strong>Vault</strong> · Inspect a document version</td></tr>
  <tr><td align="center"><img src="docs/screenshots/09_admin_overview.png" alt="Admin overview" width="100%"><br><strong>Admin</strong> · Check organization activity</td><td align="center"><img src="docs/screenshots/10_review_queue.png" alt="Review queue" width="100%"><br><strong>Review queue</strong> · Assign and resolve cases</td></tr>
</table>

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## Challenges

- **Compression can look like an edit.** A messaging app may change the texture of an entire page. DocShield maps smaller regions back to the original so an officer can see whether the anomaly surrounds just one digit.
- **Two reviewers can open the same case.** The server accepts the first claim and returns a conflict to the second reviewer, keeping responsibility for the case clear.
- **A single blurred camera frame can interrupt a challenge.** The guided check excludes that frame from comparison and asks the presenter to slow down.

### Testing

The [testing guide](docs/TESTING.md) covers the review queue, document checks and forensic regressions. To evaluate a detector, change one digit on a fictional passport and save both versions at the same quality. Check the highlighted location, then count missed edits, false alarms and inconclusive results separately.

<details><summary>Run the backend, Python and frontend checks</summary>

| Directory | Command | What it checks |
|---|---|---|
| `backend/` | `npm test` | Permissions, validation, review decisions and screening rules. Use a seeded disposable database and running FastAPI service. |
| `AI/` with the virtual environment active | `python -m pip install scikit-learn` then `python -m pytest -q` | OCR, image and PDF analysis, and camera checks. Calibration tests need the extra package. |
| `frontend/` | `npm run build` | Production build of the web app. |

</details>

## Limitations and roadmap

- **Accuracy.** Forensic calibration uses synthetic documents. Scores remain uncalibrated. Real-world accuracy requires representative document and camera trials.
- **Authenticity.** DocShield inspects PDF structure for revisions. Digital signature trust remains unverified. A file can pass the image checks without proving who issued it.
- **Storage.** A failed Cloudinary upload can leave a database record with only a temporary copy of the file in server memory.
- **Roadmap.** Watchlist searches currently use only local entries. Live external registry checks remain planned.

<img src="docs/assets/divider.svg" width="100%" alt="">

![DocShield AI · Capture, checks, review and evidence](docs/assets/evidence-footer.svg)

<p align="center">
  <strong>DocShield AI · P8 · AI-Based Fake Identity &amp; Document Screening</strong><br>
  <a href="#docshield-ai">Back to top ↑</a> · <a href="#demo-walkthrough">Demo</a> · <a href="#architecture">Architecture</a> · <a href="#api">API</a> · <a href="#testing">Evaluation</a>
</p>
