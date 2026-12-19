// src/repositories/document.repository.js
import { db } from '../database/db.js';

export class DocumentRepository {
  async create(doc, connection = null) {
    const sql = `
      INSERT INTO documents (
        id, organization_id, uploaded_by, name, original_filename,
        mime_type, file_size, storage_key, document_type, status, processing_status, description, current_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `;
    const params = [
      doc.id,
      doc.organizationId,
      doc.uploadedBy,
      doc.name,
      doc.originalFilename,
      doc.mimeType,
      doc.fileSize,
      doc.storageKey,
      doc.documentType || 'OTHER',
      doc.status || 'ACTIVE',
      doc.processingStatus || 'UPLOADED',
      doc.description || null,
      doc.currentVersion || 1,
    ];

    if (connection) {
      await connection.execute(sql, params);
    } else {
      await db.execute(sql, params);
    }

    return this.findById(doc.id, doc.organizationId, connection);
  }

  async findById(id, organizationId = null, connection = null) {
    let sql = `
      SELECT d.*, u.name AS uploader_name, u.email AS uploader_email,
             dv.checksum AS current_checksum, o.name AS organization_name, o.slug AS organization_slug,
             COALESCE(ta.has_tampering_detected, FALSE) AS has_tampering,
             COALESCE(ta.overall_tampering_score, 0.0000) AS tampering_score,
             ta.status AS tampering_status,
             COALESCE(rs.risk_score, ds.overall_risk_score, 0) AS risk_score,
             COALESCE(rs.risk_level, ds.overall_risk_level, 'LOW') AS risk_level,
             CASE WHEN ds.verdict = 'REJECTED' THEN 'REJECTED'
                  WHEN ds.verdict = 'PASSED' AND fv.status = 'MATCH'
                    AND JSON_UNQUOTE(JSON_EXTRACT(ds.metadata, '$.faceVerificationId')) = fv.id
                    AND JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) = 'VERIFIED' THEN 'PASSED'
                  ELSE 'REVIEW_REQUIRED' END AS screening_verdict,
             JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) AS biometric_outcome,
             CASE WHEN ds.verdict <> 'PASSED' OR (
               JSON_UNQUOTE(JSON_EXTRACT(ds.metadata, '$.faceVerificationId')) = fv.id
               AND JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) = 'VERIFIED'
             ) THEN ds.summary END AS screening_summary,
             fv.status AS face_status,
             CASE WHEN JSON_EXTRACT(fv.metadata, '$.biometric') IS NULL THEN fv.confidence END AS face_confidence,
             JSON_EXTRACT(fv.metadata, '$.biometric.similarity') AS face_similarity_score
      FROM documents d
      INNER JOIN users u ON d.uploaded_by = u.id
      INNER JOIN organizations o ON d.organization_id = o.id
      LEFT JOIN document_versions dv ON d.id = dv.document_id AND d.current_version = dv.version_number
      LEFT JOIN tampering_analyses ta ON ta.id = (
        SELECT ta1.id FROM tampering_analyses ta1 FORCE INDEX (idx_tampering_doc_org_created)
        WHERE ta1.document_id = d.id AND ta1.organization_id = d.organization_id AND ta1.version_id = dv.id
        ORDER BY ta1.created_at DESC, ta1.id DESC LIMIT 1
      )
      LEFT JOIN document_risk_scores rs ON rs.id = (
        SELECT rs1.id FROM document_risk_scores rs1 FORCE INDEX (idx_risk_doc_org_created)
        WHERE rs1.document_id = d.id AND rs1.organization_id = d.organization_id AND rs1.version_id = dv.id
        ORDER BY rs1.created_at DESC, rs1.id DESC LIMIT 1
      )
      LEFT JOIN document_screenings ds ON ds.id = (
        SELECT ds1.id FROM document_screenings ds1 FORCE INDEX (idx_screening_doc_org_created)
        WHERE ds1.document_id = d.id AND ds1.organization_id = d.organization_id AND ds1.version_id = dv.id
        ORDER BY ds1.created_at DESC, ds1.id DESC LIMIT 1
      )
      LEFT JOIN face_verifications fv ON fv.id = (
        SELECT fv1.id FROM face_verifications fv1 FORCE INDEX (idx_face_doc_org_created)
        WHERE fv1.document_id = d.id AND fv1.organization_id = d.organization_id AND fv1.version_id = dv.id
        ORDER BY fv1.created_at DESC, fv1.id DESC LIMIT 1
      )
      WHERE d.id = ? AND d.status != 'DELETED'
    `;
    const params = [id];

    if (organizationId) {
      sql += ' AND d.organization_id = ?';
      params.push(organizationId);
    }

    if (connection) {
      const [rows] = await connection.execute(sql, params);
      return rows[0] || null;
    }
    return db.queryOne(sql, params);
  }

