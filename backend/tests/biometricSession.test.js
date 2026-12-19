import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../src/database/db.js';
import { decision, retainedReport, FaceVerificationService } from '../src/services/faceVerification/faceVerification.service.js';
import { LivenessChallengeService, livenessChallengeService } from '../src/services/faceVerification/livenessChallenge.service.js';
import { classifyScreeningVerdict } from '../src/services/tampering/tamperingOutcome.js';
import { RiskScoreService } from '../src/services/risk/riskScore.service.js';
import { faceVerificationRepository } from '../src/repositories/faceVerification.repository.js';
import { extractionRepository } from '../src/repositories/extraction.repository.js';
import { analysisRepository } from '../src/repositories/analysis.repository.js';
import { tamperingRepository } from '../src/repositories/tampering.repository.js';
import { documentRepository } from '../src/repositories/document.repository.js';
import { documentVersionRepository } from '../src/repositories/documentVersion.repository.js';
import { riskScoreRepository } from '../src/repositories/riskScore.repository.js';
import { auditService } from '../src/services/audit.service.js';
import { storageService } from '../src/services/storage.service.js';
import { aiClient } from '../src/services/ai/aiClient.js';

const actions = ['CENTER', 'BLINK', 'TURN_LEFT', 'TURN_RIGHT'];
const response = {
  engine: 'docshield-live-v4',
  face_model: 'buffalo_s',
  blurred_frames: 2,
  calibrated: true,
  reason: 'test contract',
  reason_code: 'VERIFIED',
  active: 'COMPLETED',
  passive: 'LIVE_CLASS',
  continuity: 'CONSISTENT',
  challenge_actions: actions,
  live_quality: { ok: true, count: 1 },
  doc_quality: { ok: true, count: 1 },
  sampled_face_frames: 34,
  aggregate_frames: 6,
  spoof_score: 0.12,
  threshold: 0.6,
  mismatch_threshold: 0.3,
  comparison: 'MATCH',
  liveness: 'LIVE',
  outcome: 'VERIFIED',
  similarity: 0.7,
};

test('only complete, calibrated model evidence can verify', () => {
  const ready = { mode: 'ready', actions };
  assert.equal(decision(response, ready).outcome, 'VERIFIED');
  for (const change of [
    { similarity: NaN },
    { similarity: 0.4 },
    { calibrated: false },
    { passive: 'NOT_RUN' },
    { live_quality: { count: 2, ok: false } },
    { continuity: null },
    { challenge_actions: [] },
    { active: 'INCOMPLETE' },
    { blurred_frames: 20 },
    { sampled_face_frames: 29 },
    { face_model: 'unknown' },
    { aggregate_frames: 2 },
  ]) {
    assert.equal(decision({ ...response, ...change }, ready).outcome, 'VERIFICATION_UNAVAILABLE');
  }
  assert.equal(decision(response, { mode: 'research', actions }).outcome, 'VERIFICATION_UNAVAILABLE');
});

test('research similarity is review only and no raw evidence crosses the boundary', () => {
  const provisional = {
    ...response,
    reason_code: 'PROVISIONAL_SCORE',
    outcome: 'MANUAL_REVIEW_REQUIRED',
    liveness: 'INCONCLUSIVE',
    comparison: 'INCONCLUSIVE',
    calibrated: false,
    embedding: [1],
    doc_quality: { ...response.doc_quality, portrait: 'sensitive' },
  };
  const result = decision(provisional, { mode: 'research', actions });
  assert.equal(result.similarity, 0.7);
  assert.equal(result.blurred_frames, 2);
  assert.equal(result.face_model, 'buffalo_s');
  assert.equal(decision({ ...provisional, reason_code: 'STATIC_FACE' }, { mode: 'research', actions }).outcome, 'VERIFICATION_UNAVAILABLE');
  assert.equal(result.outcome, 'MANUAL_REVIEW_REQUIRED');
  assert.ok(!('embedding' in result) && !('portrait' in result.doc_quality));
  assert.equal(decision({ ...provisional, passive: 'ATTACK_SIGNAL' }, { mode: 'research', actions }).similarity, undefined);
});

test('expiry, replacement and version changes invalidate the session', () => {
  const service = new LivenessChallengeService();
  const context = { documentId: 'a', userId: 'u', organizationId: 'o', versionId: 'v' };
  const first = service.issue(context);
  const second = service.issue(context);
  assert.equal(service.consume({ ...context, ...first }).ok, false);
  service.pending.get(second.challengeId).expiresAt = Date.now() - 1;
  assert.equal(service.consume({ ...context, ...second }).reasonCode, 'CHALLENGE_EXPIRED');
  assert.equal(service.consume({ ...context, ...service.issue(context), versionId: 'w' }).reasonCode, 'CHALLENGE_CONTEXT_MISMATCH');
});

test('mismatch and incomplete biometrics require human review without independent rejection evidence', () => {
  for (const faceStatus of ['NO_MATCH', 'LIVENESS_FAILED', 'LIVENESS_INCONCLUSIVE', 'INCONCLUSIVE', 'SKIPPED', 'NO_FACE_DETECTED']) {
    assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'GENUINE', faceStatus }), 'REVIEW_REQUIRED');
  }
});

