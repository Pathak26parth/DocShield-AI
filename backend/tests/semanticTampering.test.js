import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSemanticTamperEvidence } from '../src/services/tampering/semanticTampering.js';

test('visual and MRZ mismatch over a forensic region becomes high risk', () => {
  const result = buildSemanticTamperEvidence({
    passportNumber: { value: 'AB1234567' },
    visual_passport_number: { value: 'CD7654321', source_text: 'CD7654321' },
  }, [
    { text: 'CD7654321', bounding_box: { points: [[100, 40], [220, 40], [220, 70], [100, 70]] } },
  ], [
    { x: 110, y: 45, width: 80, height: 18, source: 'text_tampering' },
  ]);

  assert.equal(result.semanticTamperSignals[0].severity, 'HIGH');
  assert.equal(result.fieldTamperRisk[0].pixel_signal, true);
  assert.deepEqual(result.fieldTamperRisk[0].bbox, { x: 100, y: 40, width: 120, height: 30, page: 1 });
});

test('failed MRZ checksum alone is represented as medium semantic evidence', () => {
  const result = buildSemanticTamperEvidence({
    mrzLines: { value: ['P<INDDOE<<JANE<<<<<<<<<<<<<<<<<<<<<<<<<<<<', 'A123456789IND9001011F3001019<<<<<<<<<<<<<<00'] },
    mrzValidation: { value: { isValid: false } },
  });

  assert.equal(result.semanticTamperSignals[0].code, 'ICAO_9303_CHECKSUM_FAILURE');
  assert.equal(result.semanticTamperSignals[0].severity, 'MEDIUM');
  assert.equal(result.semanticTamperSignals[0].score, 0.55);
});

test('OCR confusions do not create a visual versus MRZ mismatch', () => {
  const result = buildSemanticTamperEvidence({
    passportNumber: { value: 'O12345S8' },
    visual_passport_number: { value: '01234558' },
  });

  assert.equal(result.semanticTamperSignals.length, 0);
});
