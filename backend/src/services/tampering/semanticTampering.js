import {
  SEMANTIC_CHECKSUM_SCORE,
  SEMANTIC_FIELD_OVERLAP_MIN_AREA,
  SEMANTIC_FIELD_PAIRS,
  SEMANTIC_MISMATCH_DISTANCE_THRESHOLD,
  SEMANTIC_MISMATCH_SCORE,
  SEMANTIC_MIN_COMPARABLE_LENGTH,
  SEMANTIC_OCR_CONFUSIONS,
  SEMANTIC_PIXEL_MISMATCH_SCORE,
} from '../../config/semanticTampering.config.js';

const valueOf = (fields, keys) => {
  for (const key of keys) {
    const value = fields?.[key]?.value ?? fields?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
};

const canonicalize = (value, field) => {
  let text = String(value || '').toUpperCase().replace(/</g, ' ');
  if (field === 'gender') text = text.trim().slice(0, 1);
  text = [...text].map((char) => SEMANTIC_OCR_CONFUSIONS[char] || char).join('');
  const tokens = text.match(/[A-Z0-9]+/g) || [];
  return field === 'name' ? tokens.sort().join('') : tokens.join('');
};

const normalizedDistance = (left, right) => {
  const rows = left.length + 1;
  const columns = right.length + 1;
  let previous = Array.from({ length: columns }, (_, index) => index);
  for (let row = 1; row < rows; row += 1) {
    const current = [row];
    for (let column = 1; column < columns; column += 1) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length] / Math.max(left.length, right.length, 1);
};

const strictDateIsImpossible = (value) => {
  const text = String(value || '').trim();
  let year; let month; let day;
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) [, year, month, day] = match;
  else {
    match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (match) [, day, month, year] = match;
    else return false;
  }
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  return parsed.getFullYear() !== Number(year) || parsed.getMonth() !== Number(month) - 1 || parsed.getDate() !== Number(day);
};

const mrzLinesFrom = (fields) => {
  const raw = fields?.mrzLines?.value ?? fields?.mrz_lines?.value ?? fields?.mrzLines ?? fields?.mrz_lines;
  if (Array.isArray(raw)) return raw.map((line) => String(line).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return [];
};

const validVerhoeff = (digits) => {
  const multiplication = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  ];
  const permutation = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
  ];
  let checksum = 0;
  const reversed = [...digits].reverse();
  reversed.forEach((digit, index) => { checksum = multiplication[checksum][permutation[index % 8][Number(digit)]]; });
  return checksum === 0;
};

const rectangleFromRegion = (region) => {
  const box = region?.bounding_box || region?.boundingBox;
  if (box && Number.isFinite(box.x) && Number.isFinite(box.y)) {
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }
  const points = box?.points;
  if (!Array.isArray(points) || !points.length) return null;
  const xs = points.map((point) => Number(point[0])).filter(Number.isFinite);
  const ys = points.map((point) => Number(point[1])).filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), page: Number(region.page) || 1 };
};

const fieldBox = (field, value, ocrRegions) => {
  const sourceText = field?.source_text || field?.sourceText || value;
  const target = canonicalize(sourceText, 'text');
  if (!target) return null;
  const targetTokens = target.match(/[A-Z0-9]{3,}/g) || [];
  const region = (ocrRegions || []).find((candidate) => {
    const candidateText = canonicalize(candidate?.text || '', 'text');
    return candidateText && (candidateText.includes(target) || target.includes(candidateText) || targetTokens.some((token) => candidateText.includes(token)));
  });
  return rectangleFromRegion(region);
};

const overlaps = (first, second) => {
  if (!first || !second) return false;
  if (first.page && second.page && first.page !== second.page) return false;
  const width = Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x));
  const height = Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y));
  return width * height >= SEMANTIC_FIELD_OVERLAP_MIN_AREA;
};

