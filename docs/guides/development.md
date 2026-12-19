# Development and local setup

## Local setup

Use Node.js with npm, Python with venv and a running MySQL instance. Run each block from the repository root in a separate terminal.

**1. Python service** (PowerShell)

~~~powershell
cd AI
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

On Linux or macOS use .venv/bin/python. Check http://127.0.0.1:8000/docs and allow time for model initialization.

**2. API and database**

Create an empty MySQL database. Copy [backend/.env.example](../../backend/.env.example) to backend/.env only if missing. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. Use independent random JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values. Generate DOC_ENCRYPTION_KEY with the command below and retain it securely for existing files.

~~~sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
~~~

Configure the Cloudinary cloud name, API key and secret for storage. Set AI_SERVICE_URL to http://127.0.0.1:8000 and FRONTEND_URL to the Vite origin. Keep credentials out of Git and screenshots.

~~~sh
cd backend
npm ci
npm run migrate
npm run dev
~~~

For a disposable development database, inspect [the seed script](../../backend/src/database/seed.js) before running npm run seed from backend. Check MySQL connectivity if migration fails. Check storage credentials if uploads fail.

**3. Browser**

~~~sh
cd frontend
npm ci
npm run dev
~~~

Open the Vite URL, normally http://localhost:5173. Sign in and select an organization. Use synthetic data until access isolation, retention and export permissions have been verified.

## Verification

Run from the indicated directory. A passing unit suite alone cannot establish field accuracy.

| Directory | Command | Evidence |
|---|---|---|
| backend | npm test | [Registered Node suites](../../backend/tests/run_all.js) |
| backend | node --test tests/verificationPipeline.test.js | Pipeline behavior |
| AI | python -m pytest -q | Python regressions in the activated environment |
| frontend | npm run build | Production build |

### Focused regression checks

| Concern | Test source |
|---|---|
| Passport and visa parsing | [Passport](../../backend/tests/passportFormat.test.js) · [Visa](../../backend/tests/visaMrz.test.js) |
| OCR across pages | [Multipage OCR](../../AI/tests/test_document_ocr_multipage.py) |
| Semantic and optical evidence | [Semantic checks](../../backend/tests/semanticTampering.test.js) · [Outcomes](../../backend/tests/tamperingOutcome.test.js) |
| PDF revisions and images | [Structure](../../AI/tests/test_pdf_structure.py) · [PDF analysis](../../AI/tests/test_tampering_pdf.py) |
| Portrait changes | [Replacement fixtures](../../AI/tests/test_tampering_photo_replacement.py) |
| Challenge enforcement | [Backend challenge](../../backend/tests/livenessChallenge.test.js) · [Python gate](../../AI/tests/test_liveness_server_gate.py) |
| Risk and screening | [Risk](../../backend/tests/risk.test.js) · [Screening](../../backend/tests/screening.test.js) |

Run integration tests against a disposable database. They can seed accounts and upload synthetic files. Keep test credentials separate from any shared deployment.

## Troubleshooting

| Symptom | First check |
|---|---|
| Database connection refused | Confirm MySQL is running and the configured host, port and database match the environment. |
| Login succeeds but document requests fail | Verify membership and the active organization header. |
| First scan is slow | Check model download logs, readiness and whether the Python process restarts between requests. |
| Image upload fails | Check MIME type, upload limits, storage credentials and encryption key format. |
| Download fails after a configuration change | Check the key used for that file version before replacing any secrets. |
| Camera challenge unavailable | Check browser permissions and use localhost or a secure origin. |
| Summary differs from a case | Check filters, pagination, document version and whether screening has completed. |
