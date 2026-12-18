import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyScreeningVerdict, resolveTamperingOutcome } from '../src/services/tampering/tamperingOutcome.js';

test('explicit four-state outcomes pass through unchanged', () => {
  for (const outcome of ['GENUINE', 'SUSPICIOUS', 'TAMPERED', 'INCONCLUSIVE']) {
    assert.equal(resolveTamperingOutcome({ analysis_metadata: { tamperingOutcome: outcome } }).outcome, outcome);
  }
});

test('semantic evidence prevents an explicit GENUINE result from passing', () => {
  const result = resolveTamperingOutcome({
    outcome: 'GENUINE',
    semantic_tamper_signals: [{ code: 'MRZ_VIZ_MISMATCH' }],
  });
  assert.equal(result.outcome, 'SUSPICIOUS');
});

test('only explicitly confirmed semantic evidence produces TAMPERED', () => {
  assert.equal(resolveTamperingOutcome({
    outcome: 'GENUINE',
    semantic_tamper_signals: [{ code: 'MRZ_VIZ_MISMATCH', confirmed: false }],
  }).outcome, 'SUSPICIOUS');
  assert.equal(resolveTamperingOutcome({
    outcome: 'GENUINE',
    semantic_tamper_signals: [{ code: 'ICAO_9303_CHECKSUM_FAILURE', confirmed: true }],
  }).outcome, 'TAMPERED');
});

test('legacy high-risk score maps to review, not automatic tampered', () => {
  const result = resolveTamperingOutcome({
    has_tampering_detected: true,
    overall_tampering_score: 0.95,
    analysis_metadata: { riskLevel: 'CRITICAL', forensicStatus: 'RELIABLE' },
  });
  assert.equal(result.outcome, 'SUSPICIOUS');
  assert.equal(result.source, 'legacy_fusion_mapping');
});

test('unreliable legacy analysis is inconclusive', () => {
  const result = resolveTamperingOutcome({
    status: 'COMPLETED',
    analysis_metadata: { riskLevel: 'LOW', forensicStatus: 'UNRELIABLE' },
  });
  assert.equal(result.outcome, 'INCONCLUSIVE');
});

test('tampering rejects only with explicit TAMPERED outcome', () => {
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'SUSPICIOUS', nonTamperingRiskScore: 0 }), 'REVIEW_REQUIRED');
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'INCONCLUSIVE', nonTamperingRiskScore: 0 }), 'REVIEW_REQUIRED');
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'TAMPERED', nonTamperingRiskScore: 0 }), 'REJECTED');
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'GENUINE', nonTamperingRiskScore: 0 }), 'PASSED');
});

test('manual review requirement does not become a fraud rejection', () => {
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'GENUINE', requiresManualReview: true }), 'REVIEW_REQUIRED');
});

test('independent non-tampering security failures can still reject', () => {
  assert.equal(classifyScreeningVerdict({ tamperingOutcome: 'INCONCLUSIVE', hasWatchlistHit: true }), 'REJECTED');
});
