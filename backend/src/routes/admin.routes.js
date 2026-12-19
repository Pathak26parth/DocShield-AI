// src/routes/admin.routes.js
import { Router } from 'express';
import { adminController } from '../controllers/admin.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';

const router = Router();

// Admin telemetry and console routes require authentication + explicit permissions
router.use(requireAuth);

router.get('/telemetry', requirePermission('system_status:read'), (req, res, next) =>
  adminController.getSystemTelemetry(req, res, next)
);
router.get('/overview', requirePermission('admin:overview'), (req, res, next) =>
  adminController.getAdminOverview(req, res, next)
);

export default router;
