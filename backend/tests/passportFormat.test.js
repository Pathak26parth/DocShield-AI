import { test, describe, after } from 'node:test';
import assert from 'node:assert';
import { PassportParser } from '../src/services/parsers/passportParser.js';
import { DocumentValidationService } from '../src/services/validation/documentValidation.service.js';
import { db } from '../src/database/db.js';

describe('Indian Passport Parser & Validation (Old and New Formats)', () => {
  const validationService = new DocumentValidationService();

  test('New Format Indian Passport MRZ Parsing (Image 1)', () => {
    const text = `
P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<
AT983807<0IND0608266M36062963067652860226<36
    `.trim();

    const fields = PassportParser.parse(text);

    assert.strictEqual(fields.passportNumber.value, 'AT983807');
    assert.strictEqual(fields.passportFormat.value, 'NEW_FORMAT');
    assert.ok(fields.nationality.value === 'INDIAN' || fields.nationality.value === 'IND');
    assert.strictEqual(fields.gender.value, 'M');
    assert.strictEqual(fields.dateOfBirth.value, '2006-08-26');
    assert.strictEqual(fields.dateOfExpiry.value, '2036-06-29');
    assert.ok(fields.fullName.value.includes('PATHAK') && fields.fullName.value.includes('PARTH'));
    assert.strictEqual(fields.surname.value, 'PATHAK');
    assert.strictEqual(fields.givenNames.value, 'PARTH');
    assert.strictEqual(fields.personalNumber.value, '3067652860226');
    assert.strictEqual(fields.mrzValidation.value.isValid, true);
    assert.strictEqual(fields.mrz_passport_number.value, 'AT983807');
    assert.strictEqual(fields.mrz_name.value, 'PARTH PATHAK');
    assert.strictEqual(fields.mrz_nationality.value, 'IND');
    assert.strictEqual(fields.mrzValidation.value.docNumberCheck.valid, true);
    assert.strictEqual(fields.mrzValidation.value.dobCheck.valid, true);
    assert.strictEqual(fields.mrzValidation.value.expiryCheck.valid, true);
  });

  test('Old Format Indian Passport MRZ Parsing (Image 2)', () => {
    const text = `
P<INDPATHAK<<MAULIKKUMAR<ARUNKUMAR<<<<<<<<<<<
E7251023<2IND8101246M13111303<<<<<<<<<<<<<<2
    `.trim();

    const fields = PassportParser.parse(text);

    assert.strictEqual(fields.passportNumber.value, 'E7251023');
    assert.strictEqual(fields.passportFormat.value, 'OLD_FORMAT');
    assert.ok(fields.nationality.value === 'INDIAN' || fields.nationality.value === 'IND');
    assert.strictEqual(fields.gender.value, 'M');
    assert.strictEqual(fields.dateOfBirth.value, '1981-01-24');
    assert.strictEqual(fields.dateOfExpiry.value, '2013-11-13');
    assert.ok(fields.fullName.value.includes('MAULIKKUMAR') && fields.fullName.value.includes('PATHAK'));
    assert.strictEqual(fields.surname.value, 'PATHAK');
    assert.strictEqual(fields.givenNames.value, 'MAULIKKUMAR ARUNKUMAR');
    assert.strictEqual(fields.mrzValidation.value.isValid, true);
    assert.strictEqual(fields.mrzValidation.value.docNumberCheck.valid, true);
    assert.strictEqual(fields.mrzValidation.value.dobCheck.valid, true);
    assert.strictEqual(fields.mrzValidation.value.expiryCheck.valid, true);
  });

  test('Common OCR digit confusions in numeric MRZ positions do not fail a genuine checksum', async () => {
    const validLine2 = 'AT983807<0IND0608266M36062963067652860226<36';
    const ocrLine2 = `${validLine2.slice(0, 13)}O${validLine2.slice(14)}`;
    const fields = PassportParser.parse(`P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<\n${ocrLine2}`);

    assert.equal(fields.dateOfBirth.value, '2006-08-26');
    assert.equal(fields.mrzValidation.value.isValid, true);
    assert.equal(fields.mrzValidation.value.dobCheck.valid, true);

    const validation = await validationService.validateDocument(fields, 'PASSPORT');
    assert.equal(validation.checks.mrzCheck.status, 'PASSED');
    assert.equal(validation.findings.some((finding) => finding.rule === 'ICAO_9303_CHECKSUM_FAILURE'), false);
  });

  test('Indian passport document-number OCR ambiguity is corrected only by a unique ICAO checksum match', () => {
    const line2 = 'E7O51023<0IND8101246M13111303<<<<<<<<<<<<<<2';
    const fields = PassportParser.parse(`P<INDPATHAK<<MAULIKKUMAR<ARUNKUMAR<<<<<<<<<<<\n${line2}`);

    assert.equal(fields.passportNumber.value, 'E7051023');
    assert.equal(fields.mrzValidation.value.docNumberCheck.valid, true);
    assert.equal(fields.mrzLines.value[1].slice(0, 10), 'E7051023<0');
  });

  test('A zero document-number check digit is not accepted when ICAO expects another digit', () => {
    const validLine2 = 'AT983807<0IND0608266M36062963067652860226<36';
    const invalidLine2 = `${validLine2.slice(0, 9)}9${validLine2.slice(10)}`;
    const fields = PassportParser.parse(`P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<\n${invalidLine2}`);

    assert.equal(fields.mrzValidation.value.docNumberCheck.expected, '0');
    assert.equal(fields.mrzValidation.value.docNumberCheck.actual, '9');
    assert.equal(fields.mrzValidation.value.docNumberCheck.valid, false);
    assert.equal(fields.mrzValidation.value.isValid, false);
  });

  test('New Format Indian Passport Visual Inspection Zone Layout', () => {
    const text = `
type: P  Code: IND  Nationality: INDIAN  Passport No.: AT983807
Surname: PATHAK
Given Name: PARTH
Date of Birth: 26/08/2006  Sex: M
Place of Birth: AHMEDABAD
Place of Issue: AHMEDABAD
Date of Issue: 30/06/2026
Date of Expiry: 29/06/2036
P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<
AT983807<0IND0608266M36062963067652860226<36
    `.trim();

    const fields = PassportParser.parse(text);
    assert.strictEqual(fields.passportNumber.value, 'AT983807');
    assert.strictEqual(fields.passportFormat.value, 'NEW_FORMAT');
    assert.ok(fields.nationality.value === 'INDIAN' || fields.nationality.value === 'IND');
    assert.strictEqual(fields.dateOfBirth.value, '2006-08-26');
    assert.strictEqual(fields.dateOfExpiry.value, '2036-06-29');
    assert.strictEqual(fields.gender.value, 'M');
    assert.strictEqual(fields.placeOfBirth.value, 'AHMEDABAD');
    assert.strictEqual(fields.placeOfIssue.value, 'AHMEDABAD');
  });

  test('Old Format Indian Passport Visual Inspection Zone Layout', () => {
    const text = `
type: P  Country Code: IND  Passport No.: E7251023
Surname: PATHAK
Given Name: MAULIKKUMAR ARUNKUMAR
Nationality: INDIAN  Sex: M  Date of Birth: 24/01/1981
Place of Birth: AHMEDABAD
Place of issue: AHMEDABAD
Date of Issue: 14/11/2003  Date of Expiry: 13/11/2013
P<INDPATHAK<<MAULIKKUMAR<ARUNKUMAR<<<<<<<<<<<
E7251023<2IND8101246M13111303<<<<<<<<<<<<<<2
    `.trim();

    const fields = PassportParser.parse(text);
    assert.strictEqual(fields.passportNumber.value, 'E7251023');
    assert.strictEqual(fields.passportFormat.value, 'OLD_FORMAT');
    assert.ok(fields.nationality.value === 'INDIAN' || fields.nationality.value === 'IND');
    assert.strictEqual(fields.dateOfBirth.value, '1981-01-24');
    assert.strictEqual(fields.dateOfExpiry.value, '2013-11-13');
    assert.strictEqual(fields.gender.value, 'M');
    assert.strictEqual(fields.placeOfBirth.value, 'AHMEDABAD');
    assert.strictEqual(fields.placeOfIssue.value, 'AHMEDABAD');
  });

  test('DocumentValidationService validates New Format Indian Passport without false mismatch', async () => {
    const extractedFields = {
      passport_number: { value: 'AT983807' },
      name: { value: 'PATHAK PARTH' },
      nationality: { value: 'IND' },
      date_of_birth: { value: '2006-08-26' },
      date_of_expiry: { value: '2036-06-29' },
      gender: { value: 'M' },
      visual_passport_number: { value: 'AT983807' },
      visual_name: { value: 'PARTH PATHAK' },
      visual_nationality: { value: 'INDIAN' },
      visual_date_of_birth: { value: '26/08/2006' },
      visual_date_of_expiry: { value: '29/06/2036' },
      visual_gender: { value: 'M' },
      mrzLines: {
        value: [
          'P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<',
          'AT983807<0IND0608266M36062963067652860226<36',
        ],
      },
    };

    const result = await validationService.validateDocument(extractedFields, 'PASSPORT');
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.checks.crossFieldConsistency.status, 'CONSISTENT');
    assert.strictEqual(result.checks.mrzCheck.status, 'PASSED');
  });

  test('DocumentValidationService correctly fails passport with white paint / missing MRZ', async () => {
    const extractedFields = {
      passport_number: { value: 'AT983807' },
      name: { value: 'PARTH PATHAK' },
      nationality: { value: 'INDIAN' },
      date_of_birth: { value: '2006-08-26' },
      date_of_expiry: { value: '2036-06-29' },
      gender: { value: 'M' },
      visual_passport_number: { value: 'AT983807' },
      visual_name: { value: 'PARTH PATHAK' },
      visual_nationality: { value: 'INDIAN' },
      visual_date_of_birth: { value: '26/08/2006' },
      visual_date_of_expiry: { value: '29/06/2036' },
      visual_gender: { value: 'M' },
      mrzLines: { value: [] }, // Obscured / painted over
    };

    const result = await validationService.validateDocument(extractedFields, 'PASSPORT');
    assert.strictEqual(result.isValid, false);
    assert.strictEqual(result.checks.mrzCheck.status, 'FAILED');
    const hasMissingMrzFactor = result.findings.some(f => f.rule === 'MISSING_MRZ_LINES');
    assert.strictEqual(hasMissingMrzFactor, true);
  });

  test('DocumentValidationService correctly fails passport with tampered MRZ checksum', async () => {
    const extractedFields = {
      passport_number: { value: 'AT983807' },
      name: { value: 'PATHAK PARTH' },
      nationality: { value: 'IND' },
      date_of_birth: { value: '2006-08-26' },
      date_of_expiry: { value: '2036-06-29' },
      gender: { value: 'M' },
      visual_passport_number: { value: 'AT983807' },
      visual_name: { value: 'PARTH PATHAK' },
      visual_nationality: { value: 'INDIAN' },
      visual_date_of_birth: { value: '26/08/2006' },
      visual_date_of_expiry: { value: '29/06/2036' },
      visual_gender: { value: 'M' },
      mrzLines: {
        value: [
          'P<INDPATHAK<<PARTH<<<<<<<<<<<<<<<<<<<<<<<<<<<',
          'AT983807<9IND0608266M36062963067652860226<36', // Tampered check digit '9' instead of '0'
        ],
      },
    };

    const result = await validationService.validateDocument(extractedFields, 'PASSPORT');
    assert.strictEqual(result.isValid, false);
    assert.strictEqual(result.checks.mrzCheck.status, 'FAILED');
    const hasChecksumFactor = result.findings.some(f => f.rule === 'ICAO_9303_CHECKSUM_FAILURE');
    assert.strictEqual(hasChecksumFactor, true);
  });

  test('DocumentValidationService validates Old Format Indian Passport without false mismatch', async () => {
    const extractedFields = {
      passport_number: { value: 'E7251023' },
      name: { value: 'PATHAK MAULIKKUMAR ARUNKUMAR' },
      nationality: { value: 'IND' },
      date_of_birth: { value: '1981-01-24' },
      date_of_expiry: { value: '2030-11-13' }, // future date for active passport test
      gender: { value: 'M' },
      visual_passport_number: { value: 'E7251023' },
      visual_name: { value: 'MAULIKKUMAR ARUNKUMAR PATHAK' },
      visual_nationality: { value: 'INDIAN' },
      visual_date_of_birth: { value: '24/01/1981' },
      visual_date_of_expiry: { value: '13/11/2030' },
      visual_gender: { value: 'M' },
      mrzLines: {
        value: [
          'P<INDPATHAK<<MAULIKKUMAR<ARUNKUMAR<<<<<<<<<<<',
          'E7251023<2IND8101246M30111353<<<<<<<<<<<<<<2',
        ],
      },
    };

    const result = await validationService.validateDocument(extractedFields, 'PASSPORT');
    assert.strictEqual(result.isValid, true);
    assert.strictEqual(result.checks.crossFieldConsistency.status, 'CONSISTENT');
  });
});

after(async () => {
  await db.close();
});
