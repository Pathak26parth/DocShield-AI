// src/lib/api/faceVerification.api.ts
import { apiClient } from './client';
import { FaceVerification } from '../../types';

export interface FaceVerificationOptions {
  versionNumber?: number;
  referenceFaceBase64?: string;
  threshold?: number;
  livenessResult?: {
    status: 'PASS' | 'FAIL';
    confidence?: number;
    reason?: string | null;
    stages_completed?: string[];
  };
  livenessVideoBase64?: string;
  livenessChallengeId?: string;
  livenessNonce?: string;
  manualReview?: boolean;
}

export interface LivenessChallenge {
  readiness: 'ready' | 'research';
  document: FaceQuality;
  versionId: string;
  challengeId: string;
  nonce: string;
  actions: Array<'CENTER' | 'BLINK' | 'TURN_LEFT' | 'TURN_RIGHT'>;
  durationSeconds: number;
  expiresAt: string;
}

export interface LivenessSampleProgress {
  correct: boolean;
  hint: string;
  completed: number;
  terminal: boolean;
  frames: number;
}

export interface FaceQuality {
  ok: boolean;
  count: number;
  reason?: string;
  portrait?: string;
  brightness?: number;
  sharpness?: number;
  landmarks?: [number, number][];
}
type ChallengeResponse = LivenessChallenge | { readiness: 'uncalibrated' | 'unavailable' | 'document_quality'; reason?: string };

export const faceVerificationApi = {
  sample: async (
    documentId: string,
    challengeId: string,
    nonce: string,
    sequence: number,
    frame: Blob,
    signal: AbortSignal,
  ): Promise<LivenessSampleProgress> => {
    const form = new FormData();
    form.append('challengeId', challengeId);
    form.append('nonce', nonce);
    form.append('sequence', String(sequence));
    form.append('frame', frame, 'frame.jpg');
    const res = await apiClient<{ data: { progress: LivenessSampleProgress } }>(
      `/documents/${documentId}/face-verification/live-frame`,
      { method: 'POST', body: form, signal },
    );
    return res.data.progress;
  },

  cancel: async (documentId: string, challengeId: string, nonce: string): Promise<void> => {
    await apiClient.post(`/documents/${documentId}/face-verification/cancel`, {
      challengeId,
      nonce,
    });
  },

  createLivenessChallenge: async (documentId: string): Promise<ChallengeResponse> => {
    const res = await apiClient.post<{ success: boolean; data: { livenessChallenge: ChallengeResponse } }>(
      `/documents/${documentId}/face-verification/liveness-challenge`,
      {},
    );
    return res.data?.livenessChallenge ?? (res as any)?.livenessChallenge ?? (res as any);
  },

  /**
   * Run biometric face detection, liveness, and verification
   */
  verifyFace: async (
    documentId: string,
    options: FaceVerificationOptions = {}
  ): Promise<FaceVerification> => {
    const res = await apiClient.post<{ success: boolean; data: { faceVerification: FaceVerification } }>(
      `/documents/${documentId}/face-verification`,
      options
    );
    return res.data?.faceVerification ?? (res as any)?.faceVerification ?? (res as any);
  },

  /**
   * Get latest face verification result
   */
  getFaceVerification: async (
    documentId: string,
    versionId?: string
  ): Promise<FaceVerification> => {
    const params = versionId ? { versionId } : undefined;
    const res = await apiClient.get<{ success: boolean; data: { faceVerification: FaceVerification } }>(
      `/documents/${documentId}/face-verification`,
      { params }
    );
    return res.data?.faceVerification ?? (res as any)?.faceVerification ?? (res as any);
  },
};