  async listByOrganization(organizationId, params = {}) {
    const queryParams = [organizationId];
    let filtersSql = `WHERE d.organization_id = ? AND d.status != 'DELETED'`;

    // Scope both the count and the page before applying pagination.
    if (Object.hasOwn(params, 'uploadedBy')) {
      filtersSql += ' AND d.uploaded_by = ?';
      queryParams.push(params.uploadedBy);
    }

    if (params.search) {
      filtersSql += ' AND (d.name LIKE ? OR d.original_filename LIKE ? OR d.description LIKE ?)';
      queryParams.push(`%${params.search}%`, `%${params.search}%`, `%${params.search}%`);
    }

    if (params.documentType) {
      filtersSql += ' AND d.document_type = ?';
      queryParams.push(params.documentType);
    }

    if (params.status) {
      filtersSql += ' AND d.status = ?';
      queryParams.push(params.status);
    }

    if (params.processingStatus) {
      filtersSql += ' AND d.processing_status = ?';
      queryParams.push(params.processingStatus);
    }

    const page = parseInt(params.page, 10) || 1;
    const limit = parseInt(params.limit, 10) || 20;
    const offset = (page - 1) * limit;

    // Count only the filtered documents; the prior count wrapped the full
    // analytics join and its global GROUP BY subqueries, forcing MySQL to sort
    // large result sets before it could return a small page.
    const countSql = `SELECT COUNT(*) AS total FROM documents d ${filtersSql}`;
    const countRes = await db.queryOne(countSql, queryParams);
    const total = countRes ? countRes.total : 0;

    // Materialize the page of documents first. The correlated lookups then use
    // the per-document latest-row indexes rather than grouping every tenant's
    // screening history on each list request.
    const pageSql = `SELECT d.* FROM documents d ${filtersSql} ORDER BY d.created_at DESC, d.id DESC LIMIT ? OFFSET ?`;
    const sql = `
      SELECT d.*, u.name AS uploader_name, u.email AS uploader_email,
             dv.checksum AS current_checksum,
             COALESCE(ta.has_tampering_detected, FALSE) AS has_tampering,
             COALESCE(ta.overall_tampering_score, 0.0000) AS tampering_score,
             ta.status AS tampering_status,
             COALESCE(rs.risk_score, ds.overall_risk_score, 0) AS risk_score,
             COALESCE(rs.risk_level, ds.overall_risk_level, 'LOW') AS risk_level,
             CASE WHEN ds.verdict = 'REJECTED' THEN 'REJECTED'
                  WHEN ds.verdict = 'PASSED' AND fv.status = 'MATCH'
                    AND JSON_UNQUOTE(JSON_EXTRACT(ds.metadata, '$.faceVerificationId')) = fv.id
                    AND JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) = 'VERIFIED' THEN 'PASSED'
                  ELSE 'REVIEW_REQUIRED' END AS screening_verdict,
             JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) AS biometric_outcome,
             CASE WHEN ds.verdict <> 'PASSED' OR (
               JSON_UNQUOTE(JSON_EXTRACT(ds.metadata, '$.faceVerificationId')) = fv.id
               AND JSON_UNQUOTE(JSON_EXTRACT(fv.metadata, '$.biometric.outcome')) = 'VERIFIED'
             ) THEN ds.summary END AS screening_summary,
             fv.status AS face_status,
             CASE WHEN JSON_EXTRACT(fv.metadata, '$.biometric') IS NULL THEN fv.confidence END AS face_confidence,
             JSON_EXTRACT(fv.metadata, '$.biometric.similarity') AS face_similarity_score
      FROM (${pageSql}) d
      INNER JOIN users u ON d.uploaded_by = u.id
      LEFT JOIN document_versions dv ON d.id = dv.document_id AND d.current_version = dv.version_number
      LEFT JOIN tampering_analyses ta ON ta.id = (
        SELECT ta1.id FROM tampering_analyses ta1 FORCE INDEX (idx_tampering_doc_org_created)
        WHERE ta1.document_id = d.id AND ta1.organization_id = d.organization_id AND ta1.version_id = dv.id
        ORDER BY ta1.created_at DESC, ta1.id DESC LIMIT 1
      )
      LEFT JOIN document_risk_scores rs ON rs.id = (
        SELECT rs1.id FROM document_risk_scores rs1 FORCE INDEX (idx_risk_doc_org_created)
        WHERE rs1.document_id = d.id AND rs1.organization_id = d.organization_id AND rs1.version_id = dv.id
        ORDER BY rs1.created_at DESC, rs1.id DESC LIMIT 1
      )
      LEFT JOIN document_screenings ds ON ds.id = (
        SELECT ds1.id FROM document_screenings ds1 FORCE INDEX (idx_screening_doc_org_created)
        WHERE ds1.document_id = d.id AND ds1.organization_id = d.organization_id AND ds1.version_id = dv.id
        ORDER BY ds1.created_at DESC, ds1.id DESC LIMIT 1
      )
      LEFT JOIN face_verifications fv ON fv.id = (
        SELECT fv1.id FROM face_verifications fv1 FORCE INDEX (idx_face_doc_org_created)
        WHERE fv1.document_id = d.id AND fv1.organization_id = d.organization_id AND fv1.version_id = dv.id
        ORDER BY fv1.created_at DESC, fv1.id DESC LIMIT 1
      )
      ORDER BY d.created_at DESC, d.id DESC
    `;

    const rows = await db.query(sql, [...queryParams, limit, offset]);

    return {
      data: rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async updateMetadata(id, organizationId, data, connection = null) {
    const fields = [];
    const params = [];

    if (data.name !== undefined) {
      fields.push('name = ?');
      params.push(data.name);
    }
    if (data.description !== undefined) {
      fields.push('description = ?');
      params.push(data.description);
    }
    if (data.documentType !== undefined) {
      fields.push('document_type = ?');
      params.push(data.documentType);
    }
    if (data.status !== undefined) {
      fields.push('status = ?');
      params.push(data.status);
    }
    if (data.processingStatus !== undefined || data.processing_status !== undefined) {
      fields.push('processing_status = ?');
      params.push(data.processingStatus !== undefined ? data.processingStatus : data.processing_status);
    }
    if (data.currentVersion !== undefined) {
      fields.push('current_version = ?');
      params.push(data.currentVersion);
    }
    if (data.storageKey !== undefined) {
      fields.push('storage_key = ?');
      params.push(data.storageKey);
    }
    if (data.fileSize !== undefined) {
      fields.push('file_size = ?');
      params.push(data.fileSize);
    }
    if (data.mimeType !== undefined) {
      fields.push('mime_type = ?');
      params.push(data.mimeType);
    }
    if (data.originalFilename !== undefined) {
      fields.push('original_filename = ?');
      params.push(data.originalFilename);
    }

    if (fields.length === 0) return this.findById(id, organizationId, connection);

    params.push(id, organizationId);
    const sql = `UPDATE documents SET ${fields.join(', ')} WHERE id = ? AND organization_id = ?;`;

    if (connection) {
      await connection.execute(sql, params);
    } else {
      await db.execute(sql, params);
    }

    return this.findById(id, organizationId, connection);
  }

  async softDelete(id, organizationId, connection = null) {
    const sql = `
      UPDATE documents SET status = 'DELETED', deleted_at = NOW()
      WHERE id = ? AND organization_id = ?;
    `;
    if (connection) {
      await connection.execute(sql, [id, organizationId]);
    } else {
      await db.execute(sql, [id, organizationId]);
    }
  }
}

export const documentRepository = new DocumentRepository();
