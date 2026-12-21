# API reference

Look up document and administration routes, role requirements and internal analysis endpoints. [Back to README](../README.md)

**Contents** · [Document operations](#document-operations) · [Admin panel routes](#admin-panel-routes) · [AI service](#ai-service)

Use the Express prefix <code>/api/v1</code>. Sign in through the auth routes. Supply a bearer access token and the authorized organization in <code>x-organization-id</code>. For uploads send multipart form data with the file, name and documentType. Keep tokens and file contents out of logs.

## Document operations

The [document controller](../backend/src/controllers/document.controller.js) limits ordinary reads to the uploader. The `documents:read_all` permission extends reads across the organization. Writes on an existing document, including a review request, require ownership even for roles with broader read access. The route checks `screening:run` for review requests, without a separate `documents:read` permission check.

The handler names below link the [Express route definitions](../backend/src/routes/document.routes.js) to the [controllers](../backend/src/controllers). Express issues the guided liveness challenge and accepts the camera samples.

| Method | Relative path | Handler |
|---|---|---|
| POST | <code>/documents/</code> | uploadDocument |
| GET | <code>/documents/</code> | listDocuments |
| GET | <code>/documents/:id</code> | getDocumentById |
| GET | <code>/documents/:id/download</code> | downloadDocument |
| GET | <code>/documents/:id/preview</code> | previewDocument |
| PATCH | <code>/documents/:id</code> | updateMetadata |
| DELETE | <code>/documents/:id</code> | deleteDocument |
| POST | <code>/documents/:id/versions</code> | uploadNewVersion |
| GET | <code>/documents/:id/versions</code> | listVersions |
| GET | <code>/documents/:id/versions/:versionNumber/download</code> | downloadVersion |
| POST | <code>/documents/:id/process</code> | triggerProcessing |
| GET | <code>/documents/:id/processing-status</code> | getProcessingStatus |
| GET | <code>/documents/:id/extraction</code> | getExtraction |
| POST | <code>/documents/:id/analysis/run</code> | runAnalysis |
| GET | <code>/documents/:id/analysis</code> | getLatestAnalysis |
| GET | <code>/documents/:id/findings</code> | getFindings |
| GET | <code>/documents/:id/risk-indicators</code> | getRiskIndicators |
| POST | <code>/documents/:id/tampering/analyze</code> | runTamperingAnalysis |
| GET | <code>/documents/:id/tampering</code> | getTamperingAnalysis |
| POST | <code>/documents/:id/face-verification/liveness-challenge</code> | createLivenessChallenge |
| POST | <code>/documents/:id/face-verification/live-frame</code> | sample |
| POST | <code>/documents/:id/face-verification/cancel</code> | cancel |
| POST | <code>/documents/:id/face-verification</code> | runFaceVerification |
| GET | <code>/documents/:id/face-verification</code> | getFaceVerification |
| POST | <code>/documents/:id/risk/calculate</code> | calculateRisk |
| GET | <code>/documents/:id/risk</code> | getRiskScore |
| POST | <code>/documents/:id/screening/run</code> | runScreening |
| GET | <code>/documents/:id/screening</code> | getScreening |
| POST | <code>/documents/:id/verify-pipeline</code> | runVerificationPipeline |

## Admin panel routes

Admin and governance routes under <code>/api/v1</code> enforce JWT authentication and route-level permissions via <code>requirePermission</code>.

| Method | Relative path | Minimum role(s) | Permission |
|---|---|---|---|
| POST | <code>/documents/:id/request-review</code> | Officer, Supervisor, Admin | <code>screening:run</code> and document ownership |
| GET | <code>/admin/review-queue</code> | Supervisor, Auditor, Admin | <code>review_queue:read</code> |
| GET | <code>/admin/review-queue/:caseId</code> | Supervisor, Auditor, Admin | <code>review_queue:read</code> |
| POST | <code>/admin/review-queue/:caseId/claim</code> | Supervisor, Admin | <code>review_queue:claim</code> |
| POST | <code>/admin/review-queue/:caseId/assign</code> | Supervisor, Admin | <code>review_queue:claim</code> |
| POST | <code>/admin/review-queue/:caseId/resolve</code> | Supervisor, Admin | <code>review_queue:resolve</code> |
| GET | <code>/watchlists</code> | Supervisor, Auditor, Admin | <code>watchlist:read</code> |
| POST | <code>/watchlists</code> | Supervisor, Admin | <code>watchlist:create</code> |
| PATCH | <code>/watchlists/:id</code> | Supervisor, Admin | <code>watchlist:update</code> |
| POST | <code>/watchlists/import</code> | Supervisor, Admin | <code>watchlist:import</code> |
| DELETE | <code>/watchlists/:id</code> | Supervisor, Admin | <code>watchlist:delete</code> |
| GET | <code>/audit-logs</code> | Auditor, Admin | <code>audit_logs:read</code> |
| GET | <code>/audit-logs/export</code> | Auditor, Admin | <code>audit_logs:export</code> |
| GET | <code>/users</code>, <code>/users/:id</code> | Admin | <code>users:read</code> |
| GET | <code>/users/roles</code> | Admin | <code>roles:read</code> |
| POST | <code>/users/invite</code>, <code>/users</code> | Admin | <code>users:create</code> |
| PATCH | <code>/users/:id</code> | Admin | <code>users:update</code> |
| POST | <code>/users/:id/revoke-sessions</code> | Admin | <code>users:update</code> |
| GET | <code>/admin/overview</code> | Supervisor, Admin | <code>admin:overview</code> |
| GET | <code>/admin/telemetry</code> | Admin | <code>system_status:read</code> |
| GET | <code>/admin/policies</code> | Admin | <code>policies:read</code> |
| PUT | <code>/admin/policies</code> | Admin | <code>policies:update</code> |

## AI service

| Method | Path | Purpose |
|---|---|---|
| GET | /health | Check the running process |
| GET | /ready | Inspect service readiness |
| GET | /api/v1/document/document-types | Discover supported document types |
| POST | /api/v1/document/screen-document | Run document processing |
| GET | /api/v1/tampering/health | Check the forensic module |
| POST | /api/v1/tampering/analyze | Inspect image or PDF evidence |
| POST | /api/v1/face/detect | Locate faces |
| POST | /api/v1/face/verify | Compare faces |
| POST | /api/v1/face/liveness/challenge | Verify a video against a server-issued challenge |
| POST | /api/v1/face/liveness | Evaluate liveness |
| GET | /api/v1/face/liveness/readiness | Check biometric readiness |
| POST | /api/v1/face/quality | Assess a face sample |
| POST | /api/v1/face/session | Evaluate a biometric session |
| POST | /api/v1/face/guided | Sample, finish or cancel a guided attempt |

See [document](../AI/api/document.py), [face](../AI/api/face.py) and [tampering](../AI/api/tampering.py) for request schemas. Keep the analysis service behind the application boundary.