export function buildSemanticTamperEvidence(fields = {}, ocrRegions = [], forensicRegions = []) {
  const semanticTamperSignals = [];
  const fieldTamperRisk = [];

  for (const pair of SEMANTIC_FIELD_PAIRS) {
    const mrzValue = valueOf(fields, pair.mrz);
    const visualValue = valueOf(fields, pair.visual);
    if (!mrzValue || !visualValue) continue;
    const normalizedMrz = canonicalize(mrzValue, pair.field);
    const normalizedVisual = canonicalize(visualValue, pair.field);
    if (Math.min(normalizedMrz.length, normalizedVisual.length) < SEMANTIC_MIN_COMPARABLE_LENGTH) continue;
    const mismatch = normalizedDistance(normalizedMrz, normalizedVisual) > SEMANTIC_MISMATCH_DISTANCE_THRESHOLD;
    const visualKey = pair.visual.find((key) => fields[key]);
    const box = fieldBox(fields[visualKey], visualValue, ocrRegions);
    const pixelSignal = (forensicRegions || []).some((region) => overlaps(box, region));
    const riskLevel = mismatch && pixelSignal ? 'HIGH' : mismatch || pixelSignal ? 'MEDIUM' : 'LOW';
    fieldTamperRisk.push({ field: pair.field, bbox: box, mismatch, pixel_signal: pixelSignal, risk_level: riskLevel });
    if (mismatch) {
      semanticTamperSignals.push({
        code: pair.rule,
        field: pair.field,
        severity: pixelSignal ? 'HIGH' : 'MEDIUM',
        score: pixelSignal ? SEMANTIC_PIXEL_MISMATCH_SCORE : SEMANTIC_MISMATCH_SCORE,
        bbox: box,
        pixel_signal_over_field: pixelSignal,
        evidence: `Visual zone ${pair.field.replace(/_/g, ' ')} differs from the MRZ field.`,
      });
    }
  }

  const lines = mrzLinesFrom(fields);
  const mrzValidation = fields?.mrzValidation?.value ?? fields?.mrzValidation;
  if (lines.length >= 2 && mrzValidation?.isValid === false) {
    semanticTamperSignals.push({
      code: 'ICAO_9303_CHECKSUM_FAILURE', field: 'mrz', severity: 'MEDIUM',
      score: SEMANTIC_CHECKSUM_SCORE, bbox: null, pixel_signal_over_field: false,
      evidence: 'MRZ check digit validation failed.',
    });
  }

  const aadhaar = valueOf(fields, ['id_number', 'idNumber', 'aadhaarNumber'])?.replace(/\s/g, '');
  if (/^[2-9]\d{11}$/.test(aadhaar || '') && !validVerhoeff(aadhaar)) {
    semanticTamperSignals.push({
      code: 'VERHOEFF_CHECKSUM_FAILURE', field: 'id_number', severity: 'MEDIUM',
      score: SEMANTIC_CHECKSUM_SCORE,
      bbox: fieldBox(fields.id_number || fields.idNumber, aadhaar, ocrRegions),
      pixel_signal_over_field: false, evidence: 'Aadhaar Verhoeff check digit validation failed.',
    });
  }

  for (const [field, keys] of [
    ['date_of_birth', ['dateOfBirth', 'date_of_birth']],
    ['date_of_expiry', ['dateOfExpiry', 'date_of_expiry']],
  ]) {
    const values = [...new Set(keys.map((key) => valueOf(fields, [key])).filter(Boolean))];
    const invalidValue = values.find(strictDateIsImpossible);
    if (invalidValue) {
      semanticTamperSignals.push({
        code: 'IMPOSSIBLE_DATE', field,
        severity: 'MEDIUM', score: SEMANTIC_CHECKSUM_SCORE,
        bbox: fieldBox(fields[keys.find((key) => fields[key])], invalidValue, ocrRegions), pixel_signal_over_field: false,
        evidence: `The extracted ${field.replace(/_/g, ' ')} is not a valid calendar date.`,
      });
    }
  }

  return { semanticTamperSignals, fieldTamperRisk };
}

