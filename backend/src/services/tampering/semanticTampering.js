import {
  SEMANTIC_CHECKSUM_SCORE,
  SEMANTIC_FIELD_OVERLAP_MIN_AREA,
  SEMANTIC_FIELD_PAIRS,
  SEMANTIC_MISMATCH_DISTANCE_THRESHOLD,
  SEMANTIC_MISMATCH_SCORE,
  SEMANTIC_MIN_COMPARABLE_LENGTH,
  SEMANTIC_MIN_OCR_CONFIDENCE,
  SEMANTIC_OCR_CONFUSIONS,
  SEMANTIC_PIXEL_MISMATCH_SCORE,
} from '../../config/semanticTampering.config.js';

const fieldOf = (fields, keys) => {
  for (const key of keys) {
    const value = fields?.[key];
    if (value?.value != null && String(value.value).trim()) return value;
    if (typeof value === 'string' && value.trim()) return { value: value.trim() };
  }
  return null;
};

const valueOf = (fields, keys) => {
  const field = fieldOf(fields, keys);
  const value = field?.value;
  if (value != null && String(value).trim()) return String(value).trim();
  for (const key of keys) {
    const value = fields?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
};

const confidenceOf = (field) => {
  const raw = field?.confidence ?? field?.ocr_confidence ?? field?.ocrConfidence;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const normalized = parsed > 1 && parsed <= 100 ? parsed / 100 : parsed;
  return normalized <= 1 ? normalized : null;
};

const hasHighOcrConfidence = (field) => {
  const confidence = confidenceOf(field);
  return confidence !== null && confidence >= SEMANTIC_MIN_OCR_CONFIDENCE;
};

const canonicalize = (value, field) => {
  let text = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/</g, ' ');
  if (field === 'gender') text = text.trim().slice(0, 1);
  text = [...text].map((char) => SEMANTIC_OCR_CONFUSIONS[char] || char).join('');
  const tokens = text.match(/[A-Z0-9]+/g) || [];
  return field === 'name' ? tokens.sort().join('') : tokens.join('');
};

const nameTokens = (value) => {
  const text = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/</g, ' ');
  return new Set([...text]
    .map((character) => SEMANTIC_OCR_CONFUSIONS[character] || character)
    .join('')
    .match(/[A-Z0-9]+/g)
    ?.filter((token) => token.length > 1) || []);
};

const validIsoDate = (year, month, day) => {
  const y = Number(year); const m = Number(month); const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(y, m - 1, d);
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const dateCandidates = (value) => {
  const text = [...String(value || '').trim().toUpperCase()]
    .map((character) => SEMANTIC_OCR_CONFUSIONS[character] || character)
    .join('');
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    const iso = validIsoDate(match[1], match[2], match[3]);
    return iso ? new Set([iso]) : new Set();
  }

  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) {
    const iso = validIsoDate(match[3], match[2], match[1]);
    return iso ? new Set([iso]) : new Set();
  }

  match = text.match(/^(\d{1,2})[\s-]([A-Z]{3})[\s-](\d{4})$/);
  if (match) {
    const month = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }[match[2]];
    const iso = month ? validIsoDate(match[3], month, match[1]) : null;
    return iso ? new Set([iso]) : new Set();
  }

  if (/^\d{6}$/.test(text)) {
    const yy = Number(text.slice(0, 2));
    const month = Number(text.slice(2, 4));
    const day = Number(text.slice(4, 6));
    return new Set([1900 + yy, 2000 + yy]
      .map((year) => validIsoDate(year, month, day))
      .filter(Boolean));
  }

  if (/^\d{8}$/.test(text)) {
    const isoLike = Number(text.slice(0, 4)) >= 1900 && Number(text.slice(0, 4)) <= 2099
      ? validIsoDate(text.slice(0, 4), text.slice(4, 6), text.slice(6, 8))
      : validIsoDate(text.slice(4, 8), text.slice(2, 4), text.slice(0, 2));
    return isoLike ? new Set([isoLike]) : new Set();
  }
  return new Set();
};

const datesMatch = (left, right) => {
  const first = dateCandidates(left);
  const second = dateCandidates(right);
  if (!first.size || !second.size) return null;
  return [...first].some((date) => second.has(date));
};

