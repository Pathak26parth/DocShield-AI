// tests/admin.test.js
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { createApp } from '../src/app.js';
import { db } from '../src/database/db.js';

describe('Super Admin Mission Command & Telemetry API Tests', () => {
  let app;
  let server;
  let baseUrl;
  let adminToken = '';
  let officerToken = '';

  before(async () => {
    app = createApp();
    server = app.listen(0);
    const port = server.address().port;
    baseUrl = `http://localhost:${port}/api/v1`;

    // Login as Super Admin
    const adminLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@docshield.ai',
        password: 'AdminPassword123!',
      }),
    });
    const adminData = await adminLoginRes.json();
    adminToken = adminData.data.tokens.accessToken;

    // Login as Normal Screening Officer
    const officerLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'officer@docshield.ai',
        password: 'OfficerPassword123!',
      }),
    });
    const officerData = await officerLoginRes.json();
    officerToken = officerData.data.tokens.accessToken;
  });

  after(async () => {
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch (e) {}
    setTimeout(() => process.exit(0), 50);
  });

  test('1. GET /admin/telemetry - Super Admin should receive real DB, AI readiness, calibrations, stage latencies, and OS telemetry', async () => {
    const res = await fetch(`${baseUrl}/admin/telemetry`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const data = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.success, true);
    assert.ok(data.data.system.cpu.cores >= 1);
    assert.ok(data.data.system.memory.totalMB > 0);
    assert.strictEqual(data.data.database.status, 'connected');
    assert.strictEqual(typeof data.data.database.latencyMs, 'number');
    assert.ok(['ready', 'not_ready', 'unavailable'].includes(data.data.aiService.status));
    assert.ok(data.data.calibrations.liveness.version);
    assert.ok(data.data.calibrations.risk.version);
    assert.strictEqual(typeof data.data.stageLatencies.documentProcessing.count, 'number');
    assert.strictEqual(typeof data.data.stageLatencies.tamperingForensics.count, 'number');
    assert.strictEqual(typeof data.data.stageLatencies.faceVerification.count, 'number');
    assert.strictEqual(typeof data.data.metrics.reviewQueueSize, 'number');
    assert.ok(data.data.metrics.totalUsers >= 1);
    assert.ok(typeof data.data.metrics.totalOrganizations === 'number');
    assert.strictEqual('enclave' in data.data, false);
    assert.strictEqual('aiClusters' in data.data, false);
  });

  test('2. GET /admin/telemetry - Officer should be rejected with 403', async () => {
    const res = await fetch(`${baseUrl}/admin/telemetry`, {
      headers: { Authorization: `Bearer ${officerToken}` },
    });

    assert.strictEqual(res.status, 403);
  });

  test('3. GET /admin/telemetry - Unauthenticated request should be rejected (401)', async () => {
    const res = await fetch(`${baseUrl}/admin/telemetry`);
    assert.strictEqual(res.status, 401);
  });

  test('4. GET /admin/overview - Super Admin should retrieve recent security overview', async () => {
    const res = await fetch(`${baseUrl}/admin/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const data = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.success, true);
    assert.ok(Array.isArray(data.data.recentScreenings));
    assert.ok(Array.isArray(data.data.recentAudits));
    assert.ok(Array.isArray(data.data.topWatchlists));
  });
});
