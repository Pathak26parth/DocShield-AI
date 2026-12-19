// src/lib/api/audit.api.ts
import { apiClient } from './client';
import { AuditLog } from '../../types';

export interface AuditFilterParams {
  page?: number;
  limit?: number;
  actorUserId?: string;
  action?: string;
  resourceType?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}

export const auditApi = {
  listAuditLogs: (params?: AuditFilterParams) => {
    return apiClient<{
      success: boolean;
      data: AuditLog[];
      pagination: { total: number; page: number; limit: number; totalPages: number };
    }>('/audit-logs', { params });
  },

  exportCsv: async (params?: Omit<AuditFilterParams, 'page' | 'limit'>): Promise<Blob> => {
    return apiClient<Blob>('/audit-logs/export', {
      params,
      isBlob: true,
    });
  },
};
