import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSemanticTamperEvidence,
  enrichSemanticEvidenceWithForensicRegions,
  mergeSemanticTamperSignals,
} from '../src/services/tampering/semanticTampering.js';

const mrzContext = {
  mrzLines: {
    value: ['P<INDDOE<<JANE<<<<<<<<<<<<<<<<<<<<<<<<<<<<', 'A123456789IND9001011F3001019<<<<<<<<<<<<<<00'],
    confidence: 0.98,
  },
};

test('visual and MRZ mismatch over a forensic region becomes high risk', () => {
  const result = buildSemanticTamperEvidence({
    ...mrzContext,
    passportNumber: { value: 'AB1234567', confidence: 0.98 },
    visual_passport_number: { value: 'CD7654321', confidence: 0.97, source_text: 'CD7654321' },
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
    mrzLines: { value: ['P<INDDOE<<JANE<<<<<<<<<<<<<<<<<<<<<<<<<<<<', 'A123456789IND9001011F3001019<<<<<<<<<<<<<<00'], confidence: 0.98 },
    mrzValidation: { value: { isValid: false }, confidence: 0.65 },
  });

  assert.equal(result.semanticTamperSignals[0].code, 'ICAO_9303_CHECKSUM_FAILURE');
  assert.equal(result.semanticTamperSignals[0].severity, 'MEDIUM');
  assert.equal(result.semanticTamperSignals[0].score, 0.55);
  assert.equal(result.semanticTamperSignals[0].confirmed, true);
});

test('OCR confusions do not create a visual versus MRZ mismatch', () => {
  const result = buildSemanticTamperEvidence({
    ...mrzContext,
    passportNumber: { value: 'O12345S8', confidence: 0.98 },
    visual_passport_number: { value: '01234558', confidence: 0.98 },
  });

  assert.equal(result.semanticTamperSignals.length, 0);
});

test('low-confidence OCR mismatch is retained as context but not raised as tampering', () => {
  const result = buildSemanticTamperEvidence({
    ...mrzContext,
    passportNumber: { value: 'AB1234567', confidence: 0.72 },
    visual_passport_number: { value: 'CD7654321', confidence: 0.95 },
  });

  assert.equal(result.semanticTamperSignals.length, 0);
  assert.equal(result.fieldTamperRisk[0].mismatch, false);
  assert.equal(result.fieldTamperRisk[0].confidence_sufficient, false);
});

test('semantic fields are computed once then enriched and deduplicated with pixel evidence', () => {
  const preflight = buildSemanticTamperEvidence({
    ...mrzContext,
    passportNumber: { value: 'AB1234567', confidence: 0.98 },
    visual_passport_number: { value: 'CD7654321', confidence: 0.97, source_text: 'CD7654321' },
  }, [
    { text: 'CD7654321', bounding_box: { points: [[100, 40], [220, 40], [220, 70], [100, 70]] } },
  ]);
  const enriched = enrichSemanticEvidenceWithForensicRegions(preflight, [
    { x: 110, y: 45, width: 80, height: 18, source: 'text_tampering' },
  ]);
  const merged = mergeSemanticTamperSignals(preflight.semanticTamperSignals, enriched.semanticTamperSignals);

  assert.equal(enriched.semanticTamperSignals[0].severity, 'HIGH');
  assert.equal(enriched.semanticTamperSignals[0].score, 0.75);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pixel_signal_over_field, true);
});

test('passport dates and nationality aliases that represent the same value do not mismatch', () => {
  const result = buildSemanticTamperEvidence({
    ...mrzContext,
    mrz_passport_number: { value: 'AT983807', confidence: 0.98 },
    visual_passport_number: { value: 'AT983807', confidence: 0.98 },
    mrz_name: { value: 'PATHAK PARTH', confidence: 0.98 },
    visual_name: { value: 'PARTH KUMAR PATHAK', confidence: 0.98 },
    mrz_date_of_birth: { value: '2006-08-26', confidence: 0.98 },
    visual_date_of_birth: { value: '26/08/2006', confidence: 0.98 },
    mrz_date_of_expiry: { value: '360629', confidence: 0.98 },
    visual_date_of_expiry: { value: '29 JUN 2036', confidence: 0.98 },
    mrz_nationality: { value: 'IND', confidence: 0.98 },
    visual_nationality: { value: 'INDIAN', confidence: 0.98 },
    mrz_gender: { value: 'M', confidence: 0.98 },
    visual_gender: { value: 'MALE', confidence: 0.98 },
  });

  assert.equal(result.semanticTamperSignals.length, 0);
  assert.equal(result.fieldTamperRisk.every((fieldRisk) => !fieldRisk.mismatch), true);
});

test('a shared given name does not hide a conflicting passport surname', () => {
  const result = buildSemanticTamperEvidence({
    ...mrzContext,
    mrz_name: { value: 'JANE DOE', confidence: 0.98 },
    visual_name: { value: 'JANE SMITH', confidence: 0.98 },
  });

  assert.equal(result.semanticTamperSignals.some((signal) => signal.field === 'name'), true);
  assert.equal(result.fieldTamperRisk.find((field) => field.field === 'name')?.mismatch, true);
});

test('ambiguous common field keys are not treated as visual-zone evidence', () => {
  const result = buildSemanticTamperEvidence({
    passportNumber: { value: 'AT983807', confidence: 0.98 },
    passport_number: { value: 'XX000000', confidence: 0.98 },
  });

  assert.equal(result.semanticTamperSignals.length, 0);
  assert.equal(result.fieldTamperRisk.length, 0);
});
