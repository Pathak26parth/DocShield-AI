// src/services/audit.service.js
import { auditRepository } from '../repositories/audit.repository.js';
import { AUDIT_ACTIONS } from '../config/constants.js';
import { logger } from '../utils/logger.js';

const FORBIDDEN_AUDIT_KEYS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'accessToken',
  'refreshToken',
  'image',
  'imageBase64',
  'selfie',
  'faceCrop',
  'face_crop',
  'portrait',
  'documentText',
  'document_text',
  'extractedText',
  'extracted_text',
  'rawText',
  'raw_text',
  'ocrText',
  'ocr_text',
  'livenessVideoBase64',
  'referenceFaceBase64',
  'referenceFaceBuffer',
  'buffer',
]);

function sanitizeMetadata(value, depth = 0) {
  if (value === null || value === undefined || depth > 5) return value;
  if (Buffer.isBuffer(value)) return '[REDACTED_BINARY]';
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') || value.startsWith('data:video/')) {
      return '[REDACTED_MEDIA]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadata(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_AUDIT_KEYS.has(k)) continue;
      out[k] = sanitizeMetadata(v, depth + 1);
    }
    return out;
  }
  return value;
}

function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export class AuditService {
  async log(entry) {
    try {
      const sanitizedMeta = entry.metadata ? sanitizeMetadata(entry.metadata) : {};
      await auditRepository.insert({
        ...entry,
        metadata: sanitizedMeta,
      });
    } catch (error) {
      logger.error('Failed to write audit log entry', error);
    }
  }

  async getAuditLogs(page = 1, limit = 20, filters = {}) {
    return auditRepository.list(page, limit, filters);
  }

  async exportAuditLogsCsv(filters = {}, actorUserId = null, reqMeta = {}) {
    const rows = await auditRepository.listAllForExport(filters);
    const header = ['id', 'created_at', 'action', 'actor_name', 'actor_email', 'resource_type', 'resource_id', 'ip_address', 'metadata'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
          r.action,
          r.actor_name || '',
          r.actor_email || '',
          r.resource_type,
          r.resource_id || '',
          r.ip_address || '',
          r.metadata ? JSON.stringify(r.metadata) : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    await this.log({
      actorUserId,
      action: AUDIT_ACTIONS.AUDIT_EXPORTED,
      resourceType: 'audit_log',
      resourceId: null,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: {
        rowCount: rows.length,
        filters: {
          actorUserId: filters.actorUserId || null,
          action: filters.action || null,
          startDate: filters.startDate || null,
          endDate: filters.endDate || null,
        },
      },
    });

    return {
      csv: lines.join('\n'),
      rowCount: rows.length,
    };
  }
}

export const auditService = new AuditService();