test('inference failure cannot be cleared by client assertions or replay', async (t) => {
  const service = new FaceVerificationService();
  t.mock.method(service, 'current', async () => ({ id: 'v', version_number: 1 }));
  t.mock.method(storageService, 'getDecryptedBuffer', async () => Buffer.from('fixture'));
  t.mock.method(aiClient, 'biometricHealth', async () => ({ mode: 'research' }));
  t.mock.method(aiClient, 'faceQuality', async () => ({ ok: true, count: 1 }));
  t.mock.method(aiClient, 'guided', async (op) => {
    if (op === 'sample') {
      return {
        correct: true,
        hint: 'All prompts complete.',
        completed: 4,
        terminal: true,
        frames: 34,
        digest: 'a'.repeat(64),
      };
    }
    if (op === 'finish') {
      throw Error('unavailable');
    }
    return { closed: true };
  });
  t.mock.method(faceVerificationRepository, 'create', async (data) => data);
  t.mock.method(auditService, 'log', async () => {});

  const c = await service.createLivenessChallenge('d', 'o', 'u');
  await service.sample('d', 'o', 'u', { challengeId: c.challengeId, nonce: c.nonce, sequence: 0 }, Buffer.from('frame'));
  const send = () => service.verifyFace('d', 'o', {
    livenessChallengeId: c.challengeId,
    livenessNonce: c.nonce,
    livenessResult: { status: 'PASS' },
  }, { userId: 'u' });

  const first = await send();
  assert.equal(first.metadata.biometric.outcome, 'VERIFICATION_UNAVAILABLE');
  assert.equal(first.match, false);
  await assert.rejects(send(), { code: 'CHALLENGE_UNKNOWN_OR_USED' });
});

test('liveness timeout records error, task score, and biometric risk score', async (t) => {
  const service = new FaceVerificationService();
  t.mock.method(service, 'current', async () => ({ id: 'v', version_number: 1 }));
  t.mock.method(storageService, 'getDecryptedBuffer', async () => Buffer.from('fixture'));
  t.mock.method(aiClient, 'biometricHealth', async () => ({ mode: 'research' }));
  t.mock.method(aiClient, 'faceQuality', async () => ({ ok: true, count: 1 }));
  t.mock.method(aiClient, 'guided', async (op) => {
    if (op === 'sample') {
      return { correct: true, hint: 'Blink detected.', completed: 2, terminal: false, frames: 18 };
    }
    return { closed: true };
  });
  t.mock.method(faceVerificationRepository, 'create', async (data) => data);
  t.mock.method(auditService, 'log', async () => {});

  const c = await service.createLivenessChallenge('d', 'o', 'u');
  await service.sample('d', 'o', 'u', { challengeId: c.challengeId, nonce: c.nonce, sequence: 0 }, Buffer.from('frame'));
  // Simulate exceeding the >2 minute time limit (still within the 15s submission grace window)
  livenessChallengeService.pending.get(c.challengeId).expiresAt = Date.now() - 500;

  const timedOut = await service.verifyFace('d', 'o', {
    livenessChallengeId: c.challengeId,
    livenessNonce: c.nonce,
  }, { userId: 'u' });

  assert.equal(timedOut.status, 'LIVENESS_INCONCLUSIVE');
  assert.equal(timedOut.metadata.biometric.reason_code, 'LIVENESS_TIMEOUT');
  assert.ok(timedOut.metadata.biometric.reason.includes('Liveness is not verified'));
  assert.equal(timedOut.metadata.biometric.completed_tasks, 2);
  assert.equal(timedOut.metadata.biometric.task_score, 50);

  // Verify RiskScoreService assigns biometric penalty based on the timeout error & task score
  const riskService = new RiskScoreService();
  t.mock.method(documentRepository, 'findById', async () => ({ id: 'd', name: 'doc', current_version: 1, document_type: 'PASSPORT' }));
  t.mock.method(documentVersionRepository, 'findByVersionNumber', async () => ({ id: 'v', version_number: 1 }));
  t.mock.method(extractionRepository, 'findByDocument', async () => ({ confidence_score: 0.95 }));
  t.mock.method(analysisRepository, 'findLatestByDocument', async () => ({ findings: [] }));
  t.mock.method(tamperingRepository, 'findLatestByDocument', async () => ({ status: 'COMPLETED', analysis_metadata: { tamperingOutcome: 'GENUINE' } }));
  t.mock.method(faceVerificationRepository, 'findLatestByDocument', async () => timedOut);
  t.mock.method(riskScoreRepository, 'create', async (data) => data);

  const riskRecord = await riskService.calculateRiskScore('d', 'o');
  assert.equal(riskRecord.scoreBreakdown.biometricScore, 10);
  assert.equal(riskRecord.scoreBreakdown.biometricTaskScore, 50);
  assert.ok(riskRecord.explanation.includes('Liveness is not verified'));
});

test('minimal retention excludes both quality measurements and biometric scores', () => {
  const report = retainedReport(response, false);
  assert.equal(report.similarity, null);
  assert.equal(report.outcome, response.outcome);
  for (const key of ['doc_quality', 'live_quality', 'spoof_score']) assert.ok(!(key in report));
});

test.after(async () => {
  await db.close();
});
