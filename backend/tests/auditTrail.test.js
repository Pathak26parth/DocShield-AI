import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { auditService } from '../src/services/audit.service.js';
import { userRepository } from '../src/repositories/user.repository.js';

describe('Step 5: Append-Only Audit Trail, Filters, CSV Export & Redaction', () => {
  let app;
  let server;
  let baseUrl;
  let adminToken;
  let auditorToken;
  let officerToken;
  let officerId;
  let orgId;
  let docId;

  async function login(email, password) {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).data.tokens.accessToken;
  }

  before(async () => {
    await seedDatabase();
    app = createApp();
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

    adminToken = await login('admin@docshield.ai', 'AdminPassword123!');
    auditorToken = await login('auditor@docshield.ai', 'AuditorPassword123!');
    officerToken = await login('officer@docshield.ai', 'OfficerPassword123!');
    officerId = (await userRepository.findByEmail('officer@docshield.ai')).id;

    const orgRes = await fetch(`${baseUrl}/organizations`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const orgList = (await orgRes.json()).data.organizations;
    orgId = (orgList.find((o) => o.slug === 'global-security') || orgList[0]).id;

    docId = crypto.randomUUID();
    await db.execute(
      `INSERT INTO documents (id, organization_id, uploaded_by, name, original_filename, mime_type, file_size, storage_key, document_type, status)
       VALUES (?, ?, ?, 'Audit View Doc', 'audit.jpg', 'image/jpeg', 512, 'local/audit', 'PASSPORT', 'ACTIVE');`,
      [docId, orgId, officerId]
    );
  });

  after(async () => {
    if (docId) await db.execute('DELETE FROM documents WHERE id = ?;', [docId]).catch(() => {});
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch {}
  });

  test('scrubs images, selfies, face crops, and document text from audit metadata', async () => {
    const marker = `scrub-test-${Date.now()}`;
    await auditService.log({
      actorUserId: officerId,
      action: 'DOCUMENT_VIEWED',
      resourceType: 'document',
      resourceId: marker,
      metadata: {
        documentId: marker,
        imageBase64: 'data:image/jpeg;base64,SECRET',
        selfie: 'base64selfie',
        faceCrop: 'base64crop',
        documentText: 'PRIVATE OCR TEXT',
        portrait: 'data:image/png;base64,ABC',
      },
    });

    const row = await db.queryOne('SELECT metadata FROM audit_logs WHERE resource_id = ?;', [marker]);
    assert.ok(row);
    const meta = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata;
    assert.equal(meta.documentId, marker);
    assert.equal(meta.imageBase64, undefined);
    assert.equal(meta.selfie, undefined);
    assert.equal(meta.faceCrop, undefined);
    assert.equal(meta.documentText, undefined);
    assert.equal(meta.portrait, undefined);
    await db.execute('DELETE FROM audit_logs WHERE resource_id = ?;', [marker]);
  });

  test('logs DOCUMENT_VIEWED, supports filters/pagination, and audits CSV export', async () => {
    // Officer views own document -> logs DOCUMENT_VIEWED
    const viewRes = await fetch(`${baseUrl}/documents/${docId}`, {
      headers: { Authorization: `Bearer ${officerToken}`, 'x-organization-id': orgId },
    });
    assert.equal(viewRes.status, 200);

    // Filter by actorUserId, action, and date range
    const today = new Date().toISOString().slice(0, 10);
    const listRes = await fetch(
      `${baseUrl}/audit-logs?actorUserId=${officerId}&action=DOCUMENT_VIEWED&startDate=${today}&endDate=${today}&page=1&limit=10`,
      { headers: { Authorization: `Bearer ${auditorToken}` } }
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.ok(listBody.data.some((l) => l.resource_id === docId && l.action === 'DOCUMENT_VIEWED'));

    // Export CSV as Auditor -> 200 and creates AUDIT_EXPORTED row
    const exportRes = await fetch(`${baseUrl}/audit-logs/export?action=DOCUMENT_VIEWED`, {
      headers: { Authorization: `Bearer ${auditorToken}` },
    });
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.headers.get('content-type') || '', /text\/csv/);
    const csv = await exportRes.text();
    assert.ok(csv.includes('DOCUMENT_VIEWED'));
    assert.ok(csv.includes(docId));

    const exportAudit = await db.queryOne(
      "SELECT action FROM audit_logs WHERE action = 'AUDIT_EXPORTED' ORDER BY created_at DESC LIMIT 1;"
    );
    assert.ok(exportAudit);

    // Officer cannot list or export audit logs (403)
    const officerExport = await fetch(`${baseUrl}/audit-logs/export`, {
      headers: { Authorization: `Bearer ${officerToken}` },
    });
    assert.equal(officerExport.status, 403);
  });
});
