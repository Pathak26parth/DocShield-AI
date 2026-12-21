# Officer walkthrough and presentation

Present a fictional screening case and show where an officer can inspect the evidence. [Back to README](../README.md)

**Contents** · [Demo](#demo) · [Presentation outline](#presentation-outline) · [Gallery notes](#product-gallery) · [Guide](#guide) · [Technical reading paths](#technical-reading-paths)

> **How to read this guide**
> The walkthrough and API reference follow repository code. Sections marked **Design** or **Roadmap** describe the extended P8 workflow and its acceptance criteria. The worked cases are illustrations. Performance claims require measured trials.

## Demo

Use fictional identities and a disposable database. Use live scan results for evaluation.

1. **Scanner** — Select a document type and upload a clear image. Check the name, number and dates against the original. For a passport, inspect the machine-readable zone (MRZ) and its check digits.
2. **Analysis** — Compare the printed fields with the extracted values. Inspect any flagged regions alongside the original. A compression boundary can also come from scanning or re-saving.
3. **Threats** — Open a flagged scan. Check any potential match against the **local watchlist** with an authorized reviewer. An officer should confirm identifiers before acting on a name match.
4. **Vault** — Open the stored document and its version history. Repeat with a blurred copy. If a required value cannot be read, request a new capture. Treat any green default on an unfinished record as unreliable.
5. **Reports** — Inspect the loaded records and export the summary. This view requests up to 100 documents. A per-document evidence and audit dossier answers a different question — what happened to one scan?

### Officer workflow

~~~mermaid
flowchart LR
    U[Upload] --> E[Extract fields] --> V[Validate] --> F[Forensics]
    F -->|Eligible| C[Face check] --> S[Verdict]
    F -->|Earlier check failed| S
    S -->|Flag or request| R[Review]
~~~

## Presentation outline

| Slide | Main point | Visual to use |
|---|---|---|
| 1 · Problem | One changed field can alter an identity decision. | Enlarge the birth date and MRZ on a fictional passport. |
| 2 · Capture | Document type determines which values to extract. | [Scanner screenshot](screenshots/04_screening_dashboard.png) and the [five document families](IDENTITY_AND_WORKFLOWS.md#document-families). |
| 3 · Document checks | Compare independent representations of the same value. | Printed date beside its MRZ equivalent. |
| 4 · Forensics | Inspect where detectors agree and what could explain a false alarm. | The [six forensic maps](FORENSICS.md#reading-the-evidence). |
| 5 · Identity | Document validity, liveness and similarity answer different questions. | The [request sequence](ARCHITECTURE.md#request-flow) and [face challenge](IDENTITY_AND_WORKFLOWS.md#presenter-verification). |
| 6 · Decision | A poor capture needs another attempt. | The [worked low-quality example](IDENTITY_AND_WORKFLOWS.md#worked-case--unreadable-capture). |
| 7 · Evidence | A single case and a collection of scans require different exports. | [Dossier anatomy](IDENTITY_AND_WORKFLOWS.md#evidence-dossier) and Reports view. |
| 8 · Evaluation | Count missed edits, false alarms and inconclusive cases separately. | The [evaluation protocol](TESTING.md#evaluation-protocol) and measured results when available. |

## Product gallery

Use the [website screenshots](../README.md#website-screenshots) to illustrate navigation and layout. These talking points follow the screens in the demo.

### Home

Introduce the screening problem and enter the application.

### Screening capabilities

Explain how OCR, image analysis and face comparison contribute different evidence.

### Interactive preview

Use the animation to introduce capture. Only an uploaded test file exercises the analysis services.

### Intelligence

**Design** · Discuss how patterns across cases could help an investigator. Use measured server logs for latency.

### Threats

Open a flagged scan and inspect the identifiers behind a potential match. Authorized roles can review the local watchlist in the Admin panel.

### Vault

Select an artifact, inspect its version and open extraction, tampering, face, risk or screening details.

### Reports

Compare the scope of the summary export with a single-document dossier.

### Admin overview

Summarize organization users, completed scans, pending review cases, local watchlist entries and recent audit events.

### Review queue

Filter flagged or inconclusive cases. Claim a case as Supervisor or assign it as Admin, then record the review decision and required note beside the system verdict.

## Guide

| For judges and presenters | For engineers |
|---|---|
| [The screening problem](../README.md#the-problem) | [Architecture](ARCHITECTURE.md#architecture) |
| [Officer walkthrough](#demo) | [Request flow](ARCHITECTURE.md#request-flow) |
| [Product gallery](#product-gallery) | [API reference](API.md#api-reference) |
| [Forensic evidence](FORENSICS.md#reading-the-evidence) | [Data and privacy](DATA_AND_PRIVACY.md#data-and-privacy) |
| [Identity checks](IDENTITY_AND_WORKFLOWS.md#identity-checks) | [Local setup](SETUP.md#local-setup) |
| [Officer workflows](IDENTITY_AND_WORKFLOWS.md#officer-workflows) | [Verification](TESTING.md#verification) |
| [Evidence dossier](IDENTITY_AND_WORKFLOWS.md#evidence-dossier) | [Evaluation protocol](TESTING.md#evaluation-protocol) |

### Technical reading paths

- [Forensic innovations](FORENSICS.md#forensic-innovations) — follow an edit from native pixels to a localized explanation.
- [Six investigation examples](INVESTIGATION_EXAMPLES.md#six-investigation-examples) — compare suspicious evidence with legitimate alternatives.
- [Calibration and decision logic](FORENSICS.md#calibration-and-decision-logic) — understand what can influence an outcome.
- [Engineering decisions](ARCHITECTURE.md#engineering-decisions) — inspect storage, versioning, OCR and service boundaries.
- [Forensic laboratory](TESTING.md#forensic-laboratory) — reproduce a file analysis and inspect its evidence.
- [Regression atlas](TESTING.md#regression-atlas) — find focused tests for each detector.
