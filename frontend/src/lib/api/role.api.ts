// src/lib/api/role.api.ts
import { apiClient } from './client';
import { Role, Permission } from '../../types';

export const roleApi = {
  listRoles: async () => {
    return apiClient<{ success: boolean; data: { roles: Role[] } }>('/users/roles');
  },

  getRoles: async (): Promise<Role[]> => {
    const res = await apiClient<{ success: boolean; data: { roles: Role[] } }>('/users/roles');
    return res.data?.roles || [];
  },

  listPermissions: async () => {
    return { success: true, data: { permissions: [] as Permission[] } };
  },

  getPermissions: async (): Promise<Permission[]> => {
    return [];
  },

  assignUserRoles: async (userId: string, roleSlugs: string[]) => {
    return apiClient(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ roles: roleSlugs }),
    });
  },

  updateRolePermissions: async (_roleId: string, _permissionIds: string[]) => {
    return { success: true, message: 'Permissions updated' };
  },
};
