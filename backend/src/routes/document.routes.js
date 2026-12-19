// src/routes/document.routes.js
import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import * as docController from '../controllers/document.controller.js';
import * as processingController from '../controllers/processing.controller.js';
import * as analysisController from '../controllers/analysis.controller.js';
import { tamperingController } from '../controllers/tampering.controller.js';
import { faceVerificationController } from '../controllers/faceVerification.controller.js';
import { riskController } from '../controllers/risk.controller.js';
import { screeningController } from '../controllers/screening.controller.js';
import { reviewQueueController } from '../controllers/reviewQueue.controller.js';
import { verificationController } from '../controllers/verification.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { resolveOrganization } from '../middleware/organization.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { uploadLimiter } from '../middleware/rateLimiter.middleware.js';
import { uploadDocumentSchema, updateDocumentSchema } from '../validators/document.validator.js';
import { triggerProcessingSchema } from '../validators/processing.validator.js';
import { runAnalysisSchema } from '../validators/analysis.validator.js';
import { runTamperingSchema } from '../validators/tampering.validator.js';
import { faceVerificationSchema } from '../validators/faceVerification.validator.js';
import { calculateRiskSchema } from '../validators/risk.validator.js';
import { runScreeningSchema } from '../validators/screening.validator.js';
import { UPLOAD_LIMITS } from '../config/constants.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES },
});

const router = Router();

// Upload document with metadata
router.post(
  '/',
  requireAuth,
  requirePermission('documents:create'),
  resolveOrganization,
  uploadLimiter,
  upload.single('file'),
  validate(uploadDocumentSchema),
  docController.uploadDocument
);

// List organization documents with filters and pagination
router.get(
  '/',
  requireAuth,
  resolveOrganization,
  docController.listDocuments
);

// Apply the same owner boundary to every document operation, including previews.
router.use('/:id', requireAuth, resolveOrganization, docController.requireOwner);

// Get single document metadata
router.get(
  '/:id',
  docController.getDocumentById
);

// Download document artifact stream
router.get(
  '/:id/download',
  docController.downloadDocument
);

// Preview document inline stream
router.get(
  '/:id/preview',
  docController.previewDocument
);

// Update document metadata
router.patch(
  '/:id',
  requirePermission('documents:update'),
  validate(updateDocumentSchema),
  docController.updateMetadata
);

// Soft delete / archive document
router.delete(
  '/:id',
  requirePermission('documents:delete'),
  docController.deleteDocument
);

// Upload new version for existing document
router.post(
  '/:id/versions',
  requirePermission('documents:upload_version'),
  uploadLimiter,
  upload.single('file'),
  docController.uploadNewVersion
);

// List version history
router.get(
  '/:id/versions',
  docController.listVersions
);

// Download specific historical version
router.get(
  '/:id/versions/:versionNumber/download',
  docController.downloadVersion
);

// Phase 5: Trigger Document Processing Pipeline
router.post(
  '/:id/process',
  requirePermission('documents:process'),
  validate(triggerProcessingSchema),
  processingController.triggerProcessing
);

// Phase 5: Get Document Processing Status
router.get(
  '/:id/processing-status',
  processingController.getProcessingStatus
);

// Phase 5: Get Extracted Text & Structured OCR Data
router.get(
  '/:id/extraction',
  processingController.getExtraction
);

// Phase 6: Run AI Document Intelligence Analysis
router.post(
  '/:id/analysis/run',
  requirePermission('analysis:run'),
  validate(runAnalysisSchema),
  analysisController.runAnalysis
);

// Phase 6: Get Latest AI Document Intelligence Analysis
router.get(
  '/:id/analysis',
  analysisController.getLatestAnalysis
);

// Phase 6: Get AI Security Findings
router.get(
  '/:id/findings',
  analysisController.getFindings
);

// Phase 6: Get AI Risk Indicators
router.get(
  '/:id/risk-indicators',
  analysisController.getRiskIndicators
);

// Phase 7: Run Tampering Forensics Analysis
router.post(
  '/:id/tampering/analyze',
  requirePermission('tampering:run'),
  validate(runTamperingSchema),
  tamperingController.runTamperingAnalysis
);

// Phase 7: Get Tampering Forensics Analysis
router.get(
  '/:id/tampering',
  tamperingController.getTamperingAnalysis
);

const biometricLimiter = rateLimit({ windowMs: 60_000, limit: 20, keyGenerator: req => req.user.userId });
router.post('/:id/face-verification/cancel', requirePermission('face_verification:run'), faceVerificationController.cancel);
router.post('/:id/face-verification/live-frame',
  requirePermission('face_verification:run'),
  rateLimit({ windowMs: 60_000, limit: 750, keyGenerator: req => req.user.userId }),
  multer({ limits: { fileSize: 256 * 1024, files: 1, fields: 3, fieldSize: 128 } }).single('frame'),
  faceVerificationController.sample,
);

// Phase 7: Run Face Verification
router.post(
  '/:id/face-verification/liveness-challenge',
  requirePermission('face_verification:run'),
  biometricLimiter, faceVerificationController.createLivenessChallenge,
);

router.post(
  '/:id/face-verification',
  requirePermission('face_verification:run'),
  biometricLimiter, validate(faceVerificationSchema),
  faceVerificationController.runFaceVerification
);

// Phase 7: Get Face Verification
router.get(
  '/:id/face-verification',
  faceVerificationController.getFaceVerification
);

// Phase 8: Calculate Risk Score
router.post(
  '/:id/risk/calculate',
  requirePermission('risk:run'),
  validate(calculateRiskSchema),
  riskController.calculateRisk
);

// Phase 8: Get Risk Score
router.get(
  '/:id/risk',
  riskController.getRiskScore
);

// Phase 8: Run Unified Document Screening Intelligence
router.post(
  '/:id/screening/run',
  requirePermission('screening:run'),
  validate(runScreeningSchema),
  screeningController.runScreening
);

// Phase 8: Get Unified Document Screening Intelligence
router.get(
  '/:id/screening',
  screeningController.getScreening
);

// Sequential Verification Pipeline Route
router.post(
  '/:id/verify-pipeline',
  requirePermission('documents:process'),
  verificationController.runVerificationPipeline
);

// Explicit manual review request by Officer / Supervisor / Admin
router.post(
  '/:id/request-review',
  requirePermission('screening:run'),
  reviewQueueController.requestDocumentReview
);

export default router;
