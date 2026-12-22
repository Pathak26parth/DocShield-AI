# Running the test suites

[All guides](../README.md#technical-guides) · [Setup](setup.md) · [Forensic CLI](lab.md) · [Detector coverage](regressions.md) · [Evaluation](evaluation.md)

## Verification

Use an isolated test database. The pipeline integration suite runs the database seed script during setup. Run from the indicated directory. A passing unit suite alone cannot establish field accuracy.

| Directory | Command | Evidence |
|---|---|---|
| backend | npm test | [Registered Node suites](../backend/tests/run_all.js) |
| backend | node --test tests/verificationPipeline.test.js | Pipeline behavior |
| AI | python -m pytest -q | Python regressions in the activated environment |
| frontend | npm run build | Production build |

### Focused regression checks

| Concern | Test source |
|---|---|
| Role matrix &amp; 403/401 enforcement | [RBAC matrix](../backend/tests/rbac.test.js) · [Admin telemetry](../backend/tests/admin.test.js) |
| User lifecycle &amp; token revocation | [User management](../backend/tests/userManagement.test.js) |
| Review queue &amp; claim conflicts | [Review queue](../backend/tests/reviewQueue.test.js) |
| Local watchlist, CSV &amp; expiry | [Watchlist](../backend/tests/watchlist.test.js) |
| Append-only audit &amp; redaction | [Audit trail](../backend/tests/auditTrail.test.js) |
| Policy enforcement &amp; session timeout | [Policies](../backend/tests/policies.test.js) · [Biometric session](../backend/tests/biometricSession.test.js) |
| Passport and visa parsing | [Passport](../backend/tests/passportFormat.test.js) · [Visa](../backend/tests/visaMrz.test.js) |
| OCR across pages | [Multipage OCR](../AI/tests/test_document_ocr_multipage.py) |
| Semantic and optical evidence | [Semantic checks](../backend/tests/semanticTampering.test.js) · [Outcomes](../backend/tests/tamperingOutcome.test.js) |
| PDF revisions and images | [Structure](../AI/tests/test_pdf_structure.py) · [PDF analysis](../AI/tests/test_tampering_pdf.py) |
| Portrait changes | [Replacement fixtures](../AI/tests/test_tampering_photo_replacement.py) |
| Challenge enforcement | [Backend challenge](../backend/tests/livenessChallenge.test.js) · [Python gate](../AI/tests/test_liveness_server_gate.py) |
| Risk and screening | [Risk](../backend/tests/risk.test.js) · [Screening](../backend/tests/screening.test.js) |

Run integration tests against a disposable database. They can seed accounts and upload synthetic files. Keep test credentials separate from any shared deployment.