const normalizedNationality = (value) => {
  const raw = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const aliases = {
    IND: 'IND', INDIAN: 'IND', INDIA: 'IND',
    USA: 'USA', US: 'USA', UNITEDSTATES: 'USA', AMERICAN: 'USA',
    GBR: 'GBR', UK: 'GBR', UNITEDKINGDOM: 'GBR', BRITISH: 'GBR',
    CAN: 'CAN', CANADA: 'CAN', CANADIAN: 'CAN',
    AUS: 'AUS', AUSTRALIA: 'AUS', AUSTRALIAN: 'AUS',
    NZL: 'NZL', NEWZEALAND: 'NZL', NEWZEALANDER: 'NZL',
  };
  const text = canonicalize(raw, 'text');
  return aliases[raw] || aliases[text] || text;
};

const valuesMatch = (left, right, field) => {
  if (field === 'date_of_birth' || field === 'date_of_expiry') return datesMatch(left, right);
  if (field === 'nationality') return normalizedNationality(left) === normalizedNationality(right);
  if (field === 'name') {
    const leftTokens = nameTokens(left);
    const rightTokens = nameTokens(right);
    if (!leftTokens.size || !rightTokens.size) return null;
    // MRZ names may omit middle names or use a different order. Treat a
    // subset as consistent, but do not let one shared given name hide a
    // conflicting surname or other token when both sides contain extra data.
    const leftIsSubset = [...leftTokens].every((token) => rightTokens.has(token));
    const rightIsSubset = [...rightTokens].every((token) => leftTokens.has(token));
    return leftIsSubset || rightIsSubset;
  }
  const normalizedLeft = canonicalize(left, field);
  const normalizedRight = canonicalize(right, field);
  if (Math.min(normalizedLeft.length, normalizedRight.length) < SEMANTIC_MIN_COMPARABLE_LENGTH) return null;
  return normalizedDistance(normalizedLeft, normalizedRight) <= SEMANTIC_MISMATCH_DISTANCE_THRESHOLD;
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
    const mrzField = fieldOf(fields, pair.mrz);
    const visualField = fieldOf(fields, pair.visual);
    const mrzValue = mrzField?.value;
    const visualValue = visualField?.value;
    if (!mrzValue || !visualValue) continue;
    const hasExplicitMrzValue = pair.mrz.some((key) => key.startsWith('mrz_') && fieldOf(fields, [key]));
    if (!hasExplicitMrzValue && mrzLinesFrom(fields).length < 2) continue;
    const normalizedMrz = canonicalize(mrzValue, pair.field);
    const normalizedVisual = canonicalize(visualValue, pair.field);
    if (pair.field !== 'name' && pair.field !== 'date_of_birth' && pair.field !== 'date_of_expiry' && pair.field !== 'nationality'
      && Math.min(normalizedMrz.length, normalizedVisual.length) < SEMANTIC_MIN_COMPARABLE_LENGTH) continue;
    const mrzConfidence = confidenceOf(mrzField);
    const visualConfidence = confidenceOf(visualField);
    const confidenceSufficient = hasHighOcrConfidence(mrzField) && hasHighOcrConfidence(visualField);
    const matches = valuesMatch(mrzValue, visualValue, pair.field);
    const mismatch = confidenceSufficient && matches === false;
    const visualKey = pair.visual.find((key) => fields[key]);
    const box = fieldBox(fields[visualKey], visualValue, ocrRegions);
    const pixelSignal = (forensicRegions || []).some((region) => overlaps(box, region));
    const riskLevel = mismatch && pixelSignal ? 'HIGH' : mismatch || pixelSignal ? 'MEDIUM' : 'LOW';
    fieldTamperRisk.push({
      field: pair.field,
      bbox: box,
      mismatch,
      ocr_confidence: { mrz: mrzConfidence, visual: visualConfidence },
      confidence_sufficient: confidenceSufficient,
      pixel_signal: pixelSignal,
      risk_level: riskLevel,
    });
    if (mismatch) {
      semanticTamperSignals.push({
        code: pair.rule,
        field: pair.field,
        severity: pixelSignal ? 'HIGH' : 'MEDIUM',
        score: pixelSignal ? SEMANTIC_PIXEL_MISMATCH_SCORE : SEMANTIC_MISMATCH_SCORE,
        confirmed: Boolean(pixelSignal && confidenceSufficient),
        ocr_confidence: { mrz: mrzConfidence, visual: visualConfidence },
        bbox: box,
        pixel_signal_over_field: pixelSignal,
        evidence: `Visual zone ${pair.field.replace(/_/g, ' ')} differs from the MRZ field.`,
      });
    }
  }

  const lines = mrzLinesFrom(fields);
  const mrzValidation = fields?.mrzValidation?.value ?? fields?.mrzValidation;
  const mrzLinesField = fieldOf(fields, ['mrzLines', 'mrz_lines']);
  if (lines.length >= 2 && hasHighOcrConfidence(mrzLinesField) && mrzValidation?.isValid === false) {
    semanticTamperSignals.push({
      code: 'ICAO_9303_CHECKSUM_FAILURE', field: 'mrz', severity: 'MEDIUM',
      score: SEMANTIC_CHECKSUM_SCORE, bbox: null, pixel_signal_over_field: false, confirmed: true,
      evidence: 'MRZ check digit validation failed.',
    });
  }

  const aadhaarField = fieldOf(fields, ['id_number', 'idNumber', 'aadhaarNumber']);
  const aadhaar = aadhaarField?.value == null ? null : String(aadhaarField.value).replace(/\s/g, '');
  if (hasHighOcrConfidence(aadhaarField) && /^[2-9]\d{11}$/.test(aadhaar || '') && !validVerhoeff(aadhaar)) {
    semanticTamperSignals.push({
      code: 'VERHOEFF_CHECKSUM_FAILURE', field: 'id_number', severity: 'MEDIUM',
      score: SEMANTIC_CHECKSUM_SCORE,
      confirmed: true,
      bbox: fieldBox(fields.id_number || fields.idNumber, aadhaar, ocrRegions),
      pixel_signal_over_field: false, evidence: 'Aadhaar Verhoeff check digit validation failed.',
    });
  }

  for (const [field, keys] of [
    ['date_of_birth', ['dateOfBirth', 'date_of_birth']],
    ['date_of_expiry', ['dateOfExpiry', 'date_of_expiry']],
  ]) {
    const values = [...new Set(keys
      .map((key) => fieldOf(fields, [key]))
      .filter(hasHighOcrConfidence)
      .map((entry) => valueOf({ [keys[0]]: entry }, [keys[0]]))
      .filter(Boolean))];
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

export function enrichSemanticEvidenceWithForensicRegions(evidence, forensicRegions = []) {
  const fieldTamperRisk = (evidence?.fieldTamperRisk || []).map((fieldRisk) => {
    const pixelSignal = Boolean(fieldRisk.bbox) && forensicRegions.some((region) => overlaps(fieldRisk.bbox, region));
    const riskLevel = fieldRisk.mismatch && pixelSignal ? 'HIGH' : fieldRisk.mismatch || pixelSignal ? 'MEDIUM' : 'LOW';
    return { ...fieldRisk, pixel_signal: pixelSignal, risk_level: riskLevel };
  });
  const semanticTamperSignals = (evidence?.semanticTamperSignals || []).map((signal) => {
    const pixelSignal = Boolean(signal.bbox) && forensicRegions.some((region) => overlaps(signal.bbox, region));
    return {
      ...signal,
      pixel_signal_over_field: pixelSignal,
      severity: pixelSignal ? 'HIGH' : signal.severity,
      score: pixelSignal ? SEMANTIC_PIXEL_MISMATCH_SCORE : signal.score,
      confirmed: Boolean(signal.confirmed || (
        pixelSignal
          && Number(signal.ocr_confidence?.mrz) >= SEMANTIC_MIN_OCR_CONFIDENCE
          && Number(signal.ocr_confidence?.visual) >= SEMANTIC_MIN_OCR_CONFIDENCE
      )),
    };
  });
  return { semanticTamperSignals, fieldTamperRisk };
}

export function mergeSemanticTamperSignals(...signalLists) {
  const severityRank = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
  const unique = new Map();
  for (const signal of signalLists.flat()) {
    if (!signal || typeof signal !== 'object') continue;
    const key = `${signal.code || 'unknown'}:${signal.field || 'document'}`;
    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, signal);
      continue;
    }
    const preferNew = (severityRank[signal.severity] || 0) > (severityRank[existing.severity] || 0)
      || Number(signal.score || 0) > Number(existing.score || 0);
    unique.set(key, {
      ...(preferNew ? existing : signal),
      ...(preferNew ? signal : existing),
      score: Math.max(Number(existing.score) || 0, Number(signal.score) || 0),
      confirmed: Boolean(existing.confirmed || signal.confirmed),
      pixel_signal_over_field: Boolean(existing.pixel_signal_over_field || signal.pixel_signal_over_field),
      severity: (severityRank[existing.severity] || 0) >= (severityRank[signal.severity] || 0)
        ? existing.severity
        : signal.severity,
    });
  }
  return [...unique.values()];
}

