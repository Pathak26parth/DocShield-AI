![DocShield AI scans a fictional passport and highlights a date mismatch](docs/assets/screening.svg)

# DocShield AI

**P8 · AI-Based Fake Identity & Document Screening**

A passport says **12 May 1998**. The machine-readable zone says **12 May 1996**. Did someone change a digit, or did the scanner misread it?

DocShield helps an officer investigate that question. It extracts identity fields, checks them against one another and highlights image regions worth inspecting. The officer can compare the evidence with the original before deciding whether to request a clearer scan or investigate a possible edit.

[See the walkthrough](#demo) · [Inspect the evidence](#image-evidence) · [Run locally](#run-locally) · [Technical guides](#technical-guides)

## Technical guides

| Explore | Open a guide |
|---|---|
| Document checks | [OCR and MRZ](docs/ocr.md) · [Face and liveness](docs/biometrics.md) · [Linked identities (design)](docs/identity.md) |
| Image and PDF forensics | [Detection pipeline](docs/forensics.md) · [Maps](docs/evidence.md) · [Decision rules](docs/calibration.md) · [Six cases](docs/cases.md) |
| Product walkthrough | [Gallery](docs/demo.md) · [Officer tools](docs/workflows.md) · [Evidence dossier](docs/dossier.md) |
| Engineering | [Architecture](docs/architecture.md) · [API](docs/api.md) · [Privacy and storage](docs/privacy.md) · [Repository map](docs/engineering.md) |
| Reproduce results | [Setup](docs/setup.md) · [Forensic CLI](docs/lab.md) · [Tests](docs/testing.md) · [Detector coverage](docs/regressions.md) · [Evaluation](docs/evaluation.md) |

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

[Open the full screenshot gallery](docs/demo.md#product-gallery) · [Explore six worked cases](docs/cases.md#six-investigation-examples)

## Image evidence

These sample maps show three ways to inspect a document. They are independent of the passport example above.

| Compression differences | Repeated features | Flagged regions |
|:---:|:---:|:---:|
| ![Error level analysis](docs/assets/forensics/ela_heatmap.jpg) | ![Pairs of matching features](docs/assets/forensics/copy_move_matches.jpg) | ![Localized image findings](docs/assets/forensics/localized_tampering.jpg) |
| Does one area compress differently? | Could a repeated pattern be a printed security feature? | Which field sits inside the box? |

**Why location matters.** A bright patch on a seal may be ordinary. A patch over the exact digit that disagrees with the MRZ gives the officer a specific place to check. Both observations need the original image for context.

[How to read all six maps](docs/evidence.md#how-to-inspect-the-maps) · [Detector implementation](AI/image_tampering) · [Decision rules](AI/image_tampering/calibration/outcomes.py)

## What the build supports

- **Five document families** cover passports, visas, national IDs, driving licences and permits. [Field coverage](docs/ocr.md#document-families) varies by layout and capture quality.
- **Image and PDF analysis** examines local texture, repeated regions and document revisions. PDF signature trust remains unverified.
- **Presenter checks** include face comparison and a consent-based [camera challenge](docs/module4.md). Replay resistance still needs measured trials.
- **Officer workflows** include a local watchlist, review queue, document versions and audit events. External registry integration and hardware isolation are [roadmap items](docs/workflows.md#officer-workflows).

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

The [API](backend/src/routes) coordinates analysis and stores results against document versions. The [Python service](AI/app.py) handles extraction and forensic checks. The [officer interface](frontend/src/pages) brings the results together for review.

[Request flow](docs/architecture.md#request-flow) · [API reference](docs/api.md#api-reference) · [Data and privacy](docs/privacy.md#data-and-privacy) · [Engineering decisions](docs/engineering.md#engineering-decisions)

## Verification

**34 tests passed** in a focused local run with Node.js 22.18.0 covering passport formats, visa MRZ parsing, semantic tampering and outcome handling. Reproduce from the repository root with Node dependencies installed.

~~~sh
cd backend
node --test tests/passportFormat.test.js tests/visaMrz.test.js tests/semanticTampering.test.js tests/tamperingOutcome.test.js
~~~

The separate [pipeline integration suite](backend/tests/verificationPipeline.test.js) requires database seeding. Its setup hook failed locally, so all five scenarios remain unverified in this run.

**How accurate is it?** These tests check software behavior. Real-world detection accuracy remains unmeasured. The [calibration record](AI/image_tampering/calibration/fusion_v1.json) lists six synthetic training sources and two validation sources. With so little data, the learned probability is disabled. Treat the risk index as a review aid.

[Evaluation protocol](docs/evaluation.md#evaluation-protocol) · [Regression tests by detector](docs/regressions.md#regression-atlas) · [Forensic experiments](docs/lab.md#forensic-laboratory)

## Run locally

Start with Node.js and npm, Python with venv, a disposable MySQL database and Cloudinary credentials. Use fictional documents only. Uploads use external storage.

1. **Start the [Python service](docs/setup.md#local-setup)** on port 8000. Allow time for model initialization and check the [local API docs](http://127.0.0.1:8000/docs).
2. **Configure the backend** using [the environment template](backend/.env.example). Set database, storage, JWT and document encryption keys. Run migrations and seed demo accounts only in the disposable database.
3. **Start the frontend** and open the Vite URL. Sign in as a demo officer, select `global-security` and upload a fictional document in Scanner.

**[Copy the setup commands and find demo accounts →](docs/setup.md#local-setup)** · [Troubleshooting](docs/setup.md#troubleshooting)

![Capture, cross-check, inspect and review](docs/assets/evidence-footer.svg)

[Back to top](#docshield-ai) · [Demo](#demo) · [Technical guides](#technical-guides)
