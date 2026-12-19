import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { userRepository } from '../src/repositories/user.repository.js';

describe('Step 2: User Management, Invite, Role Change, Force Sign-Out, Last-Admin Guard', () => {
  let app;
  let server;
  let baseUrl;
  let adminToken;
  let createdUserId;
  let createdUserEmail;

  before(async () => {
    await seedDatabase();
    app = createApp();
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@docshield.ai', password: 'AdminPassword123!' }),
    });
    const loginBody = await loginRes.json();
    adminToken = loginBody.data.tokens.accessToken;
  });

  after(async () => {
    if (createdUserId) {
      await db.execute('DELETE FROM users WHERE id = ?;', [createdUserId]).catch(() => {});
    }
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch {}
  });

  test('lists roles and filters users by role and status', async () => {
    const rolesRes = await fetch(`${baseUrl}/users/roles`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(rolesRes.status, 200);
    const rolesBody = await rolesRes.json();
    const slugs = rolesBody.data.roles.map((r) => r.slug);
    assert.ok(slugs.includes('super_admin'));
    assert.ok(slugs.includes('supervisor'));
    assert.ok(slugs.includes('screening_officer'));
    assert.ok(slugs.includes('auditor'));

    const filteredRes = await fetch(`${baseUrl}/users?role=supervisor&status=ACTIVE`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(filteredRes.status, 200);
    const filteredBody = await filteredRes.json();
    assert.ok(filteredBody.data.length >= 1);
    assert.ok(filteredBody.data.every((u) => u.roles.includes('supervisor') && u.status === 'ACTIVE'));
  });

  test('invites user by email and returns invite link', async () => {
    const email = `invite.${Date.now()}@docshield.ai`;
    const res = await fetch(`${baseUrl}/users/invite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ email, role: 'auditor' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.data.invitationLink.includes('/invitations/accept?token='));
    assert.equal(body.data.role, 'auditor');
    await db.execute('DELETE FROM organization_invitations WHERE email = ?;', [email]);
  });

  test('creates user, changes role, disables and revokes refresh tokens, and audits each step', async () => {
    createdUserEmail = `managed.${Date.now()}@docshield.ai`;
    const createRes = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Managed Operator',
        email: createdUserEmail,
        password: 'Password123!',
        roles: ['screening_officer'],
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    createdUserId = createdBody.data.user.id;

    // Login as the newly created user to obtain refresh token
    const userLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: createdUserEmail, password: 'Password123!' }),
    });
    assert.equal(userLogin.status, 200);
    const userRefresh = (await userLogin.json()).data.tokens.refreshToken;

    // Change role to supervisor
    const roleRes = await fetch(`${baseUrl}/users/${createdUserId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ roles: ['supervisor'] }),
    });
    assert.equal(roleRes.status, 200);
    assert.deepEqual((await roleRes.json()).data.user.roles, ['supervisor']);

    // Disable user -> revokes refresh tokens
    const disableRes = await fetch(`${baseUrl}/users/${createdUserId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'SUSPENDED' }),
    });
    assert.equal(disableRes.status, 200);
    assert.equal((await disableRes.json()).data.user.status, 'SUSPENDED');

    // Refresh token must now be rejected (revoked)
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: userRefresh }),
    });
    assert.equal(refreshRes.status, 401);

    // Audit rows recorded for role and status changes
    const auditRows = await db.query(
      'SELECT action, metadata FROM audit_logs WHERE resource_id = ? ORDER BY created_at DESC;',
      [createdUserId]
    );
    const actions = auditRows.map((r) => r.action);
    assert.ok(actions.includes('USER_CREATED'));
    assert.ok(actions.includes('ROLE_ASSIGNED'));
    assert.ok(actions.includes('USER_STATUS_CHANGED'));
  });

  test('cannot disable or demote the last remaining active admin', async (t) => {
    const adminUser = await userRepository.findByEmail('admin@docshield.ai');
    t.mock.method(userRepository, 'countActiveAdmins', async () => 0);

    const disableRes = await fetch(`${baseUrl}/users/${adminUser.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'SUSPENDED' }),
    });
    assert.equal(disableRes.status, 400);
    assert.equal((await disableRes.json()).error.code, 'CANNOT_DISABLE_LAST_ADMIN');

    const demoteRes = await fetch(`${baseUrl}/users/${adminUser.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ roles: ['supervisor'] }),
    });
    assert.equal(demoteRes.status, 400);
    assert.equal((await demoteRes.json()).error.code, 'CANNOT_DEMOTE_LAST_ADMIN');
  });
});
