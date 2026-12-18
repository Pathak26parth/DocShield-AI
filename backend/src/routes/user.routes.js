// src/routes/user.routes.js
import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  updateMeSchema,
  updatePasswordSchema,
  createUserAdminSchema,
  updateUserAdminSchema,
} from '../validators/user.validator.js';

const router = Router();

// Profile endpoints
router.get('/me', requireAuth, userController.getMe);
router.patch('/me', requireAuth, validateBody(updateMeSchema), userController.updateMe);
router.patch('/me/password', requireAuth, validateBody(updatePasswordSchema), userController.updatePassword);

// Administrative User Management endpoints
router.get('/', requireAuth, requireSuperAdmin, userController.listUsers);
router.get('/:id', requireAuth, requireSuperAdmin, userController.getUserById);
router.post('/', requireAuth, requireSuperAdmin, validateBody(createUserAdminSchema), userController.createUser);
router.patch('/:id', requireAuth, requireSuperAdmin, validateBody(updateUserAdminSchema), userController.updateUser);
router.delete('/:id', requireAuth, requireSuperAdmin, userController.deleteUser);

export default router;
