// tests/watchlist.test.js
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { documentValidationService } from '../src/services/validation/documentValidation.service.js';

describe('Step 4: Local Watchlist CRUD, CSV Import, DOB/Expiry Matching & Audit', () => {
  let app;
  let server;
  let baseUrl;
  let supervisorToken;
  let officerToken;
  let defaultOrgId;
  let createdWatchlistId;
  const cleanupIds = [];

  before(async () => {
    await seedDatabase();
    app = createApp();
    server = app.listen(0);
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    const supRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'supervisor@docshield.ai', password: 'SupervisorPassword123!' }),
    });
    supervisorToken = (await supRes.json()).data.tokens.accessToken;

    const officerRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'officer@docshield.ai', password: 'OfficerPassword123!' }),
    });
    officerToken = (await officerRes.json()).data.tokens.accessToken;

    const orgsRes = await fetch(`${baseUrl}/organizations`, {
      headers: { Authorization: `Bearer ${supervisorToken}` },
    });
    defaultOrgId = (await orgsRes.json()).data.organizations[0].id;
  });

  after(async () => {
    for (const id of cleanupIds) {
      await db.execute('DELETE FROM watchlists WHERE id = ?;', [id]).catch(() => {});
    }
    if (server) await new Promise((res) => server.close(res));
    await db.close();
  });

  test('creates, lists, edits, and matches by doc# and name+DOB with local watchlist source', async () => {
    const res = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisorToken}`,
        'x-organization-id': defaultOrgId,
      },
      body: JSON.stringify({
        documentNumber: 'TST998822',
        fullName: 'Viktor Dragunov',
        dateOfBirth: '1985-07-12',
        nationality: 'RUS',
        reason: 'LOCAL_FRAUD_ALERT',
        riskLevel: 'CRITICAL',
      }),
    });

    assert.equal(res.status, 201);
    const created = (await res.json()).data;
    assert.equal(created.document_number, 'TST998822');
    assert.equal(created.source, 'local watchlist');
    createdWatchlistId = created.id;
    cleanupIds.push(createdWatchlistId);

    // Edit entry
    const patchRes = await fetch(`${baseUrl}/watchlists/${createdWatchlistId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisorToken}`,
        'x-organization-id': defaultOrgId,
      },
      body: JSON.stringify({ reason: 'UPDATED_LOCAL_ALERT', riskLevel: 'HIGH' }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).data.reason, 'UPDATED_LOCAL_ALERT');

    // Match by document number
    const byDoc = await documentValidationService.validateDocument(
      { passport_number: 'TST998822', name: 'Other Name', date_of_birth: '1999-01-01', nationality: 'RUS', date_of_expiry: '2030-01-01', gender: 'M' },
      'PASSPORT',
      defaultOrgId
    );
    assert.equal(byDoc.checks.watchlistCheck.status, 'HIT_DETECTED');
    assert.equal(byDoc.checks.watchlistCheck.source, 'local watchlist');

    // Match by fullName + dateOfBirth even with a different document number
    const byNameDob = await documentValidationService.validateDocument(
      { passport_number: 'OTHER1234', fullName: 'Viktor Dragunov', dateOfBirth: '1985-07-12', nationality: 'RUS', date_of_expiry: '2030-01-01', gender: 'M' },
      'PASSPORT',
      defaultOrgId
    );
    assert.equal(byNameDob.checks.watchlistCheck.status, 'HIT_DETECTED');
    assert.equal(byNameDob.checks.watchlistCheck.matches[0].source, 'local watchlist');
  });

  test('expired entries do not match and CSV import reports per-row errors', async () => {
    // Expired entry should not trigger a hit
    const expRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisorToken}`,
        'x-organization-id': defaultOrgId,
      },
      body: JSON.stringify({
        documentNumber: 'EXP112233',
        fullName: 'Expired Subject',
        dateOfBirth: '1980-01-01',
        reason: 'EXPIRED_ALERT',
        riskLevel: 'HIGH',
        expiresAt: '2020-01-01T00:00:00.000Z',
      }),
    });
    assert.equal(expRes.status, 201);
    cleanupIds.push((await expRes.json()).data.id);

    const expCheck = await documentValidationService.validateDocument(
      { passport_number: 'EXP112233', name: 'Expired Subject', date_of_birth: '1980-01-01', nationality: 'USA', date_of_expiry: '2030-01-01', gender: 'M' },
      'PASSPORT',
      defaultOrgId
    );
    assert.equal(expCheck.checks.watchlistCheck.status, 'CLEAR');

    // CSV import with 1 valid row and 2 invalid rows
    const csvText = [
      'documentNumber,fullName,dateOfBirth,nationality,reason,riskLevel,expiresAt',
      'CSV100001,Alice Import,1992-03-15,GBR,STOLEN_PASSPORT_ALERT,HIGH,2030-01-01',
      'X,Bad Doc Number,1992-03-15,GBR,STOLEN_PASSPORT_ALERT,HIGH,',
      'CSV100002,Bad Date,not-a-date,GBR,STOLEN_PASSPORT_ALERT,CRITICAL,',
    ].join('\n');

    const importRes = await fetch(`${baseUrl}/watchlists/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supervisorToken}`,
        'x-organization-id': defaultOrgId,
      },
      body: JSON.stringify({ csvText }),
    });
    assert.equal(importRes.status, 200);
    const report = (await importRes.json()).data;
    assert.equal(report.totalRows, 3);
    assert.equal(report.importedCount, 1);
    assert.equal(report.skippedCount, 2);
    assert.equal(report.errors.length, 2);
    assert.equal(report.errors[0].row, 3);
    assert.equal(report.errors[1].row, 4);
    cleanupIds.push(...report.createdIds);
  });

  test('deactivates watchlist record, audits changes, and enforces RBAC', async () => {
    const delRes = await fetch(`${baseUrl}/watchlists/${createdWatchlistId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${supervisorToken}`,
        'x-organization-id': defaultOrgId,
      },
    });
    assert.equal(delRes.status, 200);

    const audits = await db.query(
      'SELECT action, actor_user_id FROM audit_logs WHERE resource_id = ?;',
      [createdWatchlistId]
    );
    const actions = audits.map((a) => a.action);
    assert.ok(actions.includes('WATCHLIST_ENTRY_CREATED'));
    assert.ok(actions.includes('WATCHLIST_ENTRY_UPDATED'));
    assert.ok(actions.includes('WATCHLIST_ENTRY_DELETED'));
    assert.ok(audits.every((a) => a.actor_user_id !== null));

    const officerRes = await fetch(`${baseUrl}/watchlists`, {
      headers: { Authorization: `Bearer ${officerToken}`, 'x-organization-id': defaultOrgId },
    });
    assert.equal(officerRes.status, 403);

    const unauthRes = await fetch(`${baseUrl}/watchlists`, {
      headers: { 'x-organization-id': defaultOrgId },
    });
    assert.equal(unauthRes.status, 401);
  });
});
