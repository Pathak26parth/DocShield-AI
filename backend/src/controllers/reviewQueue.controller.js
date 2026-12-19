// src/controllers/reviewQueue.controller.js
import { reviewQueueService } from '../services/reviewQueue.service.js';
import { ResponseUtil } from '../utils/response.js';

export class ReviewQueueController {
  listQueue = async (req, res, next) => {
    try {
      const result = await reviewQueueService.listQueue(req.organization.id, {
        status: req.query.status || undefined,
        documentType: req.query.documentType || undefined,
        startDate: req.query.startDate || undefined,
        endDate: req.query.endDate || undefined,
        assignee: req.query.assignee || undefined,
        page: req.query.page,
        limit: req.query.limit,
      });
      return ResponseUtil.sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  };

  getCase = async (req, res, next) => {
    try {
      const details = await reviewQueueService.getCaseDetails(req.params.caseId, req.organization.id);
      return ResponseUtil.sendSuccess(res, details);
    } catch (error) {
      next(error);
    }
  };

  claimCase = async (req, res, next) => {
    try {
      const reviewCase = await reviewQueueService.claimCase(
        req.params.caseId,
        req.organization.id,
        req.user.userId,
        { ip: req.ip, userAgent: req.headers['user-agent'] }
      );
      return ResponseUtil.sendSuccess(res, { reviewCase }, 'Review case claimed');
    } catch (error) {
      next(error);
    }
  };

  assignCase = async (req, res, next) => {
    try {
      const reviewCase = await reviewQueueService.assignCase(
        req.params.caseId,
        req.organization.id,
        req.body.assigneeUserId,
        req.user.userId,
        { ip: req.ip, userAgent: req.headers['user-agent'] }
      );
      return ResponseUtil.sendSuccess(res, { reviewCase }, 'Review case assigned');
    } catch (error) {
      next(error);
    }
  };

  resolveCase = async (req, res, next) => {
    try {
      const reviewCase = await reviewQueueService.resolveCase(
        req.params.caseId,
        req.organization.id,
        req.body,
        req.user.userId,
        { ip: req.ip, userAgent: req.headers['user-agent'] }
      );
      return ResponseUtil.sendSuccess(res, { reviewCase }, 'Review case resolved');
    } catch (error) {
      next(error);
    }
  };

  requestDocumentReview = async (req, res, next) => {
    try {
      const reviewCase = await reviewQueueService.requestManualReview(
        req.params.id,
        req.organization.id,
        req.user.userId,
        req.body?.note || null,
        { ip: req.ip, userAgent: req.headers['user-agent'] }
      );
      return ResponseUtil.sendSuccess(res, { reviewCase }, 'Document submitted to review queue', 201);
    } catch (error) {
      next(error);
    }
  };
}

export const reviewQueueController = new ReviewQueueController();
