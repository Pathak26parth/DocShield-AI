# Code organization and versioning

[All guides](../README.md#technical-guides) · [Architecture](architecture.md) · [API](api.md) · [Privacy and storage](privacy.md)

## Engineering decisions

### Repository map

~~~text
DocShield-AI/
├── AI/
│   ├── app.py                    FastAPI application and startup resources
│   ├── api/                      Document, tampering and face routes
│   ├── core/                     Configuration and application middleware
│   ├── document_detection/       OCR, preprocessing and validation
│   ├── face/                     Detection, embeddings, liveness and comparison
│   ├── image_tampering/
│   │   ├── forensic/             File analysis, detector modules and region maps
│   │   ├── fusion/               Normalization, attribution and explanations
│   │   ├── calibration/          Versioned evidence policies
│   │   └── tools/                Benchmarking and evaluation utilities
│   └── tests/                    Regression fixtures and evaluation scripts
├── backend/
│   ├── src/
│   │   ├── controllers/          HTTP input and response handling
│   │   ├── database/             SQL schema, migration runner and seed data
│   │   ├── middleware/           Authentication and organization context
│   │   ├── repositories/         Parameterized persistence queries
│   │   ├── routes/               Endpoint definitions
│   │   └── services/             Screening, validation and storage logic
│   └── tests/                    Node unit and integration suites
├── frontend/
│   └── src/
│       ├── components/           Shared interface and scanner components
│       ├── context/              Session and application state
│       ├── lib/                  API clients, reporting and result helpers
│       ├── pages/                Officer and administrator views
│       └── types/                TypeScript response contracts
└── docs/                         Product screenshots, logo and forensic visuals
~~~

### Why the API keeps document versions

A re-upload can correct a poorly photographed page. It must still be possible to determine which bytes produced a finding. The [document service](../backend/src/services/document.service.js) creates a document and its initial version within a database transaction after storage succeeds.

A subsequent version receives its own identifier, filename, size, digest and storage metadata. When reviewing a historical finding, compare the version identifier before combining it with the active preview. A successful check on an earlier version cannot certify a replacement upload.
