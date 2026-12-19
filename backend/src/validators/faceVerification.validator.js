// src/validators/faceVerification.validator.js
import { z } from 'zod';

export const faceVerificationSchema = z.object({
  versionNumber: z.coerce.number().int().positive().optional(),
  referenceFaceBase64: z.string().optional(),
  referenceFaceBuffer: z.any().optional(),
  threshold: z.number().min(0).max(1).optional(),
  livenessResult: z
    .object({
      status: z.enum(['PASS', 'FAIL']),
      confidence: z.number().optional(),
      reason: z.string().nullable().optional(),
      stages_completed: z.array(z.string()).optional(),
    })
    .nullable()
    .optional(),
  livenessVideoBase64: z.string().max(8 * 1024 * 1024 + 100).nullable().optional(),
  livenessChallengeId: z.string().uuid().optional(),
  livenessNonce: z.string().min(32).max(128).optional(),
  manualReview: z.boolean().optional(),
});
