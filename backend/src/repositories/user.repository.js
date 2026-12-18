// src/repositories/user.repository.js
import crypto from 'crypto';
import { db } from '../database/db.js';

export class UserRepository {
  async findById(id) {
    const sql = `
      SELECT id, name, email, password_hash, avatar_url, status, email_verified,
             last_login_at, created_at, updated_at
      FROM users
      WHERE id = ?;
    `;
    return db.queryOne(sql, [id]);
  }

  async findByEmail(email) {
    const sql = `
      SELECT id, name, email, password_hash, avatar_url, status, email_verified,
             last_login_at, created_at, updated_at
      FROM users
      WHERE email = ?;
    `;
    return db.queryOne(sql, [email.toLowerCase().trim()]);
  }

  async create(user) {
    const sql = `
      INSERT INTO users (id, name, email, password_hash, avatar_url, status, email_verified)
      VALUES (?, ?, ?, ?, ?, ?, ?);
    `;
    const id = user.id || crypto.randomUUID();
    const status = user.status || 'ACTIVE';
    const emailVerified = user.emailVerified ?? false;

    await db.execute(sql, [
      id,
      user.name,
      user.email.toLowerCase().trim(),
      user.passwordHash,
      user.avatarUrl || null,
      status,
      emailVerified,
    ]);

    const created = await this.findById(id);
    if (!created) {
      throw new Error('Failed to retrieve newly created user');
    }
    return created;
  }

  async update(id, updates) {
    const fields = [];
    const values = [];

    if (updates.name !== undefined) {
      fields.push('name = ?');
      values.push(updates.name);
    }
    if (updates.avatarUrl !== undefined) {
      fields.push('avatar_url = ?');
      values.push(updates.avatarUrl);
    }
    if (updates.status !== undefined) {
      fields.push('status = ?');
      values.push(updates.status);
    }
    if (updates.emailVerified !== undefined) {
      fields.push('email_verified = ?');
      values.push(updates.emailVerified);
    }

    if (fields.length === 0) return this.findById(id);

    values.push(id);
    const sql = `UPDATE users SET ${fields.join(', ')} WHERE id = ?;`;
    await db.execute(sql, values);

    return this.findById(id);
  }

  async updatePassword(id, passwordHash) {
    const sql = 'UPDATE users SET password_hash = ? WHERE id = ?;';
    await db.execute(sql, [passwordHash, id]);
  }

  async updateLastLogin(id) {
    const sql = 'UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?;';
    await db.execute(sql, [id]);
  }

  async delete(id) {
    const sql = 'DELETE FROM users WHERE id = ?;';
    const result = await db.execute(sql, [id]);
    return result.affectedRows > 0;
  }

  async list(page = 1, limit = 10, search = null) {
    const offset = (page - 1) * limit;
    let whereClause = '';
    const params = [];

    if (search && search.trim() !== '') {
      whereClause = 'WHERE name LIKE ? OR email LIKE ?';
      const term = `%${search.trim()}%`;
      params.push(term, term);
    }

    const countSql = `SELECT COUNT(*) AS count FROM users ${whereClause};`;
    const countRow = await db.queryOne(countSql, params);
    const total = countRow ? countRow.count : 0;

    const listSql = `
      SELECT id, name, email, password_hash, avatar_url, status, email_verified,
             last_login_at, created_at, updated_at
      FROM users
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?;
    `;
    const listParams = [...params, limit, offset];
    const users = await db.query(listSql, listParams);

    return { users, total };
  }

  async getUserRolesAndPermissions(userId) {
    if (!userId) return { roles: [], permissions: [] };

    const roleRows = await db.query(
      `SELECT DISTINCT r.slug
       FROM user_roles ur
       INNER JOIN roles r ON ur.role_id = r.id
       WHERE ur.user_id = ?;`,
      [userId]
    );
    const roles = roleRows.map((r) => r.slug);

    if (roles.length === 0) {
      return { roles: [], permissions: [] };
    }

    const permRows = await db.query(
      `SELECT DISTINCT p.slug
       FROM user_roles ur
       INNER JOIN role_permissions rp ON ur.role_id = rp.role_id
       INNER JOIN permissions p ON rp.permission_id = p.id
       WHERE ur.user_id = ?;`,
      [userId]
    );
    const permissions = permRows.map((p) => p.slug);

    return { roles, permissions };
  }

  async getRolesForUsers(userIds = []) {
    if (!userIds || userIds.length === 0) return new Map();

    const placeholders = userIds.map(() => '?').join(',');
    const rows = await db.query(
      `SELECT ur.user_id, r.slug
       FROM user_roles ur
       INNER JOIN roles r ON ur.role_id = r.id
       WHERE ur.user_id IN (${placeholders});`,
      userIds
    );

    const roleMap = new Map();
    for (const row of rows) {
      if (!roleMap.has(row.user_id)) roleMap.set(row.user_id, []);
      roleMap.get(row.user_id).push(row.slug);
    }
    return roleMap;
  }

  async assignRolesBySlug(userId, roleSlugs = []) {
    if (!userId || !Array.isArray(roleSlugs) || roleSlugs.length === 0) return;

    const placeholders = roleSlugs.map(() => '?').join(',');
    const roleRows = await db.query(
      `SELECT id FROM roles WHERE slug IN (${placeholders});`,
      roleSlugs
    );
    for (const row of roleRows) {
      await db.execute(
        'INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?);',
        [userId, row.id]
      );
    }
  }
}

export const userRepository = new UserRepository();
