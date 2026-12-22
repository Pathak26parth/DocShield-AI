# Running DocShield locally

[All guides](../README.md#technical-guides) · [Forensic CLI](lab.md) · [Tests](testing.md) · [Detector coverage](regressions.md) · [Evaluation](evaluation.md)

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

Create an empty MySQL database. Copy [backend/.env.example](../backend/.env.example) to backend/.env only if missing. Set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. Use independent random JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values. Generate DOC_ENCRYPTION_KEY with the command below and retain it securely for existing files.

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

For a disposable development database, inspect [the seed script](../backend/src/database/seed.js) before running <code>npm run seed</code> from <code>backend</code>. Seeding provisions one demo organization (<code>global-security</code>) with 57 permissions and 4 demo role accounts (credentials are defined in [the seed script](../backend/src/database/seed.js) and are for disposable local demos only):

- **Admin**: <code>admin@docshield.ai</code> (<code>super_admin</code>)
- **Supervisor**: <code>supervisor@docshield.ai</code> (<code>supervisor</code>)
- **Officer**: <code>officer@docshield.ai</code> (<code>screening_officer</code>)
- **Auditor**: <code>auditor@docshield.ai</code> (<code>auditor</code>)

Check MySQL connectivity if migration fails. Check storage credentials if uploads fail.

**3. Browser**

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
| Camera opens in manual review | See [Module 4 setup and tests](./module4.md). Camera checks start after consent. Follow the four prompts within 150 seconds. A timeout shows the task score and skips face comparison. |
| Camera challenge unavailable | Check AI service connectivity. For camera access, check browser permissions and use localhost or a secure origin. |
| Summary differs from a case | Check filters, pagination, document version and whether screening has completed. |
