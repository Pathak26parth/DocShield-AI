// src/repositories/watchlist.repository.js
import { db } from '../database/db.js';

function toMysqlDatetime(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

export class WatchlistRepository {
  /**
   * Search active, non-expired watchlist entries by document number
   */
  async findByDocumentNumber(documentNumber, organizationId = null) {
    if (!documentNumber) return [];

    const cleanNum = String(documentNumber).trim().toUpperCase();
    const query = `
      SELECT * FROM watchlists
      WHERE document_number = ?
        AND is_active = TRUE
        AND (expires_at IS NULL OR expires_at > NOW())
        AND (organization_id IS NULL OR organization_id = ?)
    `;
    return db.query(query, [cleanNum, organizationId]);
  }

  /**
   * Search active, non-expired watchlist entries by person full name and date of birth
   */
  async findByNameAndDob(fullName, dateOfBirth, organizationId = null) {
    if (!fullName || !dateOfBirth) return [];

    const cleanName = String(fullName).trim().toLowerCase();
    const query = `
      SELECT * FROM watchlists
      WHERE LOWER(TRIM(full_name)) = ?
        AND date_of_birth = ?
        AND is_active = TRUE
        AND (expires_at IS NULL OR expires_at > NOW())
        AND (organization_id IS NULL OR organization_id = ?)
    `;
    return db.query(query, [cleanName, dateOfBirth, organizationId]);
  }

  /**
   * Search active, non-expired watchlist entries by person full name
   */
  async findByName(fullName, organizationId = null) {
    if (!fullName) return [];

    const cleanName = String(fullName).trim();
    const query = `
      SELECT * FROM watchlists
      WHERE full_name LIKE ?
        AND is_active = TRUE
        AND (expires_at IS NULL OR expires_at > NOW())
        AND (organization_id IS NULL OR organization_id = ?)
    `;
    return db.query(query, [`%${cleanName}%`, organizationId]);
  }

  /**
   * List watchlist items with optional search, inactive toggle, and pagination
   */
  async list({ organizationId = null, search = '', includeInactive = false, limit = 50, offset = 0 }) {
    const conditions = [];
    const params = [];

    if (!includeInactive) {
      conditions.push('is_active = TRUE');
    }

    if (organizationId) {
      conditions.push('(organization_id IS NULL OR organization_id = ?)');
      params.push(organizationId);
    }

    if (search) {
      conditions.push('(document_number LIKE ? OR full_name LIKE ? OR reason LIKE ?)');
      const searchWild = `%${search}%`;
      params.push(searchWild, searchWild, searchWild);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countQuery = `SELECT COUNT(*) as total FROM watchlists ${whereClause}`;
    const [countResult] = await db.query(countQuery, params);
    const total = countResult ? countResult.total : 0;

    const dataQuery = `
      SELECT * FROM watchlists
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `;
    const rows = await db.query(dataQuery, [...params, Number(limit), Number(offset)]);

    return {
      data: rows.map((r) => ({ ...r, source: r.source || 'local watchlist' })),
      total,
      limit: Number(limit),
      offset: Number(offset),
    };
  }

  /**
   * Create a new watchlist record
   */
  async create(data) {
    const query = `
      INSERT INTO watchlists (
        id, organization_id, document_number, full_name, date_of_birth, nationality,
        reason, risk_level, listed_by, source, is_active, expires_at, metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await db.query(query, [
      data.id,
      data.organizationId || null,
      String(data.documentNumber).trim().toUpperCase(),
      data.fullName ? String(data.fullName).trim() : null,
      data.dateOfBirth || null,
      data.nationality ? String(data.nationality).trim().toUpperCase() : null,
      data.reason,
      data.riskLevel || 'CRITICAL',
      data.listedBy || 'local watchlist',
      data.source || 'local watchlist',
      data.isActive !== undefined ? data.isActive : true,
      toMysqlDatetime(data.expiresAt),
      data.metadata ? JSON.stringify(data.metadata) : null,
    ]);

    return this.findById(data.id, data.organizationId || null);
  }

  /**
   * Update an existing watchlist record
   */
  async update(id, organizationId, updates) {
    const fields = [];
    const params = [];

    if (updates.documentNumber !== undefined) {
      fields.push('document_number = ?');
      params.push(String(updates.documentNumber).trim().toUpperCase());
    }
    if (updates.fullName !== undefined) {
      fields.push('full_name = ?');
      params.push(updates.fullName ? String(updates.fullName).trim() : null);
    }
    if (updates.dateOfBirth !== undefined) {
      fields.push('date_of_birth = ?');
      params.push(updates.dateOfBirth || null);
    }
    if (updates.nationality !== undefined) {
      fields.push('nationality = ?');
      params.push(updates.nationality ? String(updates.nationality).trim().toUpperCase() : null);
    }
    if (updates.reason !== undefined) {
      fields.push('reason = ?');
      params.push(updates.reason);
    }
    if (updates.riskLevel !== undefined) {
      fields.push('risk_level = ?');
      params.push(updates.riskLevel);
    }
    if (updates.listedBy !== undefined) {
      fields.push('listed_by = ?');
      params.push(updates.listedBy);
    }
    if (updates.expiresAt !== undefined) {
      fields.push('expires_at = ?');
      params.push(toMysqlDatetime(updates.expiresAt));
    }
    if (updates.isActive !== undefined) {
      fields.push('is_active = ?');
      params.push(Boolean(updates.isActive));
    }

    if (fields.length === 0) return this.findById(id, organizationId);

    let query = `UPDATE watchlists SET ${fields.join(', ')} WHERE id = ?`;
    params.push(id);
    if (organizationId) {
      query += ' AND (organization_id IS NULL OR organization_id = ?)';
      params.push(organizationId);
    }

    await db.query(query, params);
    return this.findById(id, organizationId);
  }

  /**
   * Soft delete / deactivate a watchlist record
   */
  async deactivate(id, organizationId = null) {
    let query = 'UPDATE watchlists SET is_active = FALSE WHERE id = ?';
    const params = [id];

    if (organizationId) {
      query += ' AND (organization_id IS NULL OR organization_id = ?)';
      params.push(organizationId);
    }

    const result = await db.query(query, params);
    return result.affectedRows > 0;
  }

  /**
   * Find by ID
   */
  async findById(id, organizationId = null) {
    let query = 'SELECT * FROM watchlists WHERE id = ?';
    const params = [id];

    if (organizationId) {
      query += ' AND (organization_id IS NULL OR organization_id = ?)';
      params.push(organizationId);
    }

    const [row] = await db.query(query, params);
    return row ? { ...row, source: row.source || 'local watchlist' } : null;
  }
}

export const watchlistRepository = new WatchlistRepository();
