// src/routes/user.routes.js
import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  updateMeSchema,
  updatePasswordSchema,
  createUserAdminSchema,
  updateUserAdminSchema,
  inviteUserAdminSchema,
} from '../validators/user.validator.js';

const router = Router();

// Profile endpoints
router.get('/me', requireAuth, userController.getMe);
router.patch('/me', requireAuth, validateBody(updateMeSchema), userController.updateMe);
router.patch('/me/password', requireAuth, validateBody(updatePasswordSchema), userController.updatePassword);

// Administrative User Management endpoints
router.get('/roles', requireAuth, requirePermission('roles:read'), userController.listRoles);
router.post('/invite', requireAuth, requirePermission('users:create'), validateBody(inviteUserAdminSchema), userController.inviteUser);
router.get('/', requireAuth, requirePermission('users:read'), userController.listUsers);
router.get('/:id', requireAuth, requirePermission('users:read'), userController.getUserById);
router.post('/', requireAuth, requirePermission('users:create'), validateBody(createUserAdminSchema), userController.createUser);
router.patch('/:id', requireAuth, requirePermission('users:update'), validateBody(updateUserAdminSchema), userController.updateUser);
router.post('/:id/revoke-sessions', requireAuth, requirePermission('users:update'), userController.revokeSessions);
router.delete('/:id', requireAuth, requirePermission('users:delete'), userController.deleteUser);

export default router;
