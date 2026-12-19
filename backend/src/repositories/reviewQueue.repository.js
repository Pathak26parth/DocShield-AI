// src/repositories/reviewQueue.repository.js
import crypto from 'node:crypto';
import { db } from '../database/db.js';

export class ReviewQueueRepository {
  async ensureCase({ documentId, versionId, screeningId = null, organizationId, systemVerdict, actorUserId = null, note = null }) {
    const existing = await db.queryOne(
      'SELECT * FROM review_cases WHERE document_id = ? AND version_id = ?;',
      [documentId, versionId]
    );
    if (existing) {
      if (screeningId && existing.screening_id !== screeningId) {
        await db.execute(
          'UPDATE review_cases SET screening_id = ?, system_verdict = ? WHERE id = ?;',
          [screeningId, systemVerdict || existing.system_verdict, existing.id]
        );
        return this.findById(existing.id, organizationId);
      }
      return existing;
    }

    const id = crypto.randomUUID();
    await db.execute(
      `INSERT INTO review_cases (id, document_id, version_id, screening_id, organization_id, system_verdict, queue_status)
       VALUES (?, ?, ?, ?, ?, ?, 'OPEN');`,
      [id, documentId, versionId, screeningId, organizationId, systemVerdict]
    );
    await db.execute(
      `INSERT INTO review_case_events (id, review_case_id, event_type, actor_user_id, note)
       VALUES (?, ?, 'CREATED', ?, ?);`,
      [crypto.randomUUID(), id, actorUserId, note || `Enqueued with system verdict ${systemVerdict}`]
    );
    return this.findById(id, organizationId);
  }

