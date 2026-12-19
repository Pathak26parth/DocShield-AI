// src/repositories/policy.repository.js
import { db } from '../database/db.js';

export class PolicyRepository {
  async findAll() {
    return db.query(
      `SELECT p.policy_key, p.policy_value, p.updated_by, p.updated_at,
              u.name AS updated_by_name, u.email AS updated_by_email
       FROM policies p
       LEFT JOIN users u ON u.id = p.updated_by;`
    );
  }

  async upsert(key, value, updatedBy) {
    await db.execute(
      `INSERT INTO policies (policy_key, policy_value, updated_by, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE
         policy_value = VALUES(policy_value),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP;`,
      [key, String(value), updatedBy || null]
    );
  }
}

export const policyRepository = new PolicyRepository();
