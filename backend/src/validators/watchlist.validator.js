// src/validators/watchlist.validator.js
import { z } from 'zod';

const optionalDateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null));

const optionalExpiryString = z
  .string()
  .refine((v) => !v || !Number.isNaN(Date.parse(v)), 'Expiry must be a valid ISO date')
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null));

export const createWatchlistSchema = z.object({
  documentNumber: z.string().min(3, 'Document number must be at least 3 characters').max(100),
  fullName: z.string().max(255).optional().nullable(),
  dateOfBirth: optionalDateString,
  nationality: z.string().max(10).optional().nullable(),
  reason: z.string().min(3, 'Reason is required').max(255),
  riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('CRITICAL'),
  listedBy: z.string().max(255).default('local watchlist'),
  expiresAt: optionalExpiryString,
  metadata: z.record(z.any()).optional(),
});

export const updateWatchlistSchema = z.object({
  documentNumber: z.string().min(3).max(100).optional(),
  fullName: z.string().max(255).nullable().optional(),
  dateOfBirth: optionalDateString,
  nationality: z.string().max(10).nullable().optional(),
  reason: z.string().min(3).max(255).optional(),
  riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  listedBy: z.string().max(255).optional(),
  expiresAt: optionalExpiryString,
  isActive: z.boolean().optional(),
});

export const importWatchlistCsvSchema = z.object({
  csvText: z.string().min(1, 'CSV content is required'),
});

export const queryWatchlistSchema = z.object({
  search: z.string().optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
  page: z.union([z.string().regex(/^\d+$/).transform(Number), z.number()]).optional().default(1),
  limit: z.union([z.string().regex(/^\d+$/).transform(Number), z.number()]).optional().default(50),
});
