import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { userRepository } from '../src/repositories/user.repository.js';

describe('Step 3: Review Queue, Claim Conflicts, Mandatory Note & Verdict Preservation', () => {
  let app;
  let server;
  let baseUrl;
  let adminToken;
  let supervisor1Token;
  let supervisor2Token;
  let supervisor2Id;
  let officerToken;
  let auditorToken;
  let orgId;
  let docId;
  let versionId;
  let screeningId;
  let caseId;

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
    supervisor1Token = await login('supervisor@docshield.ai', 'SupervisorPassword123!');
    officerToken = await login('officer@docshield.ai', 'OfficerPassword123!');
    auditorToken = await login('auditor@docshield.ai', 'AuditorPassword123!');

    const orgRes = await fetch(`${baseUrl}/organizations`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const orgList = (await orgRes.json()).data.organizations;
    orgId = (orgList.find((o) => o.slug === 'global-security') || orgList[0]).id;

    // Create a second supervisor to test claim conflicts
    const sup2Email = `sup2.${Date.now()}@docshield.ai`;
    const createSup2 = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Supervisor Two',
        email: sup2Email,
        password: 'Password123!',
        roles: ['supervisor'],
      }),
    });
    assert.equal(createSup2.status, 201);
    supervisor2Id = (await createSup2.json()).data.user.id;
    supervisor2Token = await login(sup2Email, 'Password123!');

    // Insert a REVIEW_REQUIRED document + version + screening fixture
    const officerUser = await userRepository.findByEmail('officer@docshield.ai');
    docId = crypto.randomUUID();
    versionId = crypto.randomUUID();
    screeningId = crypto.randomUUID();

    await db.execute(
      `INSERT INTO documents (id, organization_id, uploaded_by, name, original_filename, mime_type, file_size, storage_key, document_type, status)
       VALUES (?, ?, ?, 'Border Review Passport', 'passport.jpg', 'image/jpeg', 1024, 'local/test', 'PASSPORT', 'ACTIVE');`,
      [docId, orgId, officerUser.id]
    );
    await db.execute(
      `INSERT INTO document_versions (id, document_id, version_number, storage_key, original_filename, mime_type, file_size, checksum, uploaded_by)
       VALUES (?, ?, 1, 'local/test', 'passport.jpg', 'image/jpeg', 1024, 'deadbeef', ?);`,
      [versionId, docId, officerUser.id]
    );
    await db.execute(
      `INSERT INTO document_screenings (id, document_id, version_id, organization_id, status, overall_risk_score, overall_risk_level, verdict, summary, recommendations, metadata)
       VALUES (?, ?, ?, ?, 'COMPLETED', 35, 'MEDIUM', 'REVIEW_REQUIRED', 'Tampering inconclusive', '["Manual review"]', ?);`,
      [screeningId, docId, versionId, orgId, JSON.stringify({ tamperingOutcome: 'SUSPICIOUS' })]
    );
  });

  after(async () => {
    if (docId) await db.execute('DELETE FROM documents WHERE id = ?;', [docId]).catch(() => {});
    if (supervisor2Id) await db.execute('DELETE FROM users WHERE id = ?;', [supervisor2Id]).catch(() => {});
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch {}
  });

  test('lists review queue with counts, oldest waiting case, filters, and RBAC checks', async () => {
    // Officer gets 403
    const officerRes = await fetch(`${baseUrl}/admin/review-queue`, {
      headers: { Authorization: `Bearer ${officerToken}`, 'x-organization-id': orgId },
    });
    assert.equal(officerRes.status, 403);

    // Auditor can read
    const audRes = await fetch(`${baseUrl}/admin/review-queue?documentType=PASSPORT`, {
      headers: { Authorization: `Bearer ${auditorToken}`, 'x-organization-id': orgId },
    });
    assert.equal(audRes.status, 200);

    // Supervisor sees synced case, counts, and oldestWaitingCase
    const supRes = await fetch(`${baseUrl}/admin/review-queue?status=OPEN&assignee=unassigned&limit=100`, {
      headers: { Authorization: `Bearer ${supervisor1Token}`, 'x-organization-id': orgId },
    });
    assert.equal(supRes.status, 200);
    const body = await supRes.json();
    let found = body.data.cases.find((c) => c.document_id === docId);
    for (let p = 2; !found && p <= (body.data.totalPages || 1); p++) {
      const pageRes = await fetch(`${baseUrl}/admin/review-queue?status=OPEN&assignee=unassigned&limit=100&page=${p}`, {
        headers: { Authorization: `Bearer ${supervisor1Token}`, 'x-organization-id': orgId },
      });
      const pageBody = await pageRes.json();
      found = pageBody.data.cases.find((c) => c.document_id === docId);
    }
    assert.ok(found, 'Expected fixture scan to appear in review queue');
    assert.equal(found.system_verdict, 'REVIEW_REQUIRED');
    assert.ok(body.data.counts.OPEN >= 1);
    assert.ok(body.data.oldestWaitingCase);
    caseId = found.id;
  });

  test('prevents two supervisors from claiming the same case (409 conflict)', async () => {
    const claim1 = await fetch(`${baseUrl}/admin/review-queue/${caseId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${supervisor1Token}`, 'x-organization-id': orgId },
    });
    assert.equal(claim1.status, 200);
    assert.equal((await claim1.json()).data.reviewCase.queue_status, 'CLAIMED');

    // Second supervisor tries to claim same case -> 409
    const claim2 = await fetch(`${baseUrl}/admin/review-queue/${caseId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${supervisor2Token}`, 'x-organization-id': orgId },
    });
    assert.equal(claim2.status, 409);
    assert.equal((await claim2.json()).error.code, 'REVIEW_CLAIM_CONFLICT');

    // Auditor cannot claim -> 403
    const claimAud = await fetch(`${baseUrl}/admin/review-queue/${caseId}/claim`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'x-organization-id': orgId },
    });
    assert.equal(claimAud.status, 403);
  });

  test('enforces mandatory note and preserves system verdict on resolution', async () => {
    // Missing / empty note -> 400
    const missingNote = await fetch(`${baseUrl}/admin/review-queue/${caseId}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisor1Token}`,
        'x-organization-id': orgId,
      },
      body: JSON.stringify({ decision: 'APPROVE', note: '  ' }),
    });
    assert.equal(missingNote.status, 400);

    // Auditor cannot resolve -> 403
    const audResolve = await fetch(`${baseUrl}/admin/review-queue/${caseId}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auditorToken}`,
        'x-organization-id': orgId,
      },
      body: JSON.stringify({ decision: 'APPROVE', note: 'Auditor should be blocked' }),
    });
    assert.equal(audResolve.status, 403);

    // Valid resolve by supervisor -> 200, keeps system_verdict = REVIEW_REQUIRED
    const resolveRes = await fetch(`${baseUrl}/admin/review-queue/${caseId}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisor1Token}`,
        'x-organization-id': orgId,
      },
      body: JSON.stringify({ decision: 'APPROVE', note: 'Physical security features verified in person.' }),
    });
    assert.equal(resolveRes.status, 200);
    const resolved = (await resolveRes.json()).data.reviewCase;
    assert.equal(resolved.officer_decision, 'APPROVE');
    assert.equal(resolved.queue_status, 'APPROVED');
    assert.equal(resolved.system_verdict, 'REVIEW_REQUIRED');

    // System screening verdict in document_screenings remains untouched
    const screeningRow = await db.queryOne('SELECT verdict FROM document_screenings WHERE id = ?;', [screeningId]);
    assert.equal(screeningRow.verdict, 'REVIEW_REQUIRED');

    // Case detail includes full evidence and history
    const detailRes = await fetch(`${baseUrl}/admin/review-queue/${caseId}`, {
      headers: { Authorization: `Bearer ${supervisor1Token}`, 'x-organization-id': orgId },
    });
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()).data;
    assert.ok(detail.history.some((e) => e.event_type === 'CLAIMED'));
    assert.ok(detail.history.some((e) => e.event_type === 'RESOLVED' && e.decision === 'APPROVE'));

    // Audit rows written without raw text/images
    const audits = await db.query('SELECT action, metadata FROM audit_logs WHERE resource_id = ?;', [caseId]);
    const actions = audits.map((a) => a.action);
    assert.ok(actions.includes('REVIEW_CASE_CLAIMED'));
    assert.ok(actions.includes('REVIEW_CASE_RESOLVED'));
  });
});
