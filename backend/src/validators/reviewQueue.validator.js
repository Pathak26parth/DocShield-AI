// src/validators/reviewQueue.validator.js
import { z } from 'zod';

export const assignReviewCaseSchema = z.object({
  assigneeUserId: z.string().uuid('Valid assignee user ID is required'),
});

export const resolveReviewCaseSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_RETAKE']),
  note: z
    .string({ required_error: 'Resolution note is mandatory' })
    .trim()
    .min(3, 'Resolution note is mandatory and must be at least 3 characters')
    .max(2000),
});
