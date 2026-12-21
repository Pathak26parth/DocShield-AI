# Local development

Run the three services against a disposable database and troubleshoot common demo issues. [Back to README](../README.md)

**Contents** · [Local setup](#local-setup) · [Python](#1-python-service) · [API and database](#2-api-and-database) · [Seed accounts](#seed-accounts) · [Browser](#3-browser) · [Troubleshooting](#troubleshooting)

## Local setup

Use Node.js with npm, Python with venv and a running MySQL instance. Start each service from the repository root in a separate terminal.

> **Use synthetic data and a disposable database.** [Express startup](../backend/src/server.js) runs migrations and the seed routine automatically outside production. Review the [seed script](../backend/src/database/seed.js) before you start the server.

### 1. Python service

**PowerShell**

~~~powershell
cd AI
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

**Linux or macOS**

~~~sh
cd AI
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
~~~

Check http://127.0.0.1:8000/docs and allow time for model initialization. The [OCR engine](../AI/document_detection/ocr/paddle_engine.py) tries PaddleOCR first. The [Python requirements](../AI/requirements.txt) include RapidOCR as a fallback. If neither loads, extraction returns empty text.

Before using the camera, follow the [Module 4 installation steps](module4.md#install-and-run) for the biometric models and the liveness readiness check.

### 2. API and database

Create an empty MySQL database. Copy [backend/.env.example](../backend/.env.example) to `backend/.env` only if missing. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`.

Use independent random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values. Generate `DOC_ENCRYPTION_KEY` with the command below and retain it securely for existing files.

~~~sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
~~~

Leave `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` empty for the local walkthrough. The [storage service](../backend/src/services/storage.service.js) keeps the files in memory until Express restarts. Set all three values for persistent cloud uploads.

Set `AI_SERVICE_URL` to `http://127.0.0.1:8000` and `FRONTEND_URL` to the Vite origin, normally `http://localhost:5173`. Keep credentials out of Git and screenshots.

~~~sh
cd backend
npm ci
npm run migrate
npm run dev
~~~

Check MySQL connectivity if migration fails. Check storage credentials if uploads fail.

#### Seed accounts

To seed manually, review the script first, then run `npm run seed` from `backend`. Seeding provisions one demo organization (`global-security`), 57 permissions and the four role-specific accounts below. The [seed script](../backend/src/database/seed.js) defines their credentials. Change them immediately outside local demos.

- **Admin** · <code>admin@docshield.ai</code> (<code>super_admin</code>)
- **Supervisor** · <code>supervisor@docshield.ai</code> (<code>supervisor</code>)
- **Officer** · <code>officer@docshield.ai</code> (<code>screening_officer</code>)
- **Auditor** · <code>auditor@docshield.ai</code> (<code>auditor</code>)

The same routine also sets up `admin@gmail.com` (Admin) and `demo@gmail.com` (Officer). Reseeding resets credentials for these two accounts.

### 3. Browser

~~~sh
cd frontend
npm ci
npm run dev
~~~

Open the Vite URL, normally http://localhost:5173. Sign in and select an organization. Use synthetic data until access isolation, retention and export permissions have been verified.

## Troubleshooting

| Symptom | First check |
|---|---|
| Database connection refused | Confirm MySQL is running and the configured host, port and database match the environment. |
| Login succeeds but document requests fail | Verify membership and the active organization header. |
| First scan is slow | Check model download logs, readiness and whether the Python process restarts between requests. |
| Image upload fails | Check MIME type, upload limits, storage credentials and encryption key format. |
| Download fails after a configuration change | Check the key used for that file version before replacing any secrets. |
| Camera opens in manual review | See [Module 4 setup and tests](module4.md). Camera checks start after consent. Follow the four prompts within 150 seconds. A timeout shows the task score and skips face comparison. |
| Camera challenge unavailable | Check AI service connectivity. For camera access, check browser permissions and use localhost or a secure origin. |
| Summary differs from a case | Check filters, pagination, document version and whether screening has completed. |
