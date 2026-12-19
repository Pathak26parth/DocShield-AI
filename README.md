![DocShield AI screening workflow](docs/assets/screening.svg)

# DocShield AI

**P8 · AI-based identity and document screening**

DocShield is an officer-facing screening application that brings document capture, text extraction, consistency checks, image analysis and presenter verification into one review workflow. It helps reviewers see what was read, which checks raised questions and where to inspect the source document.

<p align="center">
  <strong>React · TypeScript · Express · MySQL · FastAPI · PaddleOCR · OpenCV</strong>
</p>

## How it works

```mermaid
flowchart LR
    A[Capture document] --> B[Extract fields]
    B --> C[Validate and compare]
    C --> D[Inspect image evidence]
    D --> E[Officer review]
    E -. optional .-> F[Presenter face and liveness checks]
```

The system supports passport, visa, national ID, driving licence and permit workflows. OCR, machine-readable-zone checks, validation rules, forensic signals, face comparison and liveness contribute different evidence. Findings are intended to guide review; an image signal or score alone does not prove fraud.

## What’s included

| Area | What it does |
|---|---|
| Document processing | Extracts fields from supported document families and checks values for consistency. |
| Image and PDF analysis | Surfaces file, visual and localized signals for an officer to inspect. |
| Identity checks | Provides face verification and active liveness paths when presenter input is supplied. |
| Case review | Organizes document versions, findings, screening results and reports. |

## Get started

The local application uses MySQL, a Python AI service, an Express API and a React/Vite frontend. Configure the database and environment, start the AI service, then start the API and frontend. The [development guide](docs/guides/development.md) has prerequisites, commands, environment setup and verification steps.

## Installation videos

Choose the video for your operating system. Tutorials may show older installer screens or version numbers; download current releases from the official sites and use the [development guide](docs/guides/development.md) for DocShield-specific setup.

| Tool | Windows | macOS | Ubuntu/Linux |
|---|---|---|---|
| Python | [Windows and macOS](https://www.youtube.com/watch?v=LCSBEQa4sek) | [Windows and macOS](https://www.youtube.com/watch?v=LCSBEQa4sek) | [Ubuntu](https://www.youtube.com/watch?v=Br2xt6B57SA) |
| Node.js | [Windows 11](https://www.youtube.com/watch?v=y8ZuYjXuqbs) | [macOS with Homebrew](https://www.youtube.com/watch?v=7gBw-4471YM) | [Linux, macOS or WSL](https://www.youtube.com/watch?v=vrKSEMpOwYg) |
| MySQL Community Server | [Windows 10/11](https://www.youtube.com/watch?v=0lrhroxONNU) | [macOS](https://www.youtube.com/watch?v=rKisWbiCBDI) | [Ubuntu](https://www.youtube.com/watch?v=3PKm03KXsHw) |

Official downloads: [Python](https://www.python.org/downloads/) · [Node.js](https://nodejs.org/en/download/) · [MySQL Community Server](https://dev.mysql.com/downloads/mysql/).

## Product preview

![DocShield screening dashboard](docs/screenshots/04_screening_dashboard.png)

## Documentation

| If you want to… | Read |
|---|---|
| Understand the use case and walk through the interface | [Product and demo guide](docs/guides/product-demo.md) |
| Learn how forensic signals, regions and decisions are interpreted | [Forensic evidence guide](docs/guides/forensic-evidence.md) |
| Follow identity checks and officer review workflows | [Identity and workflows guide](docs/guides/identity-workflows.md) |
| Explore services, request flow, API, data and privacy | [Engineering reference](docs/guides/engineering-reference.md) |
| Set up the project and run focused checks | [Development guide](docs/guides/development.md) |
| Reproduce forensic analysis and find detector regressions | [Forensic lab guide](docs/guides/forensic-lab.md) |
| Plan repeatable accuracy, liveness and latency evaluations | [Evaluation guide](docs/guides/evaluation.md) |
| Work specifically on the Python AI service | [AI module README](AI/README.md) |

Current implementation notes and measured limits are documented in the [feature status](AI/docs/feature_status.md), [tampering accuracy status](AI/docs/tampering_accuracy_status.md) and [benchmark triage report](AI/docs/triage_report.md).

## Repository layout

| Path | Contents |
|---|---|
| `frontend/` | React and TypeScript application |
| `backend/` | Express API, persistence and screening services |
| `AI/` | FastAPI service, OCR, face checks and image forensics |
| `docs/` | Product visuals and in-depth guides |

DocShield is a prototype and evaluation project. Use synthetic documents for demos, and consult the evaluation and status documents before making performance or production-readiness claims.
