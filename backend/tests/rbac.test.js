import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { requirePermission, requireRole } from '../src/middleware/auth.middleware.js';

describe('Step 1: Roles & Permission Matrix Enforcement', () => {
  let app;
  let server;
  let baseUrl;
  let tokens = {};
  let orgId;

  async function login(email, password) {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200, `Expected login 200 for ${email}`);
    const body = await res.json();
    return body.data.tokens.accessToken;
  }

  before(async () => {
    await seedDatabase();
    app = createApp();
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

    tokens = {
      admin: await login('admin@docshield.ai', 'AdminPassword123!'),
      supervisor: await login('supervisor@docshield.ai', 'SupervisorPassword123!'),
      officer: await login('officer@docshield.ai', 'OfficerPassword123!'),
      auditor: await login('auditor@docshield.ai', 'AuditorPassword123!'),
    };

    const orgRes = await fetch(`${baseUrl}/organizations`, {
      headers: { Authorization: `Bearer ${tokens.admin}` },
    });
    const orgBody = await orgRes.json();
    const globalOrg = orgBody.data.organizations.find((o) => o.slug === 'global-security');
    orgId = (globalOrg || orgBody.data.organizations[0]).id;
  });

  after(async () => {
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch {}
  });

  test('middleware unit: requirePermission and requireRole return 401/403/next', () => {
    const run = (mw, user) =>
      new Promise((resolve) => {
        mw({ user }, {}, (err) => resolve(err || null));
      });

    return (async () => {
      assert.equal((await run(requirePermission('users:read'), null)).statusCode, 401);
      assert.equal((await run(requirePermission('users:read'), { permissions: ['documents:read'] })).statusCode, 403);
      assert.equal(await run(requirePermission('users:read'), { permissions: ['users:read'] }), null);
      assert.equal((await run(requireRole('supervisor', 'super_admin'), { roles: ['screening_officer'] })).statusCode, 403);
      assert.equal(await run(requireRole('supervisor', 'super_admin'), { roles: ['supervisor'] }), null);
    })();
  });

  test('seed creates one organization with all four role accounts', async () => {
    const res = await fetch(`${baseUrl}/users?limit=50`, {
      headers: { Authorization: `Bearer ${tokens.admin}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const emails = new Set(body.data.map((u) => u.email));
    for (const expected of ['admin@docshield.ai', 'supervisor@docshield.ai', 'officer@docshield.ai', 'auditor@docshield.ai']) {
      assert.ok(emails.has(expected), `Missing seeded user ${expected}`);
    }
  });

  test('admin routes matrix: 401 without token, 403 for Officer, 200 for authorized roles', async () => {
    const cases = [
      { method: 'GET', path: '/admin/telemetry', allow: ['admin'], deny: ['officer', 'supervisor', 'auditor'] },
      { method: 'GET', path: '/admin/overview', allow: ['admin', 'supervisor'], deny: ['officer', 'auditor'] },
      { method: 'GET', path: '/users', allow: ['admin'], deny: ['officer', 'supervisor', 'auditor'] },
      { method: 'GET', path: '/audit-logs', allow: ['admin', 'auditor'], deny: ['officer', 'supervisor'] },
      { method: 'GET', path: '/watchlists', allow: ['admin', 'supervisor', 'auditor'], deny: ['officer'] },
      {
        method: 'POST',
        path: '/watchlists',
        body: { documentNumber: 'RBAC9999', reason: 'STOLEN_PASSPORT_ALERT', riskLevel: 'HIGH' },
        allow: ['admin', 'supervisor'],
        deny: ['officer', 'auditor'],
      },
    ];

    for (const c of cases) {
      // Unauthenticated -> 401
      const unauth = await fetch(`${baseUrl}${c.path}`, {
        method: c.method,
        headers: {
          'Content-Type': 'application/json',
          'x-organization-id': orgId,
        },
        body: c.body ? JSON.stringify(c.body) : undefined,
      });
      assert.equal(unauth.status, 401, `Expected 401 for unauthenticated ${c.method} ${c.path}`);

      // Denied roles -> 403
      for (const role of c.deny) {
        const res = await fetch(`${baseUrl}${c.path}`, {
          method: c.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokens[role]}`,
            'x-organization-id': orgId,
          },
          body: c.body ? JSON.stringify(c.body) : undefined,
        });
        assert.equal(res.status, 403, `Expected 403 for ${role} on ${c.method} ${c.path}, got ${res.status}`);
      }

      // Allowed roles -> 200 or 201
      for (const role of c.allow) {
        const res = await fetch(`${baseUrl}${c.path}`, {
          method: c.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokens[role]}`,
            'x-organization-id': orgId,
          },
          body: c.body ? JSON.stringify(c.body) : undefined,
        });
        assert.ok([200, 201].includes(res.status), `Expected 200/201 for ${role} on ${c.method} ${c.path}, got ${res.status}`);
        if (c.method === 'POST' && res.status === 201) {
          const created = await res.json();
          if (created?.data?.id) {
            await fetch(`${baseUrl}/watchlists/${created.data.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${tokens.admin}`, 'x-organization-id': orgId },
            });
          }
        }
      }
    }
  });

  test('auditor is strictly read-only on document mutation routes', async () => {
    const form = new FormData();
    form.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'auditor_test.pdf');
    form.append('documentType', 'PASSPORT');

    const uploadRes = await fetch(`${baseUrl}/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.auditor}`,
        'x-organization-id': orgId,
      },
      body: form,
    });
    assert.equal(uploadRes.status, 403);

    const listRes = await fetch(`${baseUrl}/documents`, {
      headers: {
        Authorization: `Bearer ${tokens.auditor}`,
        'x-organization-id': orgId,
      },
    });
    assert.equal(listRes.status, 200);
  });
});
