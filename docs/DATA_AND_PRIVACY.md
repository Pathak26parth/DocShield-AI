# Data and privacy

Use the migration map to locate records and check what data each workflow handles. [Back to README](../README.md)

**Contents** · [Database map](#database-map) · [Core tables](#core-table-relationships) · [Handling sensitive data](#handling-sensitive-data)

## Database map

The [SQL migrations](../backend/src/database/migrations) describe the application records. Use the migration runner so dependent tables exist before inserts.

| Migration group | Records | Purpose |
|---|---|---|
| 001–008 | Users, roles, permissions, tokens and audit logs | Sessions and accountability |
| 009–011 | Organizations, members and invitations | Membership context |
| 012–015 | Documents, versions, processing status and jobs | Upload lifecycle |
| 016–019 | Extractions, analyses, findings and indicators | Source evidence |
| 020–024 | Tampering, face checks, risk, screening and watchlists | Decision inputs |
| 025–031 | Timestamps, skipped states, encryption metadata, lookup indexes and liveness statuses | Version handling and retrieval |
| 032–034 | Review queue cases/events, watchlist DOB/expiry/source, policies and session activity | Admin governance and enforced settings |

### Core table relationships

Each line follows a declared foreign key. The diagrams focus on the paths from access control to recorded evidence. Repeated document and organization keys are omitted from the evidence branches for readability.

#### Membership and permissions

~~~mermaid
erDiagram
    users ||--o{ user_roles : holds
    roles ||--o{ user_roles : grants
    roles ||--o{ role_permissions : includes
    permissions ||--o{ role_permissions : grants
    users ||--o{ organizations : creates
    users ||--o{ organization_members : joins
    organizations ||--o{ organization_members : includes
    roles ||--o{ organization_members : authorizes
~~~

#### Documents and analysis

~~~mermaid
erDiagram
    organizations ||--o{ documents : owns
    users ||--o{ documents : uploads
    documents ||--o{ document_versions : contains
    users ||--o{ document_versions : uploads
    document_versions ||--o{ document_processing_jobs : tracks
    document_versions ||--o{ document_extractions : yields
    document_versions ||--o{ document_analyses : receives
    document_analyses ||--o{ analysis_findings : records
    document_analyses ||--o{ analysis_risk_indicators : records
~~~

#### Screening and review

~~~mermaid
erDiagram
    direction LR
    document_versions ||--o{ tampering_analyses : receives
    tampering_analyses ||--o{ tampering_indicators : reports
    document_versions ||--o{ face_verifications : has
    document_versions ||--o{ document_risk_scores : has
    document_versions ||--o{ document_screenings : has
    document_screenings ||--o{ screening_factors : includes
    organizations ||--o{ review_cases : manages
    documents ||--o{ review_cases : has
    document_versions ||--o{ review_cases : identifies
    review_cases ||--o{ review_case_events : records
~~~

[Migration 032](../backend/src/database/migrations/032_create_review_queue.sql) limits each document and version pair to one case. The nullable `review_cases.screening_id` points to a screening by convention. The migration does not declare a foreign key for it. The same distinction applies to `watchlists.organization_id` and `audit_logs.actor_user_id`.

## Handling sensitive data

- **Audit log privacy.** Audit entries store actor ID, action, resource type and ID, timestamp, IP and user-agent details, sanitized policy changes (old and new values) and status metadata. The [audit serializer](../backend/src/services/audit.service.js) recursively filters known keys and redacts binary data and media URLs up to its depth limit. Keep raw images, selfies, video frames, face crops, portraits, extracted OCR or document text, passwords and raw access or refresh tokens out of audit events at the source.
- Keep file encryption keys separate from database backups. Losing the key can make stored versions unreadable.
- Use fictional documents for demos. Review exported files for identifiers before sharing screenshots.
- Enforce account and organization access on the server for lists, counts, previews and downloads.
- Keep live selfies, video frames and face crops out of persistent metadata and logs. Remove temporary files even on failure.
- Treat embeddings as sensitive data. Require explicit retention and deletion controls before any gallery enrollment under the [linked identity design](IDENTITY_AND_WORKFLOWS.md#design-for-linked-identities).
