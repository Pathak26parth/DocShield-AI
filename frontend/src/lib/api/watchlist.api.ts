// src/lib/api/watchlist.api.ts
import { apiClient } from './client';
import { WatchlistEntry } from '../../types';

export interface CreateWatchlistParams {
  documentNumber: string;
  fullName?: string;
  dateOfBirth?: string | null;
  nationality?: string;
  reason: string;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  listedBy?: string;
  expiresAt?: string | null;
  metadata?: Record<string, any>;
}

export interface UpdateWatchlistParams {
  documentNumber?: string;
  fullName?: string | null;
  dateOfBirth?: string | null;
  nationality?: string | null;
  reason?: string;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  listedBy?: string;
  expiresAt?: string | null;
  isActive?: boolean;
}

export interface WatchlistCsvImportReport {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  createdIds: string[];
  errors: Array<{ row: number; documentNumber: string | null; error: string }>;
}

export interface WatchlistQueryParams {
  search?: string;
  includeInactive?: boolean;
  page?: number;
  limit?: number;
}

export const watchlistApi = {
  listWatchlists: async (params: WatchlistQueryParams = {}): Promise<{ data: WatchlistEntry[]; total: number }> => {
    const res = await apiClient.get<{
      success: boolean;
      data: WatchlistEntry[];
      pagination?: { total: number; page: number; limit: number; totalPages: number };
    }>('/watchlists', {
      params: {
        ...params,
        includeInactive: params.includeInactive ? 'true' : undefined,
      },
    });
    return {
      data: res.data || [],
      total: res.pagination?.total || (res.data ? res.data.length : 0),
    };
  },

  createWatchlistEntry: async (data: CreateWatchlistParams): Promise<WatchlistEntry> => {
    const res = await apiClient.post<{ success: boolean; data: WatchlistEntry }>('/watchlists', data);
    return res.data;
  },

  updateWatchlistEntry: async (id: string, data: UpdateWatchlistParams): Promise<WatchlistEntry> => {
    const res = await apiClient.patch<{ success: boolean; data: WatchlistEntry }>(`/watchlists/${id}`, data);
    return res.data;
  },

  importCsv: async (csvText: string): Promise<WatchlistCsvImportReport> => {
    const res = await apiClient.post<{ success: boolean; data: WatchlistCsvImportReport }>('/watchlists/import', {
      csvText,
    });
    return res.data;
  },

  deleteWatchlistEntry: async (id: string): Promise<{ success: boolean; message: string }> => {
    return apiClient.delete<{ success: boolean; message: string }>(`/watchlists/${id}`);
  },
};
