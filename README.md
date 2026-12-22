![DocShield AI scans a fictional passport and highlights a date mismatch](docs/assets/screening.svg)

# DocShield AI

**P8 · AI-Based Fake Identity & Document Screening**

A passport says **12 May 1998**. The machine-readable zone says **12 May 1996**. Did someone change a digit, or did the scanner misread it?

DocShield helps an officer investigate that question. It extracts identity fields, checks them against one another and highlights image regions worth inspecting. The officer can compare the evidence with the original before deciding whether to request a clearer scan or investigate a possible edit.

[See the walkthrough](#demo) · [Inspect the evidence](#image-evidence) · [Run locally](#run-locally) · [Technical guides](#technical-guides)

## Demo

![Officer screening dashboard with fictional records](docs/screenshots/04_screening_dashboard.png)

**Follow one passport through screening.** The dates below illustrate a case. The screenshots show the application with fictional records.

| Step | What the officer checks | What changes the decision |
|---|---|---|
| 1 · Scanner | Compare the printed birth date with the OCR result. | If the original clearly says 1996, the extraction needs correction. |
| 2 · Analysis | Read the machine-readable zone (MRZ). Its date field `960512` encodes 12 May 1996 in this example. Check its control digit. | If the print clearly says 1998 and the MRZ reads 1996, the contradiction survives a visual check. |
| 3 · Image review | Locate the year on the original and compare the maps below. | A sharp boundary around one digit merits inspection. Similar artifacts across the page may come from compression. |
| 4 · Review queue | Check the original document and the evidence available for this version. | Request a fresh capture if the digit is unreadable. Escalate a legible conflict for manual review. |

**Try a control case.** Upload a blurred copy of the same fictional passport. Check which fields can still be read. An unfinished scan or an unreadable field should never count as clearance, even if the interface shows a green default.

## How DocShield reads a document

Optical character recognition (OCR) turns a scan into text. The next challenge is deciding which values belong together. A visa can contain two valid numbers, one for the visa and one for the passport. Reading every digit correctly still leaves room to compare the wrong fields.

DocShield uses a separate extractor and validator for each document family. For multipage passports and visas, the backend compares parser results across pages, taking populated fields and MRZ validity into account. Layout, glare and image quality affect which values are available.

| Family | Fields to inspect | Common ambiguity |
|---|---|---|
| Passport | Number, holder, nationality, birth date, expiry, MRZ | OCR can turn a letter O into a zero. |
| Visa | Holder, linked passport number, validity, entries, duration | The visa number and passport number have different meanings. |
| National ID | Identifier, name, birth date | An identifier can pass a check digit and still belong to someone else. |
| Driving licence | Licence number, holder, issue and expiry dates | Regional layouts place dates beside different labels. |
| Permit | Permit identifier, holder and validity period | A stamp may cover a required date. |

### A check digit you can verify by hand

Take the birth date from the opening example. In a passport MRZ, the six digits use year, month and day order. Multiply them by the repeating weights 7, 3 and 1. The last digit of the sum is the expected check digit.

| Candidate | Weighted sum | Expected check digit |
|---|---|---|
| `960512` · 12 May 1996 | 9×7 + 6×3 + 0×1 + 5×7 + 1×3 + 2×1 = 121 | **1** |
| `980512` · 12 May 1998 | 9×7 + 8×3 + 0×1 + 5×7 + 1×3 + 2×1 = 127 | **7** |

If the MRZ reads `9605121`, its date and check digit agree. The officer still needs to explain why the visible date says 1998. A valid check digit establishes internal consistency only.

## Image evidence

These sample maps show three ways to inspect a document. They are independent of the passport example above.

| Compression differences | Repeated features | Flagged regions |
|:---:|:---:|:---:|
| ![Error level analysis](docs/assets/forensics/ela_heatmap.jpg) | ![Pairs of matching features](docs/assets/forensics/copy_move_matches.jpg) | ![Localized image findings](docs/assets/forensics/localized_tampering.jpg) |
| Does one area compress differently? | Could a repeated pattern be a printed security feature? | Which field sits inside the box? |

**Why location matters.** A bright patch on a seal may be ordinary. A patch over the exact digit that disagrees with the MRZ gives the officer a specific place to check. Both observations need the original image for context.

| Noise patterns | Splice boundaries | Stamp candidates |
|:---:|:---:|:---:|
| ![Local noise differences](docs/assets/forensics/noise_heatmap.jpg) | ![Possible splice edges](docs/assets/forensics/splicing_map.jpg) | ![Possible stamp locations](docs/assets/forensics/stamp_candidates.jpg) |
| Does the grain change abruptly? | Does the edge follow a printed box? | Could a seal explain the response? |

### Finding a small edit on a large page

A changed stroke can disappear when a full passport scan is reduced to fit a screen. For eligible high-resolution inputs, selected detectors inspect overlapping tiles at the original resolution. The overlap gives a detector context on both sides of a tile boundary. A smaller working image supports feature matching and display.

The analysis compares where findings occur. A compression change on a portrait and a noise change on a distant stamp describe two separate areas. When several detectors point to the same patch, the officer can inspect that patch against the original. Repeated JPEG compression also occurs during routine sharing, so it contributes supporting evidence only.

### Following an edit through a PDF

A PDF can mix scanned pages, embedded images and selectable text. DocShield examines file history and page resources separately from the rendered image. It keeps page numbers with localized findings so the officer can trace a warning back to the affected page. Some camera-image checks may be inapplicable to digitally generated pages.

For example, a clean passport on page one can accompany an altered permit on page two. A useful result identifies the second page and the region to inspect. A revision entry alone could reflect an ordinary export. Digital signature trust remains unverified.

## From a finding to an officer decision

The forensic result describes one stage of screening. Poor image quality can produce `INCONCLUSIVE`. With usable evidence, a field contradiction or elevated rule-based risk can produce `SUSPICIOUS`. A low-risk fallback can return `GENUINE` even when another required check is outstanding.

The diagram shows how an officer can interpret the evidence. It is a review guide. Consistent enforcement across screens and exports still needs verification.

~~~mermaid
flowchart TD
    Q{"Can the officer read the field?"} -->|No| R["Request a clearer capture"]
    Q -->|Yes| C{"Do print and MRZ agree?"}
    C -->|No| M["Inspect the original and flagged region"]
    C -->|Yes| P{"Any unresolved checks?"}
    P -->|Yes| W["Complete missing checks or review findings"]
    P -->|No| D["Record the screening decision"]
    classDef question fill:#102C55,color:#EFF6FF,stroke:#60A5FA
    classDef review fill:#503315,color:#FFF7DA,stroke:#FBBF24
    classDef done fill:#064E46,color:#ECFDF5,stroke:#2DD4BF
    class Q,C,P question
    class R,M,W review
    class D done
~~~

### Face comparison and liveness

A document can be internally consistent and still belong to someone else. After consent, the camera guides the presenter through four actions within 150 seconds. The service checks continuity and signs of a presentation attack before comparing the face with the document portrait.

A briefly blurred frame interrupts the current hold and is excluded from comparison. The guided flow requires at least 30 clear samples. A timeout skips face comparison, so the officer should distinguish an incomplete challenge from a face mismatch. Replay resistance still needs measured trials.

### Officer tools

The **Threats** screen checks a local watchlist. A shared name is a lead for comparing identifiers. External registry integration and hardware isolation remain roadmap items.

The **Review queue** lets officers pick up cases that need attention. The **Vault** keeps document versions, so a clearer re-upload can be reviewed alongside the earlier capture. **Reports** summarizes up to 100 loaded records. For a question about one scan, inspect its version and audit events.

| Review queue | Document vault |
|:---:|:---:|
| ![Officer review queue](docs/screenshots/10_review_queue.png) | ![Stored document versions](docs/screenshots/08_document_vault.png) |

## Architecture

~~~mermaid
flowchart LR
    UI["React • TypeScript"] --> API["Express API"]
    API --> AI["FastAPI"]
    AI --> OCR["PaddleOCR<br/>Field extraction"]
    AI --> CV["OpenCV<br/>Image and PDF checks"]
    AI --> Face["Face comparison"]
    API --> DB[("MySQL")]
    API --> Store["Encrypted files<br/>Cloudinary"]
    classDef blue fill:#102C55,color:#EFF6FF,stroke:#60A5FA
    classDef teal fill:#064E46,color:#ECFDF5,stroke:#2DD4BF
    classDef purple fill:#35245C,color:#F5F3FF,stroke:#A78BFA
    class UI,API blue
    class AI,OCR,CV,Face teal
    class DB,Store purple
~~~

### What happens during a scan

The browser sends the selected document type and file to Express. The API keeps the signed-in user's organization context and creates a version before requesting analysis. This separates the upload from verification, so an officer can tell which file produced each result.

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

The Python service keeps analysis resources loaded between requests. Field validation and image analysis can produce independent findings, so a validation issue may still be followed by forensic analysis. If a face check is required, the scan can wait for camera input.

### Storage and access

MySQL holds document records, version metadata, permissions and audit events. The storage service encrypts the file payload before sending it to Cloudinary. Each version has its own identifier and digest. A successful check on the first upload says nothing about replacement bytes in a later upload.

Keep the document key separate from database backups and retain it for existing versions. Changing the key without a migration can make earlier files unreadable. Use fictional identities for testing and keep personal data out of logs and screenshots.

## Run locally

Use **Node.js with npm, Python with venv, MySQL and a Cloudinary account**. The commands below use PowerShell. Start each terminal in the repository root and leave all three services running. Use a fresh, disposable database and fictional documents. Uploaded files use external storage.

### 1. Start the analysis service

~~~powershell
cd AI
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

On Linux or macOS, replace `.\.venv\Scripts\python` with `.venv/bin/python`. Allow time for the first model initialization. Open `http://127.0.0.1:8000/docs` to confirm FastAPI is responding.

### 2. Configure MySQL and the API

Create an empty database using a MySQL account with permission to create tables and run migrations. In a MySQL client, run

~~~sql
CREATE DATABASE docshield_demo CHARACTER SET utf8mb4;
~~~

In the second terminal, install the backend dependencies and create the environment file if it does not already exist.

~~~powershell
cd backend
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
node -e "for(let i=0;i<3;i++) console.log(require('crypto').randomBytes(32).toString('hex'))"
~~~

The last command prints three independent values. Put one each in `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `DOC_ENCRYPTION_KEY` in `backend/.env`. Keep the remaining template defaults unless your local services use different ports. Never commit the populated file.

| Settings in `backend/.env` | Local values |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME` | `127.0.0.1`, `3306`, `docshield_demo` |
| `DB_USER`, `DB_PASSWORD` | Credentials for the disposable database |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Values from your Cloudinary account |
| `PORT`, `AI_SERVICE_URL`, `FRONTEND_URL` | `5000`, `http://127.0.0.1:8000`, `http://localhost:5173` |

Confirm `DB_NAME` points to the disposable database before seeding. The seed script provisions accounts with known passwords. Keep this demo isolated from production.

~~~powershell
npm run migrate
npm run seed
npm run dev
~~~

### 3. Launch the officer interface

In the third terminal, run

~~~powershell
cd frontend
npm install
npm run dev
~~~

Open `http://localhost:5173` or the URL printed by Vite. If the port differs, update `FRONTEND_URL` and restart the API.

Sign in with the seeded local officer account **`officer@docshield.ai`** and password **`OfficerPassword123!`**. Select `global-security` if prompted. The seed also provides administrator, supervisor and auditor roles.

### 4. Check the first scan

In **Scanner**, select Passport and upload a fictional passport image. Compare the extracted number and dates with the source. Open **Vault** to confirm the stored version, then repeat with a blurred copy and compare which fields remain readable.

| If you see this | Check first |
|---|---|
| Migration or seed fails | MySQL service, database name, account privileges and port |
| Login works but documents fail to load | Selected organization and membership |
| Upload fails | Cloudinary settings, file type and the 64-character hexadecimal document key |
| First scan takes longer than expected | Model initialization logs and the FastAPI address |
| Camera cannot start | Browser permission and a localhost or HTTPS origin |

## Verification

**34 tests passed** in a focused local run with Node.js 22.18.0 covering passport formats, visa MRZ parsing, semantic tampering and outcome handling. Run these checks from a new terminal at the repository root after installing dependencies.

~~~sh
cd backend
node --test tests/passportFormat.test.js tests/visaMrz.test.js tests/semanticTampering.test.js tests/tamperingOutcome.test.js
~~~

The separate pipeline integration suite in `backend/tests/verificationPipeline.test.js` requires database seeding. Its setup hook failed locally, so all five scenarios remain unverified in this run.

**How accurate is it?** These tests check software behavior. Real-world detection accuracy remains unmeasured. The calibration record lists six synthetic training sources and two validation sources. With so little data, the learned probability is disabled. Treat the risk index as a review aid.

### How to evaluate detection quality

Use several fictional source documents. For each, keep a clean copy, an edited copy and a harmless re-export. Keep all variants of one source together when separating development and evaluation sets. Record missed edits, false alarms on clean copies and inconclusive scans separately. For localized edits, check whether the reported box overlaps the changed field on the correct page.

## Technical guides

For implementation details, individual test cases and design proposals, choose a topic below.

| Explore | Open a guide |
|---|---|
| Document checks | [OCR and MRZ](docs/ocr.md) · [Face and liveness](docs/biometrics.md) · [Linked identities (design)](docs/identity.md) |
| Image and PDF forensics | [Detection pipeline](docs/forensics.md) · [Maps](docs/evidence.md) · [Decision rules](docs/calibration.md) · [Six cases](docs/cases.md) |
| Product walkthrough | [Gallery](docs/demo.md) · [Officer tools](docs/workflows.md) · [Evidence dossier](docs/dossier.md) |
| Engineering | [Architecture](docs/architecture.md) · [API](docs/api.md) · [Privacy and storage](docs/privacy.md) · [Repository map](docs/engineering.md) |
| Reproduce results | [Setup](docs/setup.md) · [Forensic CLI](docs/lab.md) · [Tests](docs/testing.md) · [Detector coverage](docs/regressions.md) · [Evaluation](docs/evaluation.md) |

![Capture, cross-check, inspect and review](docs/assets/evidence-footer.svg)

[Back to top](#docshield-ai) · [Demo](#demo) · [Technical guides](#technical-guides)
