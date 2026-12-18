// src/services/user.service.js
import { userRepository } from '../repositories/user.repository.js';
import { auditService } from './audit.service.js';
import { CryptoUtil } from '../utils/crypto.js';
import { AppError } from '../errors/AppError.js';
import { AUDIT_ACTIONS } from '../config/constants.js';

export class UserService {
  formatUser(user, authz = { roles: [], permissions: [] }) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatar_url,
      status: user.status,
      emailVerified: Boolean(user.email_verified),
      lastLoginAt: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
      createdAt: new Date(user.created_at).toISOString(),
      updatedAt: new Date(user.updated_at).toISOString(),
      roles: authz.roles || [],
      permissions: authz.permissions || [],
    };
  }

  async getProfile(userId) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async updateProfile(userId, data) {
    const updated = await userRepository.update(userId, data);
    if (!updated) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }

    await auditService.log({
      actorUserId: userId,
      action: AUDIT_ACTIONS.USER_UPDATED,
      resourceType: 'user',
      resourceId: userId,
      metadata: { fields: Object.keys(data) },
    });

    const authz = await userRepository.getUserRolesAndPermissions(updated.id);
    return this.formatUser(updated, authz);
  }

  async updatePassword(userId, currentPass, newPass) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }

    const isValid = await CryptoUtil.comparePassword(currentPass, user.password_hash);
    if (!isValid) {
      throw AppError.badRequest('Current password is incorrect', 'AUTH_INVALID_CURRENT_PASSWORD');
    }

    const newHash = await CryptoUtil.hashPassword(newPass);
    await userRepository.updatePassword(userId, newHash);

    await auditService.log({
      actorUserId: userId,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      resourceType: 'user',
      resourceId: userId,
    });
  }

  async listUsers(page = 1, limit = 10, search = null) {
    const { users, total } = await userRepository.list(page, limit, search);
    const roleMap = await userRepository.getRolesForUsers(users.map((u) => u.id));
    const sanitizedUsers = users.map((u) => this.formatUser(u, { roles: roleMap.get(u.id) || [], permissions: [] }));
    return { users: sanitizedUsers, total };
  }

  async getUserById(id) {
    const user = await userRepository.findById(id);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async createUserByAdmin(data, adminUserId) {
    const existing = await userRepository.findByEmail(data.email);
    if (existing) {
      throw AppError.conflict('User with this email already exists', 'AUTH_EMAIL_EXISTS');
    }

    const passwordHash = await CryptoUtil.hashPassword(data.password);
    const user = await userRepository.create({
      name: data.name,
      email: data.email,
      passwordHash,
      status: data.status || 'ACTIVE',
      emailVerified: data.emailVerified ?? true,
    });

    if (Array.isArray(data.roles) && data.roles.length > 0) {
      await userRepository.assignRolesBySlug(user.id, data.roles);
    }

    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.USER_CREATED,
      resourceType: 'user',
      resourceId: user.id,
      metadata: { email: user.email },
    });

    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async updateUserByAdmin(id, data, adminUserId) {
    const user = await userRepository.update(id, data);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }

    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.USER_UPDATED,
      resourceType: 'user',
      resourceId: id,
      metadata: data,
    });

    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async deleteUserByAdmin(id, adminUserId) {
    const user = await userRepository.findById(id);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }

    await userRepository.delete(id);

    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.USER_DELETED,
      resourceType: 'user',
      resourceId: id,
      metadata: { email: user.email },
    });
  }
}

export const userService = new UserService();
