// src/services/watchlist.service.js
import crypto from 'crypto';
import { watchlistRepository } from '../repositories/watchlist.repository.js';
import { createWatchlistSchema } from '../validators/watchlist.validator.js';
import { mockExternalRegistryAdapter } from './watchlistRegistry.adapter.js';
import { auditService } from './audit.service.js';
import { AUDIT_ACTIONS } from '../config/constants.js';
import { AppError } from '../errors/AppError.js';

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export class WatchlistService {
  /**
   * Search watchlist entries
   */
  async listWatchlists(options = {}) {
    const { organizationId, search, includeInactive = false, page = 1, limit = 50 } = options;
    const offset = (Number(page) - 1) * Number(limit);
    const result = await watchlistRepository.list({ organizationId, search, includeInactive, limit, offset });
    return {
      ...result,
      registryStatus: mockExternalRegistryAdapter.getStatus(),
    };
  }

  /**
   * Add a new travel document or person to local watchlist
   */
  async createWatchlistEntry(data, organizationId, reqMeta = {}) {
    const id = crypto.randomUUID();
    const entry = await watchlistRepository.create({
      id,
      organizationId,
      documentNumber: data.documentNumber,
      fullName: data.fullName,
      dateOfBirth: data.dateOfBirth || null,
      nationality: data.nationality,
      reason: data.reason,
      riskLevel: data.riskLevel,
      listedBy: data.listedBy || 'local watchlist',
      source: 'local watchlist',
      expiresAt: data.expiresAt || null,
      metadata: data.metadata,
    });

    await auditService.log({
      actorUserId: reqMeta.userId || null,
      action: AUDIT_ACTIONS.WATCHLIST_ENTRY_CREATED,
      resourceType: 'watchlist',
      resourceId: id,
      metadata: {
        organizationId,
        documentNumber: entry.document_number,
        reason: data.reason,
        riskLevel: entry.risk_level,
        source: 'local watchlist',
        expiresAt: entry.expires_at || null,
      },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return entry;
  }

  /**
   * Update an existing local watchlist entry
   */
  async updateWatchlistEntry(id, organizationId, data, reqMeta = {}) {
    const existing = await watchlistRepository.findById(id, organizationId);
    if (!existing) {
      throw AppError.notFound('Watchlist entry not found', 'WATCHLIST_NOT_FOUND');
    }

    const updated = await watchlistRepository.update(id, organizationId, data);

    await auditService.log({
      actorUserId: reqMeta.userId || null,
      action: AUDIT_ACTIONS.WATCHLIST_ENTRY_UPDATED,
      resourceType: 'watchlist',
      resourceId: id,
      metadata: {
        organizationId,
        before: {
          documentNumber: existing.document_number,
          fullName: existing.full_name,
          dateOfBirth: existing.date_of_birth,
          reason: existing.reason,
          riskLevel: existing.risk_level,
          isActive: Boolean(existing.is_active),
          expiresAt: existing.expires_at,
        },
        after: {
          documentNumber: updated.document_number,
          fullName: updated.full_name,
          dateOfBirth: updated.date_of_birth,
          reason: updated.reason,
          riskLevel: updated.risk_level,
          isActive: Boolean(updated.is_active),
          expiresAt: updated.expires_at,
        },
      },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return updated;
  }

  /**
   * Import watchlist entries from CSV with per-row validation and error report
   */
  async importCsv(csvText, organizationId, reqMeta = {}) {
    const lines = String(csvText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      throw AppError.badRequest('CSV must include a header row and at least one data row', 'WATCHLIST_CSV_EMPTY');
    }

    const rawHeaders = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[\s_-]/g, ''));
    const headerIndex = new Map();
    rawHeaders.forEach((h, idx) => headerIndex.set(h, idx));

    const getCol = (cols, ...aliases) => {
      for (const alias of aliases) {
        const idx = headerIndex.get(alias);
        if (idx !== undefined && cols[idx] !== undefined && cols[idx] !== '') {
          return cols[idx];
        }
      }
      return undefined;
    };

    const createdIds = [];
    const errors = [];

    for (let i = 1; i < lines.length; i += 1) {
      const rowNum = i + 1;
      const cols = parseCsvLine(lines[i]);
      const candidate = {
        documentNumber: getCol(cols, 'documentnumber', 'docnumber', 'document'),
        fullName: getCol(cols, 'fullname', 'name'),
        dateOfBirth: getCol(cols, 'dateofbirth', 'dob'),
        nationality: getCol(cols, 'nationality', 'country'),
        reason: getCol(cols, 'reason', 'alertreason'),
        riskLevel: getCol(cols, 'risklevel', 'risk')?.toUpperCase() || 'CRITICAL',
        listedBy: getCol(cols, 'listedby', 'source') || 'local watchlist',
        expiresAt: getCol(cols, 'expiresat', 'expiry', 'expires'),
      };

      const parsed = createWatchlistSchema.safeParse(candidate);
      if (!parsed.success) {
        const messages = parsed.error.errors.map((e) => `${e.path.join('.') || 'row'}: ${e.message}`).join('; ');
        errors.push({ row: rowNum, documentNumber: candidate.documentNumber || null, error: messages });
        continue;
      }

      const id = crypto.randomUUID();
      await watchlistRepository.create({
        id,
        organizationId,
        ...parsed.data,
        source: 'local watchlist',
      });
      createdIds.push(id);
    }

    await auditService.log({
      actorUserId: reqMeta.userId || null,
      action: AUDIT_ACTIONS.WATCHLIST_CSV_IMPORTED,
      resourceType: 'watchlist',
      resourceId: organizationId,
      metadata: {
        organizationId,
        totalRows: lines.length - 1,
        importedCount: createdIds.length,
        errorCount: errors.length,
      },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      totalRows: lines.length - 1,
      importedCount: createdIds.length,
      skippedCount: errors.length,
      createdIds,
      errors,
    };
  }

  /**
   * Deactivate / remove entry from watchlist
   */
  async deleteWatchlistEntry(id, organizationId, reqMeta = {}) {
    const existing = await watchlistRepository.findById(id, organizationId);
    if (!existing) {
      throw AppError.notFound('Watchlist entry not found', 'WATCHLIST_NOT_FOUND');
    }

    await watchlistRepository.deactivate(id, organizationId);

    await auditService.log({
      actorUserId: reqMeta.userId || null,
      action: AUDIT_ACTIONS.WATCHLIST_ENTRY_DELETED,
      resourceType: 'watchlist',
      resourceId: id,
      metadata: { organizationId, documentNumber: existing.document_number },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return { success: true, message: 'Watchlist entry deactivated' };
  }
}

export const watchlistService = new WatchlistService();
