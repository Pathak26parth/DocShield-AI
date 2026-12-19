// src/routes/audit.routes.js
import { Router } from 'express';
import { auditController } from '../controllers/audit.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', requireAuth, requirePermission('audit_logs:read'), auditController.listAuditLogs);

export default router;
