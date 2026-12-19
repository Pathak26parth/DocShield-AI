// src/config/policyDefaults.js
/**
 * Centralized defaults and validated bounds for enforced security & biometric policies.
 * Database rows in `policies` override these defaults strictly within validated ranges.
 */

export const LIVENESS_STRICTNESS_LEVELS = {
  STANDARD: {
    level: 'STANDARD',
    minClearFrames: 24,
    maxBlurRatio: 0.4,
    maxSpoofScore: 0.55,
    description: 'Standard checks (24+ clear frames, PAD spoof threshold <= 0.55)',
  },
  STRICT: {
    level: 'STRICT',
    minClearFrames: 30,
    maxBlurRatio: 0.33,
    maxSpoofScore: 0.45,
    description: 'Strict checks (30+ clear frames, PAD spoof threshold <= 0.45)',
  },
};

export const POLICY_DEFINITIONS = {
  face_match_threshold: {
    key: 'face_match_threshold',
    label: '1:1 Face Match Threshold',
    description: 'Minimum ArcFace cosine similarity required to grant a verified identity match.',
    type: 'number',
    defaultValue: 0.45,
    min: 0.30,
    max: 0.75,
    step: 0.05,
  },
  liveness_strictness: {
    key: 'liveness_strictness',
    label: 'Active Liveness Strictness',
    description: 'Controls required clear face frame count, blur tolerance, and PAD spoof cutoff.',
    type: 'enum',
    defaultValue: 'STRICT',
    allowedValues: ['STANDARD', 'STRICT'],
  },
  tampering_sensitivity: {
    key: 'tampering_sensitivity',
    label: 'Tampering Anomaly Sensitivity',
    description: 'Tampering score threshold (0-100 pts) above which scans escalate for review.',
    type: 'integer',
    defaultValue: 40,
    min: 20,
    max: 60,
    step: 5,
  },
  session_inactivity_timeout: {
    key: 'session_inactivity_timeout',
    label: 'Session Inactivity Timeout (minutes)',
    description: 'Inactivity window after which active access tokens expire and require re-login.',
    type: 'integer',
    defaultValue: 30,
    min: 5,
    max: 120,
    step: 5,
  },
};

export function validatePolicyValue(key, rawValue) {
  const def = POLICY_DEFINITIONS[key];
  if (!def) {
    return { valid: false, error: `Unknown policy key: ${key}` };
  }

  if (def.type === 'enum') {
    const val = String(rawValue).trim().toUpperCase();
    if (!def.allowedValues.includes(val)) {
      return {
        valid: false,
        error: `${key} must be one of: ${def.allowedValues.join(', ')}`,
      };
    }
    return { valid: true, value: val };
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    return { valid: false, error: `${key} must be a finite number` };
  }
  if (def.type === 'integer' && !Number.isInteger(num)) {
    return { valid: false, error: `${key} must be an integer` };
  }
  if (num < def.min || num > def.max) {
    return {
      valid: false,
      error: `${key} must be between ${def.min} and ${def.max}`,
    };
  }
  return { valid: true, value: def.type === 'number' ? Number(num.toFixed(4)) : num };
}
