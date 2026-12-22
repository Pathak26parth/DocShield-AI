# Screening walkthrough

[All guides](../README.md#technical-guides) · [Officer tools](workflows.md) · [Evidence dossier](dossier.md)

## The screening problem

A convincing identity document can contain a substituted portrait, a changed expiry date or a number copied from a genuine document. The opposite problem matters just as much. A genuine passport photographed through a reflective sleeve can look edited after messaging software compresses it.

DocShield separates three questions that call for different evidence.

| Question | What an officer can inspect | Example |
|---|---|---|
| Is the document internally consistent? | Printed values, dates, document type and machine-readable checks | The printed birth date and the encoded date disagree. |
| Does the image show signs of editing? | Local changes in texture, compression, text and boundaries | A rectangular region around the portrait differs from its surroundings. |
| Does the presenter match the identity? | Face comparison, capture quality and liveness | A portrait resembles the presenter but the challenge is incomplete. |

The officer needs a reason and a next action for each finding. A missing date calls for a better capture. Two clearly legible but contradictory dates call for a closer inspection of the original.

> **How to read this guide**
> The walkthrough and API reference follow repository code. Sections marked **Design** describe the extended P8 workflow and its acceptance criteria. The worked cases are illustrations. Performance claims require measured trials.

## Presentation outline

| Slide | Main point | Visual to use |
|---|---|---|
| 1 · Problem | One changed field can alter an identity decision. | Enlarge the birth date and MRZ on a fictional passport. |
| 2 · Capture | Document type determines which values to extract. | Scanner screenshot and the five document families. |
| 3 · Document checks | Compare independent representations of the same value. | Printed date beside its MRZ equivalent. |
| 4 · Forensics | Inspect where detectors agree and what could explain a false alarm. | [Six forensic maps](evidence.md) |
| 5 · Identity | Document validity, liveness and similarity answer different questions. | The request sequence and face challenge. |
| 6 · Decision | A poor capture needs another attempt. | The worked low-quality example. |
| 7 · Evidence | A single case and a collection of scans require different exports. | Dossier anatomy and Reports view. |
| 8 · Evaluation | Count missed edits, false alarms and inconclusive cases separately. | The evaluation protocol and measured results when available. |

## Demo

Use fictional identities and a disposable database. The screenshots were captured from the current build on 2026-12-19 using fictional data. Use live scan results for evaluation.

1. **Scanner** — Select a document type and upload a clear image. Check the name, number and dates against the original. For a passport, inspect the machine-readable zone (MRZ) and its check digits.
2. **Analysis** — Compare the printed fields with the extracted values. Inspect any flagged regions alongside the original. A compression boundary can also come from scanning or re-saving.
3. **Threats** — Inspect potential matches against the **local watchlist**. An officer should confirm identifiers before acting on a name match.
4. **Vault** — Open the stored document and its version history. Repeat with a blurred copy. If a required value cannot be read, request a new capture. Treat any green default on an unfinished record as unreliable.
5. **Reports** — Inspect the loaded records and export the summary. This view requests up to 100 documents. A per-document evidence and audit dossier answers a different question — what happened to one scan?

![Screening interface](./screenshots/04_screening_dashboard.png)

## Product gallery

The images below are repository screenshots captured from the current build on 2026-12-19. They illustrate navigation and layout using fictional demo records.

### Home

Introduce the screening problem and enter the application.

![Home](./screenshots/01_landing_hero.png)

### Screening capabilities

Explain how OCR, image analysis and face comparison contribute different evidence.

![Screening capabilities](./screenshots/02_security_engines.png)

### Interactive preview

Use the animation to introduce capture. Only an uploaded test file exercises the analysis services.

![Interactive preview](./screenshots/03_3d_enclave_sandbox.png)

### Intelligence

Discuss how patterns across cases could help an investigator. Use measured server logs for latency.

![Intelligence](./screenshots/06_intelligence_stack.png)

### Threats

Review the local watchlist and inspect the underlying identifiers.

![Threats](./screenshots/07_threat_matrix.png)

### Vault

Select an artifact, inspect its version and open extraction, tampering, face, risk or screening details.

![Vault](./screenshots/08_document_vault.png)

### Reports

Compare the scope of the summary export with a single-document dossier.

![Reports](./screenshots/05_compliance_reports.png)

### Admin overview

Summarize organization users, completed scans, pending review cases, local watchlist entries and recent audit events.

![Admin overview](./screenshots/09_admin_overview.png)

### Review queue

Filter flagged or inconclusive cases, claim or assign ownership and record mandatory supervisor decisions beside the system verdict.

![Review queue](./screenshots/10_review_queue.png)
