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
  simulateMismatch?: boolean;
  simulateInconclusive?: boolean;
  simulateNoFace?: boolean;
  simulateMultipleFaces?: boolean;
  simulatePoorQuality?: boolean;
  simulateLivenessFail?: boolean;
}

export interface LivenessChallenge {
  readiness?: 'ready' | 'uncalibrated' | 'unavailable';
  challengeId: string;
  nonce: string;
  actions: Array<'CENTER' | 'TURN_LEFT' | 'TURN_RIGHT'>;
  durationSeconds: number;
  expiresAt: string;
}

export const faceVerificationApi = {
  createLivenessChallenge: async (documentId: string): Promise<LivenessChallenge> => {
    const res = await apiClient.post<{ success: boolean; data: { livenessChallenge: LivenessChallenge } }>(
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
