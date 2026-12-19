// src/routes/watchlist.routes.js
import { Router } from 'express';
import { watchlistController } from '../controllers/watchlist.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { resolveOrganization } from '../middleware/organization.middleware.js';
import { validateBody, validateQuery } from '../middleware/validate.middleware.js';
import { createWatchlistSchema, queryWatchlistSchema } from '../validators/watchlist.validator.js';

const router = Router();

// List watchlists (Supervisor, Auditor, Admin)
router.get(
  '/',
  requireAuth,
  requirePermission('watchlist:read'),
  resolveOrganization,
  validateQuery(queryWatchlistSchema),
  watchlistController.listWatchlists
);

// Create new watchlist entry (Supervisor, Admin)
router.post(
  '/',
  requireAuth,
  requirePermission('watchlist:create'),
  resolveOrganization,
  validateBody(createWatchlistSchema),
  watchlistController.createWatchlist
);

// Delete / deactivate watchlist entry (Supervisor, Admin)
router.delete(
  '/:id',
  requireAuth,
  requirePermission('watchlist:delete'),
  resolveOrganization,
  watchlistController.deleteWatchlist
);

export default router;
