// src/controllers/faceVerification.controller.js
import { faceVerificationService } from '../services/faceVerification/faceVerification.service.js';
import { faceVerificationSchema } from '../validators/faceVerification.validator.js';

import { z } from 'zod';
import { livenessChallengeService } from '../services/faceVerification/livenessChallenge.service.js';

const challengeProof = z.object({ challengeId: z.string().uuid(), nonce: z.string().length(43) });
import { AppError } from '../errors/AppError.js';

export class FaceVerificationController {
  async sample(req, res, next) {
    const input = challengeProof.extend({ sequence: z.coerce.number().int().min(0).max(1999) }).safeParse(req.body);
    if (!input.success || req.file?.mimetype !== 'image/jpeg') return next(AppError.badRequest('Expected JPEG and session details.'));
    try {
      const progress = await faceVerificationService.sample(req.params.id, req.organization.id, req.user.userId,
        input.data, req.file.buffer);
      res.set('Cache-Control', 'no-store').json({success:true, data:{progress}});
    } catch (error) { next(error); }
  }

  async cancel(req, res, next) {
    try {
      const input = challengeProof.safeParse(req.body);
      if (!input.success) throw AppError.badRequest('Invalid camera session.');
      const version = await faceVerificationService.current(req.params.id, req.organization.id);
      const checked = livenessChallengeService.inspect({...input.data, documentId:req.params.id,
        organizationId:req.organization.id, userId:req.user.userId, versionId:version.id}, true);
      if (checked.ok) livenessChallengeService.close(input.data.challengeId);
      res.json({success:true});
    } catch (error) { next(error); }
  }

  /** Issue a short-lived, single-use server-side liveness challenge. */
  async createLivenessChallenge(req, res, next) {
    try {
      const challenge = await faceVerificationService.createLivenessChallenge(
        req.params.id,
        req.organization.id,
        req.user.userId,
      );
      res.set('Cache-Control', 'no-store').status(200).json({
        success: true,
        data: { livenessChallenge: challenge },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Run biometric face verification against document
   * POST /api/v1/documents/:id/face-verification
   */
  async runFaceVerification(req, res, next) {
    try {
      const documentId = req.params.id;
      const organizationId = req.organization.id;
      const validated = faceVerificationSchema.parse(req.body || {});

      const result = await faceVerificationService.verifyFace(
        documentId,
        organizationId,
        validated,
        {
          userId: req.user.userId,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        }
      );

      res.set('Cache-Control', 'no-store').status(200).json({
        success: true,
        message: 'Biometric face verification analysis completed',
        data: {
          faceVerification: result,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Get latest face verification record
   * GET /api/v1/documents/:id/face-verification
   */
  async getFaceVerification(req, res, next) {
    try {
      const documentId = req.params.id;
      const organizationId = req.organization.id;
      const versionId = req.query.versionId;

      const result = await faceVerificationService.getLatestVerification(
        documentId,
        organizationId,
        versionId
      );

      res.set('Cache-Control', 'no-store').status(200).json({
        success: true,
        data: {
          faceVerification: result,
        },
      });
    } catch (err) {
      next(err);
    }
  }
}

export const faceVerificationController = new FaceVerificationController();
