// src/repositories/user.repository.js
import crypto from 'crypto';
import { db } from '../database/db.js';

export class UserRepository {
  async findById(id) {
    const sql = `
      SELECT id, name, email, password_hash, avatar_url, status, email_verified,
             last_login_at, last_active_at, created_at, updated_at
      FROM users
      WHERE id = ?;
    `;
    return db.queryOne(sql, [id]);
  }

  async findByEmail(email) {
    const sql = `
      SELECT id, name, email, password_hash, avatar_url, status, email_verified,
             last_login_at, last_active_at, created_at, updated_at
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
    const sql = 'UPDATE users SET last_login_at = CURRENT_TIMESTAMP, last_active_at = CURRENT_TIMESTAMP WHERE id = ?;';
    await db.execute(sql, [id]);
  }

  async touchLastActive(id) {
    const sql = 'UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?;';
    await db.execute(sql, [id]);
  }

  async delete(id) {
    const sql = 'DELETE FROM users WHERE id = ?;';
    const result = await db.execute(sql, [id]);
    return result.affectedRows > 0;
  }

  async list(page = 1, limit = 10, search = null, filters = {}) {
    const offset = (page - 1) * limit;
    const conditions = [];
    const params = [];

    if (search && search.trim() !== '') {
      conditions.push('(u.name LIKE ? OR u.email LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term);
    }

    if (filters.status) {
      conditions.push('u.status = ?');
      params.push(filters.status);
    }

    if (filters.role) {
      conditions.push(
        `EXISTS (
           SELECT 1 FROM user_roles ur
           INNER JOIN roles r ON ur.role_id = r.id
           WHERE ur.user_id = u.id AND r.slug = ?
         )`
      );
      params.push(filters.role);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*) AS count FROM users u ${whereClause};`;
    const countRow = await db.queryOne(countSql, params);
    const total = countRow ? countRow.count : 0;

    const listSql = `
      SELECT u.id, u.name, u.email, u.password_hash, u.avatar_url, u.status, u.email_verified,
             u.last_login_at, u.created_at, u.updated_at
      FROM users u
      ${whereClause}
      ORDER BY u.created_at DESC
      LIMIT ? OFFSET ?;
    `;
    const listParams = [...params, limit, offset];
    const users = await db.query(listSql, listParams);

    return { users, total };
  }

  async listRoles() {
    return db.query('SELECT id, name, slug, description, is_system FROM roles ORDER BY is_system DESC, name ASC;');
  }

  async findRoleBySlug(slug) {
    return db.queryOne('SELECT id, name, slug, description, is_system FROM roles WHERE slug = ?;', [slug]);
  }

  async countActiveAdmins(excludeUserId = null) {
    const params = [];
    let excludeSql = '';
    if (excludeUserId) {
      excludeSql = 'AND u.id <> ?';
      params.push(excludeUserId);
    }
    const row = await db.queryOne(
      `SELECT COUNT(DISTINCT u.id) AS count
       FROM users u
       INNER JOIN user_roles ur ON ur.user_id = u.id
       INNER JOIN roles r ON ur.role_id = r.id
       WHERE r.slug = 'super_admin' AND u.status = 'ACTIVE' ${excludeSql};`,
      params
    );
    return Number(row?.count || 0);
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

  async replaceRolesBySlug(userId, roleSlugs = []) {
    if (!userId || !Array.isArray(roleSlugs) || roleSlugs.length === 0) return [];
    const placeholders = roleSlugs.map(() => '?').join(',');
    const roleRows = await db.query(
      `SELECT id, slug FROM roles WHERE slug IN (${placeholders});`,
      roleSlugs
    );
    if (roleRows.length === 0) return [];

    await db.execute('DELETE FROM user_roles WHERE user_id = ?;', [userId]);
    for (const row of roleRows) {
      await db.execute(
        'INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?);',
        [userId, row.id]
      );
    }
    // Keep organization membership primary role synchronized
    await db.execute(
      'UPDATE organization_members SET role_id = ? WHERE user_id = ?;',
      [roleRows[0].id, userId]
    );
    return roleRows.map((r) => r.slug);
  }
}

export const userRepository = new UserRepository();
