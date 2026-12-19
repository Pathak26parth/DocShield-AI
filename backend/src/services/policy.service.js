// src/services/policy.service.js
import {
  POLICY_DEFINITIONS,
  LIVENESS_STRICTNESS_LEVELS,
  validatePolicyValue,
} from '../config/policyDefaults.js';
import { policyRepository } from '../repositories/policy.repository.js';
import { auditService } from './audit.service.js';
import { AUDIT_ACTIONS } from '../config/constants.js';
import { AppError } from '../errors/AppError.js';

const CACHE_TTL_MS = 10_000;

export class PolicyService {
  constructor() {
    this._cache = null;
    this._cacheAt = 0;
  }

  invalidateCache() {
    this._cache = null;
    this._cacheAt = 0;
  }

  async getEffectivePolicies(forceRefresh = false) {
    if (!forceRefresh && this._cache && Date.now() - this._cacheAt < CACHE_TTL_MS) {
      return this._cache;
    }

    let rows = [];
    try {
      rows = await policyRepository.findAll();
    } catch {
      rows = [];
    }

    const rowMap = new Map(rows.map((r) => [r.policy_key, r]));
    const effective = {};

    for (const [key, def] of Object.entries(POLICY_DEFINITIONS)) {
      const row = rowMap.get(key);
      let value = def.defaultValue;
      let source = 'default';
      if (row) {
        const checked = validatePolicyValue(key, row.policy_value);
        if (checked.valid) {
          value = checked.value;
          source = 'database';
        }
      }

      effective[key] = {
        key,
        label: def.label,
        description: def.description,
        type: def.type,
        value,
        defaultValue: def.defaultValue,
        min: def.min ?? null,
        max: def.max ?? null,
        step: def.step ?? null,
        allowedValues: def.allowedValues ?? null,
        source,
        updatedBy: row?.updated_by || null,
        updatedByName: row?.updated_by_name || null,
        updatedByEmail: row?.updated_by_email || null,
        updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      };
    }

    effective.livenessConfig =
      LIVENESS_STRICTNESS_LEVELS[effective.liveness_strictness.value] ||
      LIVENESS_STRICTNESS_LEVELS.STRICT;

    this._cache = effective;
    this._cacheAt = Date.now();
    return effective;
  }

  async updatePolicies(updates = {}, actorUserId, reqMeta = {}) {
    if (!updates || typeof updates !== 'object' || Object.keys(updates).length === 0) {
      throw AppError.badRequest('At least one policy key must be supplied', 'POLICY_UPDATE_EMPTY');
    }

    const current = await this.getEffectivePolicies(true);
    const validatedChanges = [];

    for (const [key, rawValue] of Object.entries(updates)) {
      if (!POLICY_DEFINITIONS[key]) {
        throw AppError.badRequest(`Unknown policy key: ${key}`, 'POLICY_KEY_INVALID');
      }
      const checked = validatePolicyValue(key, rawValue);
      if (!checked.valid) {
        throw AppError.badRequest(checked.error, 'POLICY_VALUE_OUT_OF_RANGE');
      }
      const prevValue = current[key].value;
      if (prevValue !== checked.value) {
        validatedChanges.push({ key, before: prevValue, after: checked.value });
      }
    }

    for (const change of validatedChanges) {
      await policyRepository.upsert(change.key, change.after, actorUserId);
    }

    this.invalidateCache();

    if (validatedChanges.length > 0) {
      await auditService.log({
        actorUserId,
        action: AUDIT_ACTIONS.POLICY_UPDATED,
        resourceType: 'policy',
        resourceId: validatedChanges.map((c) => c.key).join(','),
        ipAddress: reqMeta.ip,
        userAgent: reqMeta.userAgent,
        metadata: {
          changes: validatedChanges,
        },
      });
    }

    return this.getEffectivePolicies(true);
  }
}

export const policyService = new PolicyService();
