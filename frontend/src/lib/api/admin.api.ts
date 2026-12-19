// src/lib/api/admin.api.ts
import { apiClient } from './client';

export interface StageLatencySummary {
  count: number;
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface SystemTelemetry {
  timestamp: string;
  latencyMs: number;
  database: {
    status: 'connected' | 'unavailable';
    latencyMs: number | null;
  };
  aiService: {
    url: string;
    status: 'ready' | 'not_ready' | 'unavailable';
    ready: boolean | null;
    serviceVersion: string;
    faceReadiness: {
      ready?: boolean;
      models_ready?: boolean;
      version?: string;
      face_model?: string;
      thresholds_calibrated?: boolean;
      liveness_profile_version?: string;
    } | null;
    loadedModels: Array<{
      name: string;
      version: string;
    }>;
  };
  calibrations: {
    liveness: { version: string; status: string; engine: string };
    risk: { version: string; status: string };
    tamperingFusion: { version: string; status: string };
    tamperingDetectors: { version: string; status: string };
  };
  stageLatencies: {
    documentProcessing: StageLatencySummary;
    tamperingForensics: StageLatencySummary;
    faceVerification: StageLatencySummary;
  };
  system: {
    platform: string;
    arch: string;
    hostname: string;
    osRelease: string;
    nodeVersion: string;
    processUptimeSeconds: number;
    osUptimeSeconds: number;
    cpu: {
      model: string;
      cores: number;
      loadAvg1m: number | null;
      loadAvg5m: number | null;
      loadAvg15m: number | null;
    };
    memory: {
      totalMB: number;
      usedMB: number;
      freeMB: number;
      usagePercent: number | null;
      heapUsedMB: number;
      heapTotalMB: number;
      rssMB: number;
    };
  };
  metrics: {
    totalOrganizations: number;
    totalUsers: number;
    totalDocuments: number;
    totalScreenings: number;
    reviewQueueSize: number;
    totalFraudCatches: number;
    totalActiveWatchlists: number;
    totalFaceVerifications: number;
    biometricSuccessRatePercent: number | null;
    totalAuditEvents: number;
  };
}

export interface PolicyEntry<T = number | string> {
  key: string;
  label: string;
  description: string;
  type: 'number' | 'enum';
  value: T;
  defaultValue: T;
  min: number | null;
  max: number | null;
  step: number | null;
  allowedValues: string[] | null;
  source: 'default' | 'database';
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

export interface EffectivePolicies {
  face_match_threshold: PolicyEntry<number>;
  liveness_strictness: PolicyEntry<'STANDARD' | 'STRICT'>;
  tampering_sensitivity: PolicyEntry<number>;
  session_inactivity_timeout: PolicyEntry<number>;
  livenessConfig: {
    label: string;
    challengeTimeoutMs: number;
    requiredPoseSteps: number;
    minLivenessPassScore: number;
    requireBlink: boolean;
  };
}

export interface PolicyUpdatePayload {
  face_match_threshold?: number;
  liveness_strictness?: 'STANDARD' | 'STRICT';
  tampering_sensitivity?: number;
  session_inactivity_timeout?: number;
}

export interface AdminOverview {
  recentScreenings: Array<{
    id: string;
    document_id: string;
    document_name?: string;
    document_type?: string;
    organization_name?: string;
    verdict: string;
    overall_risk_score: number;
    overall_risk_level: string;
    created_at: string;
  }>;
  recentAudits: Array<{
    id: string;
    action: string;
    resource_type: string;
    description: string;
    created_at: string;
    ip_address?: string;
    user_name?: string;
    user_email?: string;
  }>;
  topWatchlists: Array<{
    id: string;
    full_name?: string;
    document_number?: string;
    nationality?: string;
    reason: string;
    risk_level: string;
    listed_by?: string;
    source?: string;
    created_at: string;
  }>;
  counts?: {
    totalUsers: number;
    totalScreenings: number;
    reviewQueueSize: number;
    totalActiveWatchlists: number;
  };
}

export const adminApi = {
  getTelemetry: async (): Promise<SystemTelemetry> => {
    const res = await apiClient<{ success: boolean; data: SystemTelemetry }>('/admin/telemetry');
    return res.data;
  },

  getOverview: async (): Promise<AdminOverview> => {
    const res = await apiClient<{ success: boolean; data: AdminOverview }>('/admin/overview');
    return res.data;
  },

  getPolicies: async (): Promise<EffectivePolicies> => {
    const res = await apiClient<{ success: boolean; data: { policies: EffectivePolicies } }>('/admin/policies');
    return res.data.policies;
  },

  updatePolicies: async (payload: PolicyUpdatePayload): Promise<EffectivePolicies> => {
    const res = await apiClient<{ success: boolean; data: { policies: EffectivePolicies } }>('/admin/policies', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data.policies;
  },
};
