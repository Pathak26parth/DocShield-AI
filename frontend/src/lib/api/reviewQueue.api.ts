// src/lib/api/reviewQueue.api.ts
import { apiClient } from './client';

export type ReviewQueueStatus = 'OPEN' | 'CLAIMED' | 'APPROVED' | 'REJECTED' | 'RETAKE_REQUESTED';
export type OfficerDecision = 'APPROVE' | 'REJECT' | 'REQUEST_RETAKE';

export interface ReviewCase {
  id: string;
  document_id: string;
  version_id: string;
  screening_id: string | null;
  organization_id: string;
  system_verdict: string;
  queue_status: ReviewQueueStatus;
  officer_decision: OfficerDecision | null;
  decision_note: string | null;
  assigned_to: string | null;
  assigned_by: string | null;
  claimed_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  document_name: string;
  document_type: string;
  original_filename: string;
  overall_risk_score?: number;
  overall_risk_level?: string;
  latest_screening_verdict?: string;
  screening_summary?: string;
  uploader_name?: string;
  uploader_email?: string;
  assignee_name?: string;
  assignee_email?: string;
  resolver_name?: string;
  resolver_email?: string;
}

export interface ReviewCaseEvent {
  id: string;
  review_case_id: string;
  event_type: 'CREATED' | 'CLAIMED' | 'ASSIGNED' | 'RESOLVED';
  actor_user_id: string | null;
  assignee_user_id: string | null;
  decision: string | null;
  note: string | null;
  created_at: string;
  actor_name?: string;
  actor_email?: string;
  assignee_name?: string;
  assignee_email?: string;
}

export interface ReviewQueueListResponse {
  cases: ReviewCase[];
  total: number;
  page: number;
  limit: number;
  counts: Record<ReviewQueueStatus, number>;
  oldestWaitingCase: {
    id: string;
    document_id: string;
    queue_status: ReviewQueueStatus;
    system_verdict: string;
    created_at: string;
    document_name: string;
    document_type: string;
  } | null;
}

export const reviewQueueApi = {
  listQueue: async (params?: {
    status?: string;
    documentType?: string;
    startDate?: string;
    endDate?: string;
    assignee?: string;
    page?: number;
    limit?: number;
  }): Promise<ReviewQueueListResponse> => {
    const res = await apiClient<{ success: boolean; data: ReviewQueueListResponse }>('/admin/review-queue', {
      params,
    });
    return res.data;
  },

  getCase: async (caseId: string) => {
    const res = await apiClient<{
      success: boolean;
      data: {
        reviewCase: ReviewCase;
        history: ReviewCaseEvent[];
        evidence: {
          document: any;
          versionId: string | null;
          extraction: any;
          tampering: any;
          faceVerification: any;
          riskScore: any;
          screening: any;
        };
      };
    }>(`/admin/review-queue/${caseId}`);
    return res.data;
  },

  claimCase: async (caseId: string): Promise<ReviewCase> => {
    const res = await apiClient<{ success: boolean; data: { reviewCase: ReviewCase } }>(
      `/admin/review-queue/${caseId}/claim`,
      { method: 'POST' }
    );
    return res.data.reviewCase;
  },

  assignCase: async (caseId: string, assigneeUserId: string): Promise<ReviewCase> => {
    const res = await apiClient<{ success: boolean; data: { reviewCase: ReviewCase } }>(
      `/admin/review-queue/${caseId}/assign`,
      {
        method: 'POST',
        body: JSON.stringify({ assigneeUserId }),
      }
    );
    return res.data.reviewCase;
  },

  resolveCase: async (
    caseId: string,
    payload: { decision: OfficerDecision; note: string }
  ): Promise<ReviewCase> => {
    const res = await apiClient<{ success: boolean; data: { reviewCase: ReviewCase } }>(
      `/admin/review-queue/${caseId}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.data.reviewCase;
  },
};
