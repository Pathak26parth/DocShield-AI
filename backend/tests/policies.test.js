import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { seedDatabase } from '../src/database/seed.js';
import { db } from '../src/database/db.js';
import { policyService } from '../src/services/policy.service.js';
import { FaceVerificationService } from '../src/services/faceVerification/faceVerification.service.js';
import { RiskScoreService } from '../src/services/risk/riskScore.service.js';
import { faceVerificationRepository } from '../src/repositories/faceVerification.repository.js';
import { documentRepository } from '../src/repositories/document.repository.js';
import { documentVersionRepository } from '../src/repositories/documentVersion.repository.js';
import { extractionRepository } from '../src/repositories/extraction.repository.js';
import { analysisRepository } from '../src/repositories/analysis.repository.js';
import { tamperingRepository } from '../src/repositories/tampering.repository.js';
import { riskScoreRepository } from '../src/repositories/riskScore.repository.js';
import { storageService } from '../src/services/storage.service.js';
import { aiClient } from '../src/services/ai/aiClient.js';
import { userRepository } from '../src/repositories/user.repository.js';

describe('Step 6: Enforced Policies Table, Validation, Audit & Runtime Behavior', () => {
  let app;
  let server;
  let baseUrl;
  let adminToken;
  let officerToken;
  let officerId;

  async function login(email, password) {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).data.tokens.accessToken;
  }

  async function setPolicies(payload) {
    const res = await fetch(`${baseUrl}/admin/policies`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(payload),
    });
    return res;
  }

  before(async () => {
    await seedDatabase();
    app = createApp();
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

    adminToken = await login('admin@docshield.ai', 'AdminPassword123!');
    officerToken = await login('officer@docshield.ai', 'OfficerPassword123!');
    officerId = (await userRepository.findByEmail('officer@docshield.ai')).id;
  });

  after(async () => {
    // Restore clean policy defaults and active timestamp
    await setPolicies({
      face_match_threshold: 0.45,
      liveness_strictness: 'STRICT',
      tampering_sensitivity: 40,
      session_inactivity_timeout: 30,
    }).catch(() => {});
    if (officerId) {
      await db.execute('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?;', [officerId]).catch(() => {});
    }
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await db.close();
    } catch {}
  });

  test('enforces RBAC, validates ranges, persists DB overrides, and audits before->after', async () => {
    const officerGet = await fetch(`${baseUrl}/admin/policies`, {
      headers: { Authorization: `Bearer ${officerToken}` },
    });
    assert.equal(officerGet.status, 403);

    const outOfRange = await setPolicies({ face_match_threshold: 0.99 });
    assert.equal(outOfRange.status, 400);

    const updateRes = await setPolicies({ face_match_threshold: 0.55 });
    assert.equal(updateRes.status, 200);
    const updated = (await updateRes.json()).data.policies;
    assert.equal(updated.face_match_threshold.value, 0.55);
    assert.equal(updated.face_match_threshold.source, 'database');
    assert.ok(updated.face_match_threshold.updatedBy);

    const auditRow = await db.queryOne(
      "SELECT action, metadata FROM audit_logs WHERE action = 'POLICY_UPDATED' ORDER BY created_at DESC LIMIT 1;"
    );
    assert.ok(auditRow);
    const meta = typeof auditRow.metadata === 'string' ? JSON.parse(auditRow.metadata) : auditRow.metadata;
    assert.ok(Array.isArray(meta.changes));
    assert.equal(meta.changes[0].key, 'face_match_threshold');
    assert.equal(meta.changes[0].after, 0.55);
  });

  test('face_match_threshold policy alters match verdict for a borderline similarity', async (t) => {
    const service = new FaceVerificationService();
    t.mock.method(service, 'current', async () => ({ id: 'v1', version_number: 1 }));
    t.mock.method(storageService, 'getDecryptedBuffer', async () => Buffer.from('doc'));
    t.mock.method(aiClient, 'biometricHealth', async () => ({ mode: 'ready' }));
    t.mock.method(aiClient, 'faceQuality', async () => ({ ok: true, count: 1 }));
    t.mock.method(faceVerificationRepository, 'create', async (data) => data);
    let activeActions = [];
    t.mock.method(aiClient, 'guided', async (op) => {
      if (op === 'sample') {
        return { correct: true, hint: 'Done', completed: 4, terminal: true, frames: 32, digest: crypto.randomBytes(32).toString('hex') };
      }
      return {
        engine: 'docshield-live-v4',
        face_model: 'buffalo_s',
        calibration_version: 'liveness_v1',
        calibrated: true,
        active: 'COMPLETED',
        passive: 'LIVE_CLASS',
        continuity: 'CONSISTENT',
        challenge_actions: activeActions,
        doc_quality: { ok: true, count: 1 },
        live_quality: { ok: true, count: 1 },
        sampled_face_frames: 32,
        blurred_frames: 1,
        aggregate_frames: 6,
        spoof_score: 0.1,
        threshold: 0.4,
        mismatch_threshold: 0.28,
        comparison: 'MATCH',
        liveness: 'LIVE',
        outcome: 'VERIFIED',
        reason_code: 'VERIFIED',
        reason: 'Passed',
        similarity: 0.52,
      };
    });

    await setPolicies({ face_match_threshold: 0.45, liveness_strictness: 'STANDARD' });
    const c1 = await service.createLivenessChallenge('d1', 'o1', 'u1');
    activeActions = c1.actions;
    await service.sample('d1', 'o1', 'u1', { challengeId: c1.challengeId, nonce: c1.nonce, sequence: 0 }, Buffer.from('f'));
    const matchRes = await service.verifyFace('d1', 'o1', { livenessChallengeId: c1.challengeId, livenessNonce: c1.nonce }, { userId: 'u1' });
    assert.equal(matchRes.status, 'MATCH');
    assert.equal(matchRes.metadata.biometric.outcome, 'VERIFIED');

    // Raise threshold to 0.65 -> borderline 0.52 must NOT verify
    await setPolicies({ face_match_threshold: 0.65 });
    const c2 = await service.createLivenessChallenge('d1', 'o1', 'u1');
    activeActions = c2.actions;
    await service.sample('d1', 'o1', 'u1', { challengeId: c2.challengeId, nonce: c2.nonce, sequence: 0 }, Buffer.from('f'));
    const stricterRes = await service.verifyFace('d1', 'o1', { livenessChallengeId: c2.challengeId, livenessNonce: c2.nonce }, { userId: 'u1' });
    assert.notEqual(stricterRes.status, 'MATCH');
    assert.equal(stricterRes.metadata.biometric.reason_code, 'POLICY_THRESHOLD_NOT_MET');
  });

  test('liveness_strictness policy alters PAD spoof enforcement', async (t) => {
    const service = new FaceVerificationService();
    t.mock.method(service, 'current', async () => ({ id: 'v2', version_number: 1 }));
    t.mock.method(storageService, 'getDecryptedBuffer', async () => Buffer.from('doc'));
    t.mock.method(aiClient, 'biometricHealth', async () => ({ mode: 'ready' }));
    t.mock.method(aiClient, 'faceQuality', async () => ({ ok: true, count: 1 }));
    t.mock.method(faceVerificationRepository, 'create', async (data) => data);
    let activeActions = [];
    t.mock.method(aiClient, 'guided', async (op) => {
      if (op === 'sample') {
        return { correct: true, hint: 'Done', completed: 4, terminal: true, frames: 32, digest: crypto.randomBytes(32).toString('hex') };
      }
      return {
        engine: 'docshield-live-v4',
        face_model: 'buffalo_s',
        calibration_version: 'liveness_v1',
        calibrated: true,
        active: 'COMPLETED',
        passive: 'LIVE_CLASS',
        continuity: 'CONSISTENT',
        challenge_actions: activeActions,
        doc_quality: { ok: true, count: 1 },
        live_quality: { ok: true, count: 1 },
        sampled_face_frames: 32,
        blurred_frames: 1,
        aggregate_frames: 6,
        spoof_score: 0.48,
        threshold: 0.4,
        mismatch_threshold: 0.28,
        comparison: 'MATCH',
        liveness: 'LIVE',
        outcome: 'VERIFIED',
        reason_code: 'VERIFIED',
        reason: 'Passed',
        similarity: 0.72,
      };
    });

    await setPolicies({ face_match_threshold: 0.45, liveness_strictness: 'STANDARD' });
    const c1 = await service.createLivenessChallenge('d2', 'o1', 'u1');
    activeActions = c1.actions;
    await service.sample('d2', 'o1', 'u1', { challengeId: c1.challengeId, nonce: c1.nonce, sequence: 0 }, Buffer.from('f'));
    const stdRes = await service.verifyFace('d2', 'o1', { livenessChallengeId: c1.challengeId, livenessNonce: c1.nonce }, { userId: 'u1' });
    assert.equal(stdRes.status, 'MATCH');

    // Switch to STRICT (maxSpoofScore = 0.45) -> spoof_score 0.48 fails as SUSPECTED_SPOOF
    await setPolicies({ liveness_strictness: 'STRICT' });
    const c2 = await service.createLivenessChallenge('d2', 'o1', 'u1');
    activeActions = c2.actions;
    await service.sample('d2', 'o1', 'u1', { challengeId: c2.challengeId, nonce: c2.nonce, sequence: 0 }, Buffer.from('f'));
    const strictRes = await service.verifyFace('d2', 'o1', { livenessChallengeId: c2.challengeId, livenessNonce: c2.nonce }, { userId: 'u1' });
    assert.equal(strictRes.status, 'LIVENESS_FAILED');
    assert.equal(strictRes.metadata.biometric.reason_code, 'PAD_STRICTNESS_EXCEEDED');
  });

  test('tampering_sensitivity policy escalates borderline tampering score', async (t) => {
    const riskService = new RiskScoreService();
    t.mock.method(documentRepository, 'findById', async () => ({ id: 'doc-t', name: 'T', current_version: 1, document_type: 'PASSPORT' }));
    t.mock.method(documentVersionRepository, 'findByVersionNumber', async () => ({ id: 'ver-t', version_number: 1 }));
    t.mock.method(extractionRepository, 'findByDocument', async () => ({ confidence_score: 0.96 }));
    t.mock.method(analysisRepository, 'findLatestByDocument', async () => ({ findings: [] }));
    t.mock.method(tamperingRepository, 'findLatestByDocument', async () => ({
      status: 'COMPLETED',
      overall_tampering_score: 0.30,
      analysis_metadata: { tamperingOutcome: 'GENUINE' },
    }));
    t.mock.method(faceVerificationRepository, 'findLatestByDocument', async () => null);
    t.mock.method(riskScoreRepository, 'create', async (data) => data);

    await setPolicies({ tampering_sensitivity: 40 });
    const normal = await riskService.calculateRiskScore('doc-t', 'org-t');
    assert.equal(normal.scoreBreakdown.tamperingScore, 0);
    assert.equal(normal.scoreBreakdown.tamperingOutcome, 'GENUINE');

    // Lower sensitivity threshold to 25 -> 0.30 (30 pts) triggers SUSPICIOUS + tamperingScore 30
    await setPolicies({ tampering_sensitivity: 25 });
    const sensitive = await riskService.calculateRiskScore('doc-t', 'org-t');
    assert.equal(sensitive.scoreBreakdown.tamperingScore, 30);
    assert.equal(sensitive.scoreBreakdown.tamperingOutcome, 'SUSPICIOUS');
  });

  test('session_inactivity_timeout policy expires an inactive user token', async () => {
    // Simulate officer last active 15 minutes ago
    await db.execute('UPDATE users SET last_active_at = DATE_SUB(NOW(), INTERVAL 15 MINUTE) WHERE id = ?;', [officerId]);

    await setPolicies({ session_inactivity_timeout: 30 });
    const allowed = await fetch(`${baseUrl}/users/me`, {
      headers: { Authorization: `Bearer ${officerToken}` },
    });
    assert.equal(allowed.status, 200);

    // Lower inactivity timeout to 10 minutes and set last_active_at back 15 minutes
    await db.execute('UPDATE users SET last_active_at = DATE_SUB(NOW(), INTERVAL 15 MINUTE) WHERE id = ?;', [officerId]);
    await setPolicies({ session_inactivity_timeout: 10 });
    policyService.invalidateCache();

    const expired = await fetch(`${baseUrl}/users/me`, {
      headers: { Authorization: `Bearer ${officerToken}` },
    });
    assert.equal(expired.status, 401);
    assert.equal((await expired.json()).error.code, 'AUTH_SESSION_INACTIVE_TIMEOUT');
  });
});
