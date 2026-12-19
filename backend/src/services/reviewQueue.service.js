// src/services/reviewQueue.service.js
import { reviewQueueRepository } from '../repositories/reviewQueue.repository.js';
import { documentRepository } from '../repositories/document.repository.js';
import { documentVersionRepository } from '../repositories/documentVersion.repository.js';
import { extractionRepository } from '../repositories/extraction.repository.js';
import { tamperingRepository } from '../repositories/tampering.repository.js';
import { faceVerificationRepository } from '../repositories/faceVerification.repository.js';
import { riskScoreRepository } from '../repositories/riskScore.repository.js';
import { screeningRepository } from '../repositories/screening.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { membershipRepository } from '../repositories/membership.repository.js';
import { auditService } from './audit.service.js';
import { AUDIT_ACTIONS } from '../config/constants.js';
import { AppError } from '../errors/AppError.js';

export class ReviewQueueService {
  async listQueue(organizationId, filters = {}) {
    return reviewQueueRepository.listCases(organizationId, filters);
  }

  async getCaseDetails(caseId, organizationId) {
    const reviewCase = await reviewQueueRepository.findById(caseId, organizationId);
    if (!reviewCase) {
      throw AppError.notFound('Review case not found', 'REVIEW_CASE_NOT_FOUND');
    }

    const [history, doc, version, extraction, tampering, faceVerification, riskScore, screening] = await Promise.all([
      reviewQueueRepository.getHistory(caseId),
      documentRepository.findById(reviewCase.document_id, organizationId),
      documentVersionRepository.findByVersionNumber(reviewCase.document_id, undefined).catch(() => null),
      extractionRepository.findByDocument(reviewCase.document_id, organizationId, reviewCase.version_id),
      tamperingRepository.findLatestByDocument(reviewCase.document_id, organizationId, reviewCase.version_id),
      faceVerificationRepository.findLatestByDocument(reviewCase.document_id, organizationId, reviewCase.version_id),
      riskScoreRepository.findLatestByDocument(reviewCase.document_id, organizationId, reviewCase.version_id),
      screeningRepository.findLatestByDocument(reviewCase.document_id, organizationId, reviewCase.version_id),
    ]);

    return {
      reviewCase,
      history,
      evidence: {
        document: doc,
        versionId: reviewCase.version_id || version?.id || null,
        extraction: extraction
          ? {
              id: extraction.id,
              status: extraction.status,
              confidence_score: extraction.confidence_score,
              extractor_name: extraction.extractor_name,
              extracted_fields: extraction.extracted_fields,
            }
          : null,
        tampering,
        faceVerification,
        riskScore,
        screening,
      },
    };
  }

  async requestManualReview(documentId, organizationId, actorUserId, note = null, reqMeta = {}) {
    const doc = await documentRepository.findById(documentId, organizationId);
    if (!doc) {
      throw AppError.notFound('Document not found in organization', 'DOCUMENT_NOT_FOUND');
    }
    const version = await documentVersionRepository.findByVersionNumber(documentId, doc.current_version);
    if (!version) {
      throw AppError.notFound('Document version not found', 'VERSION_NOT_FOUND');
    }
    const latestScreening = await screeningRepository.findLatestByDocument(documentId, organizationId, version.id);
    const reviewCase = await reviewQueueRepository.ensureCase({
      documentId,
      versionId: version.id,
      screeningId: latestScreening?.id || null,
      organizationId,
      systemVerdict: latestScreening?.verdict === 'PASSED' ? 'NEEDS_REVIEW' : (latestScreening?.verdict || 'NEEDS_REVIEW'),
      actorUserId,
      note: note || 'Manual review requested by operator',
    });

    await auditService.log({
      actorUserId,
      action: AUDIT_ACTIONS.REVIEW_CASE_CREATED,
      resourceType: 'review_case',
      resourceId: reviewCase.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: {
        organizationId,
        documentId,
        versionId: version.id,
        systemVerdict: reviewCase.system_verdict,
      },
    });

    return reviewCase;
  }

