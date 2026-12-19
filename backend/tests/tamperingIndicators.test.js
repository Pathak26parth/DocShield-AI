import test from 'node:test';
import assert from 'node:assert/strict';
import { deduplicateIndicators } from '../src/services/tampering/tamperingDetector.service.js';

const indicator = (overrides = {}) => ({
  category: 'COMPRESSION_ANOMALY',
  severity: 'HIGH',
  confidence: 0.95,
  description: 'Multi-quality ELA anomaly; quality 75 produced strongest normalized response',
  evidence: 'Signal ela triggered with score 95.0%',
  boundingBox: null,
  ...overrides,
});

test('duplicate detector evidence is shown once when it has no distinct region', () => {
  const results = deduplicateIndicators([
    indicator(),
    indicator({ confidence: 0.9, severity: 'MEDIUM' }),
    indicator({ description: '  Multi-quality ELA anomaly; quality 75 produced strongest normalized response  ' }),
  ]);

  assert.equal(results.length, 1);
});

test('same anomaly at separate regions remains separately localized', () => {
  const results = deduplicateIndicators([
    indicator({ boundingBox: { x: 10, y: 20, width: 30, height: 40 } }),
    indicator({ boundingBox: { x: 80, y: 20, width: 30, height: 40 } }),
  ]);

  assert.equal(results.length, 2);
});
