// src/middleware/auth.middleware.js
import { JwtUtil } from '../utils/jwt.js';
import { userRepository } from '../repositories/user.repository.js';
import { policyService } from '../services/policy.service.js';
import { AppError } from '../errors/AppError.js';

export const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw AppError.unauthorized('Authentication token missing or invalid', 'AUTH_TOKEN_MISSING');
    }

    const token = authHeader.split(' ')[1];
    const payload = JwtUtil.verifyAccessToken(token);

    const user = await userRepository.findById(payload.userId);
    if (!user || user.status === 'SUSPENDED' || user.status === 'INACTIVE') {
      throw AppError.unauthorized('User account has been disabled or removed', 'AUTH_ACCOUNT_DISABLED');
    }

    // Enforce configured session inactivity timeout policy
    const policies = await policyService.getEffectivePolicies();
    const timeoutMinutes = Number(policies.session_inactivity_timeout?.value || 30);
    const timeoutMs = timeoutMinutes * 60 * 1000;
    const lastActivityAt = user.last_active_at
      ? new Date(user.last_active_at).getTime()
      : (payload.iat ? payload.iat * 1000 : Date.now());
    const inactiveMs = Date.now() - lastActivityAt;

    if (inactiveMs > timeoutMs) {
      throw AppError.unauthorized(
        `Session expired after ${timeoutMinutes} minutes of inactivity. Please sign in again.`,
        'AUTH_SESSION_INACTIVE_TIMEOUT'
      );
    }

    if (inactiveMs > 30_000) {
      await userRepository.touchLastActive(user.id).catch(() => {});
    }

    const authz = await userRepository.getUserRolesAndPermissions(user.id);

    req.user = {
      userId: user.id,
      id: user.id,
      email: user.email,
      name: user.name,
      status: user.status,
      roles: authz.roles,
      permissions: authz.permissions,
    };

    next();
  } catch (error) {
    next(error);
  }
};

export const requireSuperAdmin = (req, res, next) => {
  if (!req.user) {
    return next(AppError.unauthorized('Authentication required', 'AUTH_TOKEN_MISSING'));
  }
  if (!req.user.roles?.includes('super_admin')) {
    return next(AppError.forbidden('Administrator clearance required', 'ADMIN_ACCESS_REQUIRED'));
  }
  return next();
};

export const requirePermission = (...requiredPermissions) => (req, res, next) => {
  if (!req.user) {
    return next(AppError.unauthorized('Authentication required', 'AUTH_TOKEN_MISSING'));
  }
  const userPermissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];
  const hasAll = requiredPermissions.every((perm) => userPermissions.includes(perm));
  if (!hasAll) {
    return next(
      AppError.forbidden('Insufficient permissions for this action', 'FORBIDDEN_INSUFFICIENT_PERMISSIONS')
    );
  }
  return next();
};

export const requireRole = (...requiredRoles) => (req, res, next) => {
  if (!req.user) {
    return next(AppError.unauthorized('Authentication required', 'AUTH_TOKEN_MISSING'));
  }
  const userRoles = Array.isArray(req.user.roles) ? req.user.roles : [];
  const hasAny = requiredRoles.some((role) => userRoles.includes(role));
  if (!hasAny) {
    return next(AppError.forbidden('Role clearance required', 'FORBIDDEN_ROLE_REQUIRED'));
  }
  return next();
};

export const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const payload = JwtUtil.verifyAccessToken(token);
      req.user = payload;
    }
  } catch (err) {
    // Ignore invalid optional tokens
  }
  next();
};