  async claimCase(caseId, organizationId, actorUserId, reqMeta = {}) {
    const result = await reviewQueueRepository.claimCase(caseId, organizationId, actorUserId);
    if (result.status === 'NOT_FOUND') {
      throw AppError.notFound('Review case not found', 'REVIEW_CASE_NOT_FOUND');
    }
    if (result.status === 'ALREADY_RESOLVED') {
      throw AppError.conflict('Cannot claim an already resolved case', 'REVIEW_CASE_ALREADY_RESOLVED');
    }
    if (result.status === 'CONFLICT') {
      throw AppError.conflict(
        'This case is already claimed by another supervisor',
        'REVIEW_CLAIM_CONFLICT',
        { assignedTo: result.existing.assigned_to }
      );
    }

    const updated = await reviewQueueRepository.findById(caseId, organizationId);
    await auditService.log({
      actorUserId,
      action: AUDIT_ACTIONS.REVIEW_CASE_CLAIMED,
      resourceType: 'review_case',
      resourceId: caseId,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: {
        organizationId,
        documentId: updated.document_id,
        assignedTo: actorUserId,
      },
    });

    return updated;
  }

  async assignCase(caseId, organizationId, assigneeUserId, actorUserId, reqMeta = {}) {
    const assignee = await userRepository.findById(assigneeUserId);
    if (!assignee || assignee.status !== 'ACTIVE') {
      throw AppError.badRequest('Assignee user is not active or does not exist', 'INVALID_ASSIGNEE');
    }
    const member = await membershipRepository.findMember(organizationId, assigneeUserId);
    if (!member) {
      throw AppError.badRequest('Assignee is not a member of this organization', 'INVALID_ASSIGNEE');
    }

    const result = await reviewQueueRepository.assignCase(caseId, organizationId, assigneeUserId, actorUserId);
    if (result.status === 'NOT_FOUND') {
      throw AppError.notFound('Review case not found', 'REVIEW_CASE_NOT_FOUND');
    }
    if (result.status === 'ALREADY_RESOLVED') {
      throw AppError.conflict('Cannot assign an already resolved case', 'REVIEW_CASE_ALREADY_RESOLVED');
    }

    const updated = await reviewQueueRepository.findById(caseId, organizationId);
    await auditService.log({
      actorUserId,
      action: AUDIT_ACTIONS.REVIEW_CASE_ASSIGNED,
      resourceType: 'review_case',
      resourceId: caseId,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: {
        organizationId,
        documentId: updated.document_id,
        assignedTo: assigneeUserId,
      },
    });

    return updated;
  }

  async resolveCase(caseId, organizationId, { decision, note }, actorUserId, reqMeta = {}) {
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    if (cleanNote.length < 3) {
      throw AppError.badRequest('A mandatory note is required to resolve a review case', 'REVIEW_NOTE_REQUIRED');
    }

    const result = await reviewQueueRepository.resolveCase(
      caseId,
      organizationId,
      { decision, note: cleanNote },
      actorUserId
    );
    if (result.status === 'NOT_FOUND') {
      throw AppError.notFound('Review case not found', 'REVIEW_CASE_NOT_FOUND');
    }

    const updated = await reviewQueueRepository.findById(caseId, organizationId);
    await auditService.log({
      actorUserId,
      action: AUDIT_ACTIONS.REVIEW_CASE_RESOLVED,
      resourceType: 'review_case',
      resourceId: caseId,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: {
        organizationId,
        documentId: updated.document_id,
        systemVerdict: updated.system_verdict,
        officerDecision: decision,
        queueStatus: updated.queue_status,
        noteLength: cleanNote.length,
      },
    });

    return updated;
  }
}

export const reviewQueueService = new ReviewQueueService();