  async syncPendingCases(organizationId) {
    // Backfill qualifying scans (REVIEW_REQUIRED, SUSPICIOUS, INCONCLUSIVE, NEEDS_REVIEW) that do not yet have a case
    const candidates = await db.query(
      `SELECT ds.id AS screening_id, ds.document_id, ds.version_id, ds.organization_id, ds.verdict, ds.metadata,
              ta.analysis_metadata AS tampering_meta
       FROM document_screenings ds
       INNER JOIN (
         SELECT document_id, version_id, MAX(created_at) AS max_created
         FROM document_screenings
         WHERE organization_id = ?
         GROUP BY document_id, version_id
       ) latest ON latest.document_id = ds.document_id AND latest.version_id = ds.version_id AND latest.max_created = ds.created_at
       LEFT JOIN tampering_analyses ta ON ta.document_id = ds.document_id AND ta.version_id = ds.version_id
       LEFT JOIN review_cases rc ON rc.document_id = ds.document_id AND rc.version_id = ds.version_id
       WHERE ds.organization_id = ? AND rc.id IS NULL;`,
      [organizationId, organizationId]
    );

    for (const row of candidates) {
      const meta = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata || {});
      const tampMeta = typeof row.tampering_meta === 'string' ? JSON.parse(row.tampering_meta) : (row.tampering_meta || {});
      const tampOutcome = String(meta.tamperingOutcome || tampMeta.tamperingOutcome || '').toUpperCase();
      const bioOutcome = String(meta.biometricOutcome || '').toUpperCase();
      const verdict = String(row.verdict || '').toUpperCase();

      let queueVerdict = null;
      if (['REVIEW_REQUIRED', 'SUSPICIOUS', 'INCONCLUSIVE', 'NEEDS_REVIEW'].includes(verdict)) {
        queueVerdict = verdict;
      } else if (['SUSPICIOUS', 'INCONCLUSIVE'].includes(tampOutcome)) {
        queueVerdict = tampOutcome;
      } else if (['MANUAL_REVIEW_REQUIRED', 'INCONCLUSIVE'].includes(bioOutcome)) {
        queueVerdict = 'NEEDS_REVIEW';
      }

      if (queueVerdict) {
        await this.ensureCase({
          documentId: row.document_id,
          versionId: row.version_id,
          screeningId: row.screening_id,
          organizationId,
          systemVerdict: queueVerdict,
        }).catch(() => {});
      }
    }
  }

  async findById(caseId, organizationId) {
    return db.queryOne(
      `SELECT rc.*,
              d.name AS document_name, d.document_type, d.original_filename, d.uploaded_by, d.created_at AS document_created_at,
              ds.overall_risk_score, ds.overall_risk_level, ds.verdict AS latest_screening_verdict, ds.summary AS screening_summary,
              uploader.name AS uploader_name, uploader.email AS uploader_email,
              assignee.name AS assignee_name, assignee.email AS assignee_email,
              resolver.name AS resolver_name, resolver.email AS resolver_email
       FROM review_cases rc
       INNER JOIN documents d ON d.id = rc.document_id
       LEFT JOIN document_screenings ds ON ds.id = rc.screening_id
       LEFT JOIN users uploader ON uploader.id = d.uploaded_by
       LEFT JOIN users assignee ON assignee.id = rc.assigned_to
       LEFT JOIN users resolver ON resolver.id = rc.resolved_by
       WHERE rc.id = ? AND rc.organization_id = ?;`,
      [caseId, organizationId]
    );
  }

  async listCases(organizationId, filters = {}) {
    await this.syncPendingCases(organizationId);

    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const offset = (page - 1) * limit;

    const conditions = ['rc.organization_id = ?'];
    const params = [organizationId];

    if (filters.status) {
      if (['OPEN', 'CLAIMED', 'APPROVED', 'REJECTED', 'RETAKE_REQUESTED'].includes(filters.status)) {
        conditions.push('rc.queue_status = ?');
        params.push(filters.status);
      } else {
        conditions.push('rc.system_verdict = ?');
        params.push(filters.status);
      }
    }

    if (filters.documentType) {
      conditions.push('d.document_type = ?');
      params.push(filters.documentType);
    }

    if (filters.startDate) {
      conditions.push('rc.created_at >= ?');
      params.push(filters.startDate);
    }

    if (filters.endDate) {
      conditions.push('rc.created_at <= ?');
      params.push(filters.endDate);
    }

    if (filters.assignee === 'unassigned') {
      conditions.push('rc.assigned_to IS NULL');
    } else if (filters.assignee) {
      conditions.push('rc.assigned_to = ?');
      params.push(filters.assignee);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countRow = await db.queryOne(
      `SELECT COUNT(*) AS total
       FROM review_cases rc
       INNER JOIN documents d ON d.id = rc.document_id
       ${whereClause};`,
      params
    );
    const total = Number(countRow?.total || 0);

    const cases = await db.query(
      `SELECT rc.*,
              d.name AS document_name, d.document_type, d.original_filename, d.uploaded_by,
              ds.overall_risk_score, ds.overall_risk_level, ds.verdict AS latest_screening_verdict,
              uploader.name AS uploader_name, uploader.email AS uploader_email,
              assignee.name AS assignee_name, assignee.email AS assignee_email,
              resolver.name AS resolver_name, resolver.email AS resolver_email
       FROM review_cases rc
       INNER JOIN documents d ON d.id = rc.document_id
       LEFT JOIN document_screenings ds ON ds.id = rc.screening_id
       LEFT JOIN users uploader ON uploader.id = d.uploaded_by
       LEFT JOIN users assignee ON assignee.id = rc.assigned_to
       LEFT JOIN users resolver ON resolver.id = rc.resolved_by
       ${whereClause}
       ORDER BY FIELD(rc.queue_status, 'OPEN', 'CLAIMED', 'RETAKE_REQUESTED', 'REJECTED', 'APPROVED'), rc.created_at ASC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    const countRows = await db.query(
      `SELECT queue_status, COUNT(*) AS c
       FROM review_cases
       WHERE organization_id = ?
       GROUP BY queue_status;`,
      [organizationId]
    );
    const counts = {
      OPEN: 0,
      CLAIMED: 0,
      APPROVED: 0,
      REJECTED: 0,
      RETAKE_REQUESTED: 0,
    };
    for (const r of countRows) {
      counts[r.queue_status] = Number(r.c || 0);
    }

    const oldestWaiting = await db.queryOne(
      `SELECT rc.id, rc.document_id, rc.queue_status, rc.system_verdict, rc.created_at, d.name AS document_name, d.document_type
       FROM review_cases rc
       INNER JOIN documents d ON d.id = rc.document_id
       WHERE rc.organization_id = ? AND rc.queue_status IN ('OPEN', 'CLAIMED')
       ORDER BY rc.created_at ASC
       LIMIT 1;`,
      [organizationId]
    );

    return {
      cases,
      total,
      page,
      limit,
      counts,
      oldestWaitingCase: oldestWaiting || null,
    };
  }

  async claimCase(caseId, organizationId, actorUserId) {
    return db.transaction(async (conn) => {
      const [rows] = await conn.query(
        'SELECT * FROM review_cases WHERE id = ? AND organization_id = ? FOR UPDATE;',
        [caseId, organizationId]
      );
      const existing = rows[0];
      if (!existing) return { status: 'NOT_FOUND' };
      if (['APPROVED', 'REJECTED', 'RETAKE_REQUESTED'].includes(existing.queue_status)) {
        return { status: 'ALREADY_RESOLVED', existing };
      }
      if (existing.assigned_to && existing.assigned_to !== actorUserId) {
        return { status: 'CONFLICT', existing };
      }

      await conn.execute(
        `UPDATE review_cases
         SET assigned_to = ?, assigned_by = ?, queue_status = 'CLAIMED', claimed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND organization_id = ?;`,
        [actorUserId, actorUserId, caseId, organizationId]
      );
      await conn.execute(
        `INSERT INTO review_case_events (id, review_case_id, event_type, actor_user_id, assignee_user_id, note)
         VALUES (?, ?, 'CLAIMED', ?, ?, ?);`,
        [crypto.randomUUID(), caseId, actorUserId, actorUserId, 'Case claimed for supervisor review']
      );
      return { status: 'OK' };
    });
  }

  async assignCase(caseId, organizationId, assigneeUserId, actorUserId) {
    return db.transaction(async (conn) => {
      const [rows] = await conn.query(
        'SELECT * FROM review_cases WHERE id = ? AND organization_id = ? FOR UPDATE;',
        [caseId, organizationId]
      );
      const existing = rows[0];
      if (!existing) return { status: 'NOT_FOUND' };
      if (['APPROVED', 'REJECTED', 'RETAKE_REQUESTED'].includes(existing.queue_status)) {
        return { status: 'ALREADY_RESOLVED', existing };
      }

      await conn.execute(
        `UPDATE review_cases
         SET assigned_to = ?, assigned_by = ?, queue_status = 'CLAIMED', claimed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND organization_id = ?;`,
        [assigneeUserId, actorUserId, caseId, organizationId]
      );
      await conn.execute(
        `INSERT INTO review_case_events (id, review_case_id, event_type, actor_user_id, assignee_user_id, note)
         VALUES (?, ?, 'ASSIGNED', ?, ?, ?);`,
        [crypto.randomUUID(), caseId, actorUserId, assigneeUserId, `Assigned to reviewer ${assigneeUserId}`]
      );
      return { status: 'OK' };
    });
  }

  async resolveCase(caseId, organizationId, { decision, note }, actorUserId) {
    const statusMap = {
      APPROVE: 'APPROVED',
      REJECT: 'REJECTED',
      REQUEST_RETAKE: 'RETAKE_REQUESTED',
    };
    const nextQueueStatus = statusMap[decision];

    return db.transaction(async (conn) => {
      const [rows] = await conn.query(
        'SELECT * FROM review_cases WHERE id = ? AND organization_id = ? FOR UPDATE;',
        [caseId, organizationId]
      );
      const existing = rows[0];
      if (!existing) return { status: 'NOT_FOUND' };

      await conn.execute(
        `UPDATE review_cases
         SET queue_status = ?, officer_decision = ?, decision_note = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
         WHERE id = ? AND organization_id = ?;`,
        [nextQueueStatus, decision, note, actorUserId, caseId, organizationId]
      );
      await conn.execute(
        `INSERT INTO review_case_events (id, review_case_id, event_type, actor_user_id, decision, note)
         VALUES (?, ?, 'RESOLVED', ?, ?, ?);`,
        [crypto.randomUUID(), caseId, actorUserId, decision, note]
      );
      return { status: 'OK', previousStatus: existing.queue_status };
    });
  }

  async getHistory(caseId) {
    return db.query(
      `SELECT e.*,
              actor.name AS actor_name, actor.email AS actor_email,
              assignee.name AS assignee_name, assignee.email AS assignee_email
       FROM review_case_events e
       LEFT JOIN users actor ON actor.id = e.actor_user_id
       LEFT JOIN users assignee ON assignee.id = e.assignee_user_id
       WHERE e.review_case_id = ?
       ORDER BY e.created_at ASC;`,
      [caseId]
    );
  }
}

export const reviewQueueRepository = new ReviewQueueRepository();
