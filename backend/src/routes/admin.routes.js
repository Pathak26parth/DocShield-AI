// src/routes/admin.routes.js
import { Router } from 'express';
import { adminController } from '../controllers/admin.controller.js';
import { reviewQueueController } from '../controllers/reviewQueue.controller.js';
import { policyController } from '../controllers/policy.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { resolveOrganization } from '../middleware/organization.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { assignReviewCaseSchema, resolveReviewCaseSchema } from '../validators/reviewQueue.validator.js';

const router = Router();

// Admin telemetry and console routes require authentication + explicit permissions
router.use(requireAuth);

router.get('/telemetry', requirePermission('system_status:read'), (req, res, next) =>
  adminController.getSystemTelemetry(req, res, next)
);
router.get('/overview', requirePermission('admin:overview'), (req, res, next) =>
  adminController.getAdminOverview(req, res, next)
);

// Manual Review Queue routes
router.get(
  '/review-queue',
  requirePermission('review_queue:read'),
  resolveOrganization,
  reviewQueueController.listQueue
);
router.get(
  '/review-queue/:caseId',
  requirePermission('review_queue:read'),
  resolveOrganization,
  reviewQueueController.getCase
);
router.post(
  '/review-queue/:caseId/claim',
  requirePermission('review_queue:claim'),
  resolveOrganization,
  reviewQueueController.claimCase
);
router.post(
  '/review-queue/:caseId/assign',
  requirePermission('review_queue:claim'),
  resolveOrganization,
  validateBody(assignReviewCaseSchema),
  reviewQueueController.assignCase
);
router.post(
  '/review-queue/:caseId/resolve',
  requirePermission('review_queue:resolve'),
  resolveOrganization,
  validateBody(resolveReviewCaseSchema),
  reviewQueueController.resolveCase
);

// Security & Biometric Policy Governance
router.get('/policies', requirePermission('policies:read'), policyController.getPolicies);
router.put('/policies', requirePermission('policies:update'), policyController.updatePolicies);

export default router;
