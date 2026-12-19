// src/services/user.service.js
import { v4 as uuidv4 } from 'uuid';
import { userRepository } from '../repositories/user.repository.js';
import { tokenRepository } from '../repositories/token.repository.js';
import { organizationRepository } from '../repositories/organization.repository.js';
import { membershipRepository } from '../repositories/membership.repository.js';
import { invitationService } from './invitation.service.js';
import { auditService } from './audit.service.js';
import { CryptoUtil } from '../utils/crypto.js';
import { AppError } from '../errors/AppError.js';
import { AUDIT_ACTIONS } from '../config/constants.js';
import logger from '../utils/logger.js';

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

  async listUsers(page = 1, limit = 10, search = null, filters = {}) {
    const { users, total } = await userRepository.list(page, limit, search, filters);
    const roleMap = await userRepository.getRolesForUsers(users.map((u) => u.id));
    const sanitizedUsers = users.map((u) => this.formatUser(u, { roles: roleMap.get(u.id) || [], permissions: [] }));
    return { users: sanitizedUsers, total };
  }

  async listRoles() {
    return userRepository.listRoles();
  }

  async getUserById(id) {
    const user = await userRepository.findById(id);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async createUserByAdmin(data, adminUserId, reqMeta = {}) {
    const existing = await userRepository.findByEmail(data.email);
    if (existing) {
      throw AppError.conflict('User with this email already exists', 'AUTH_EMAIL_EXISTS');
    }

    const rolesToAssign = Array.isArray(data.roles) && data.roles.length > 0 ? data.roles : ['screening_officer'];
    const primaryRole = await userRepository.findRoleBySlug(rolesToAssign[0]);
    if (!primaryRole) {
      throw AppError.badRequest(`Unknown role: ${rolesToAssign[0]}`, 'ROLE_NOT_FOUND');
    }

    const passwordHash = await CryptoUtil.hashPassword(data.password);
    const user = await userRepository.create({
      name: data.name,
      email: data.email,
      passwordHash,
      status: data.status || 'ACTIVE',
      emailVerified: data.emailVerified ?? true,
    });

    await userRepository.assignRolesBySlug(user.id, rolesToAssign);

    // Ensure user belongs to the primary organization
    const defaultOrg = await organizationRepository.findBySlug('global-security');
    if (defaultOrg) {
      const existingMember = await membershipRepository.findMember(defaultOrg.id, user.id);
      if (!existingMember) {
        await membershipRepository.addMember({
          id: uuidv4(),
          organizationId: defaultOrg.id,
          userId: user.id,
          roleId: primaryRole.id,
          status: 'ACTIVE',
        });
      }
    }

    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.USER_CREATED,
      resourceType: 'user',
      resourceId: user.id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: { email: user.email, roles: rolesToAssign, status: user.status },
    });

    const authz = await userRepository.getUserRolesAndPermissions(user.id);
    return this.formatUser(user, authz);
  }

  async inviteUserByAdmin({ email, role }, adminUserId, reqMeta = {}) {
    const roleRecord = await userRepository.findRoleBySlug(role);
    if (!roleRecord) {
      throw AppError.badRequest(`Unknown role: ${role}`, 'ROLE_NOT_FOUND');
    }
    const defaultOrg = await organizationRepository.findBySlug('global-security');
    if (!defaultOrg) {
      throw AppError.notFound('Primary organization not found', 'ORGANIZATION_NOT_FOUND');
    }
    const result = await invitationService.createInvitation(
      defaultOrg.id,
      email,
      roleRecord.id,
      adminUserId,
      reqMeta
    );
    logger.info(`[EmailStub] Invitation for ${email} (${roleRecord.slug}): ${result.invitationLink}`);
    return {
      invitation: result.invitation,
      invitationLink: result.invitationLink,
      role: roleRecord.slug,
    };
  }

  async updateUserByAdmin(id, data, adminUserId, reqMeta = {}) {
    const existing = await userRepository.findById(id);
    if (!existing) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const previousAuthz = await userRepository.getUserRolesAndPermissions(id);
    const isCurrentlyAdmin = previousAuthz.roles.includes('super_admin');

    const disabling = data.status && ['INACTIVE', 'SUSPENDED'].includes(data.status) && existing.status === 'ACTIVE';
    const demoting = Array.isArray(data.roles) && isCurrentlyAdmin && !data.roles.includes('super_admin');

    if (disabling && isCurrentlyAdmin) {
      const remainingAdmins = await userRepository.countActiveAdmins(id);
      if (remainingAdmins <= 0) {
        throw AppError.badRequest('Cannot disable the last active administrator', 'CANNOT_DISABLE_LAST_ADMIN');
      }
    }

    if (demoting) {
      const remainingAdmins = await userRepository.countActiveAdmins(id);
      if (remainingAdmins <= 0) {
        throw AppError.badRequest('Cannot demote the last active administrator', 'CANNOT_DEMOTE_LAST_ADMIN');
      }
    }

    const { roles, ...profileUpdates } = data;
    const updatedUser = await userRepository.update(id, profileUpdates);

    let assignedRoles = previousAuthz.roles;
    if (Array.isArray(roles) && roles.length > 0) {
      for (const slug of roles) {
        const foundRole = await userRepository.findRoleBySlug(slug);
        if (!foundRole) {
          throw AppError.badRequest(`Unknown role: ${slug}`, 'ROLE_NOT_FOUND');
        }
      }
      assignedRoles = await userRepository.replaceRolesBySlug(id, roles);
      await auditService.log({
        actorUserId: adminUserId,
        action: AUDIT_ACTIONS.ROLE_ASSIGNED,
        resourceType: 'user',
        resourceId: id,
        ipAddress: reqMeta.ip,
        userAgent: reqMeta.userAgent,
        metadata: {
          email: existing.email,
          before: { roles: previousAuthz.roles },
          after: { roles: assignedRoles },
        },
      });
    }

    if (data.status && data.status !== existing.status) {
      let revokedSessions = false;
      if (['INACTIVE', 'SUSPENDED'].includes(data.status)) {
        await tokenRepository.revokeAllUserTokens(id);
        revokedSessions = true;
      }
      await auditService.log({
        actorUserId: adminUserId,
        action: AUDIT_ACTIONS.USER_STATUS_CHANGED,
        resourceType: 'user',
        resourceId: id,
        ipAddress: reqMeta.ip,
        userAgent: reqMeta.userAgent,
        metadata: {
          email: existing.email,
          before: { status: existing.status },
          after: { status: data.status },
          refreshTokensRevoked: revokedSessions,
        },
      });
    }

    if (Object.keys(profileUpdates).some((k) => k !== 'status')) {
      await auditService.log({
        actorUserId: adminUserId,
        action: AUDIT_ACTIONS.USER_UPDATED,
        resourceType: 'user',
        resourceId: id,
        ipAddress: reqMeta.ip,
        userAgent: reqMeta.userAgent,
        metadata: {
          fields: Object.keys(profileUpdates).filter((k) => k !== 'status'),
        },
      });
    }

    const authz = await userRepository.getUserRolesAndPermissions(updatedUser.id);
    return this.formatUser(updatedUser, authz);
  }

  async revokeUserSessions(id, adminUserId, reqMeta = {}) {
    const user = await userRepository.findById(id);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    await tokenRepository.revokeAllUserTokens(id);
    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.SESSIONS_REVOKED,
      resourceType: 'user',
      resourceId: id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: { email: user.email },
    });
  }

  async deleteUserByAdmin(id, adminUserId, reqMeta = {}) {
    const user = await userRepository.findById(id);
    if (!user) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const authz = await userRepository.getUserRolesAndPermissions(id);
    if (authz.roles.includes('super_admin')) {
      const remainingAdmins = await userRepository.countActiveAdmins(id);
      if (remainingAdmins <= 0) {
        throw AppError.badRequest('Cannot delete the last active administrator', 'CANNOT_DISABLE_LAST_ADMIN');
      }
    }

    await tokenRepository.revokeAllUserTokens(id);
    await userRepository.delete(id);

    await auditService.log({
      actorUserId: adminUserId,
      action: AUDIT_ACTIONS.USER_DELETED,
      resourceType: 'user',
      resourceId: id,
      ipAddress: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      metadata: { email: user.email },
    });
  }
}

export const userService = new UserService();
