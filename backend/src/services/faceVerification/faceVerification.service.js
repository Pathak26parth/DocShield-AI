import crypto from 'node:crypto';
import { faceVerificationRepository } from '../../repositories/faceVerification.repository.js';
import { documentVersionRepository } from '../../repositories/documentVersion.repository.js';
import { documentRepository } from '../../repositories/document.repository.js';
import { storageService } from '../storage.service.js';
import { auditService } from '../audit.service.js';
import { AUDIT_ACTIONS } from '../../config/constants.js';
import { AppError } from '../../errors/AppError.js';
import { aiClient } from '../ai/aiClient.js';
import { livenessChallengeService as challenges } from './livenessChallenge.service.js';
import { policyService } from '../policy.service.js';

const unavailable = () => ({
  outcome: 'VERIFICATION_UNAVAILABLE', liveness: 'UNAVAILABLE', comparison: 'NOT_RUN',
  reason_code: 'SERVICE_UNAVAILABLE', reason: 'Biometric processing unavailable. Retry or request review.',
});
const review = (reason_code, reason) => ({
  outcome: 'MANUAL_REVIEW_REQUIRED', liveness: 'INCONCLUSIVE', comparison: 'NOT_RUN', reason_code, reason,
});

// Validate the internal service contract before storing evidence. Never persist raw model output.
export function decision(raw, challenge, policyOverrides = null) {
  if (raw?.engine !== 'docshield-live-v4' || !raw.reason_code || !raw.reason) return unavailable();
  let { engine, calibrated, calibration_version, face_model, active, passive, continuity, inference_ms, sampled_face_frames, blurred_frames,
    aggregate_frames, spoof_score, comparison, liveness, outcome, reason_code, reason, similarity,
    threshold, mismatch_threshold, doc_quality, live_quality } = raw;
  const strictness = policyOverrides?.strictnessConfig;
  const minFrames = strictness?.minClearFrames ?? 30;
  const complete = active === 'COMPLETED' && passive === 'LIVE_CLASS' && continuity === 'CONSISTENT'
    && doc_quality?.ok === true && live_quality?.ok === true && doc_quality.count === 1 && live_quality.count === 1
    && face_model === 'buffalo_s' && Number.isInteger(sampled_face_frames) && sampled_face_frames >= minFrames
    && Number.isInteger(blurred_frames) && blurred_frames >= 0 && blurred_frames * 3 <= sampled_face_frames
    && sampled_face_frames + blurred_frames <= 2000
    && Number.isInteger(aggregate_frames) && aggregate_frames >= 3 && aggregate_frames <= 8
    && Number.isFinite(spoof_score) && spoof_score >= 0 && spoof_score <= 1
    && challenge.actions.length === 4 && challenge.actions[1] === 'BLINK'
    && JSON.stringify(raw.challenge_actions) === JSON.stringify(challenge.actions);
  const validated = challenge.mode === 'ready' && calibrated === true;
  if (similarity != null && (!complete || !Number.isFinite(similarity) || Math.abs(similarity) > 1)) return unavailable();
  if (similarity != null && !validated &&
      (challenge.mode !== 'research' || calibrated !== false || reason_code !== 'PROVISIONAL_SCORE' ||
       comparison !== 'INCONCLUSIVE' || liveness !== 'INCONCLUSIVE')) return unavailable();

  // Enforce configured liveness strictness policy on validated sessions
  if (validated && strictness && liveness === 'LIVE') {
    if (blurred_frames / Math.max(1, sampled_face_frames) > strictness.maxBlurRatio) {
      liveness = 'INCONCLUSIVE';
      comparison = 'INCONCLUSIVE';
      outcome = 'MANUAL_REVIEW_REQUIRED';
      reason_code = 'LIVENESS_STRICTNESS_NOT_MET';
      reason = `Blurred frame ratio exceeded ${strictness.level} liveness policy.`;
    } else if (spoof_score > strictness.maxSpoofScore) {
      liveness = 'SPOOF_DETECTED';
      passive = 'ATTACK_SIGNAL';
      comparison = 'NOT_RUN';
      similarity = null;
      outcome = 'SUSPECTED_SPOOF';
      reason_code = 'PAD_STRICTNESS_EXCEEDED';
      reason = `Anti-spoofing score (${spoof_score.toFixed(3)}) exceeded ${strictness.level} policy limit (${strictness.maxSpoofScore}).`;
    }
  }

  // Enforce configured face match threshold policy on validated sessions
  if (validated && liveness === 'LIVE' && similarity != null && Number.isFinite(Number(policyOverrides?.faceThreshold))) {
    const policyThreshold = Number(policyOverrides.faceThreshold);
    threshold = policyThreshold;
    const mismatchFloor = Number.isFinite(mismatch_threshold) ? Math.min(mismatch_threshold, policyThreshold) : 0.28;
    mismatch_threshold = mismatchFloor;
    if (similarity >= policyThreshold) {
      comparison = 'MATCH';
      outcome = 'VERIFIED';
      reason_code = 'VERIFIED';
      reason = 'Liveness and portrait comparison passed.';
    } else if (similarity <= mismatchFloor) {
      comparison = 'NO_MATCH';
      outcome = 'FACE_MISMATCH';
      reason_code = 'FACE_MISMATCH';
      reason = `Similarity ${similarity.toFixed(4)} is below mismatch threshold (${mismatchFloor.toFixed(4)}).`;
    } else {
      comparison = 'INCONCLUSIVE';
      outcome = 'MANUAL_REVIEW_REQUIRED';
      reason_code = 'POLICY_THRESHOLD_NOT_MET';
      reason = `Similarity ${similarity.toFixed(4)} is below configured face match policy threshold (${policyThreshold.toFixed(4)}).`;
    }
  }

  if (outcome === 'VERIFIED' || outcome === 'FACE_MISMATCH') {
    if (!validated || liveness !== 'LIVE' || similarity == null ||
        !(Number.isFinite(threshold) && Number.isFinite(mismatch_threshold) &&
          0 < mismatch_threshold && mismatch_threshold < threshold && threshold < 1)) return unavailable();
    if (outcome === 'VERIFIED' ? comparison !== 'MATCH' || similarity < threshold
      : comparison !== 'NO_MATCH' || similarity > mismatch_threshold) return unavailable();
  } else if (outcome === 'SUSPECTED_SPOOF') {
    if (!validated || liveness !== 'SPOOF_DETECTED' || passive !== 'ATTACK_SIGNAL' || similarity != null) return unavailable();
  } else if (outcome === 'VERIFICATION_UNAVAILABLE') return unavailable();
  else if (outcome !== 'MANUAL_REVIEW_REQUIRED' || !['NOT_RUN','INCONCLUSIVE'].includes(comparison) ||
      (liveness === 'LIVE' && (!validated || !complete))) return unavailable();
  const metrics = q => q && Object.fromEntries(['count','ok','brightness','sharpness','face_width','face_height','reason']
    .filter(key => q[key] !== undefined).map(key => [key, q[key]]));
  return { engine, calibrated, calibration_version, face_model, active, passive, continuity, inference_ms, sampled_face_frames, blurred_frames,
    aggregate_frames, spoof_score, comparison, liveness, outcome, reason_code, reason, similarity,
    threshold, mismatch_threshold, doc_quality: metrics(doc_quality), live_quality: metrics(live_quality) };
}

// Keep only the decision and audit context when detailed measurements are disabled.
export function retainedReport(report, storeDetails = process.env.BIOMETRIC_STORE_DETAILS !== 'false') {
  if (storeDetails) return report;
  const {similarity, spoof_score, doc_quality, live_quality, ...summary} = report;
  return {...summary, similarity: null, details_retained: false};
}

function presentation(record) {
  const report = record.metadata?.biometric;
  if (!report) return {...record, similarity: record.metadata?.similarity ?? null, match: record.status === 'MATCH'};
  return {...record, similarity_score: report.similarity ?? null, similarity: report.similarity ?? null,
    confidence: null, match_threshold: report.threshold ?? null, match: report.outcome === 'VERIFIED'};
}

export class FaceVerificationService {
  processing = new Set();

  async current(documentId, organizationId) {
    const doc = await documentRepository.findById(documentId, organizationId);
    if (!doc) throw AppError.notFound('Document not found in organization', 'DOCUMENT_NOT_FOUND');
    const version = await documentVersionRepository.findByVersionNumber(documentId, doc.current_version);
    if (!version) throw AppError.notFound('Document version not found', 'VERSION_NOT_FOUND');
    return version;
  }

  async createLivenessChallenge(documentId, organizationId, userId) {
    const version = await this.current(documentId, organizationId);
    const health = await aiClient.biometricHealth();
    if (health.mode === 'unavailable') return { readiness: 'unavailable', reason: health.reason };
    let document;
    try {
      document = await aiClient.faceQuality(await storageService.getDecryptedBuffer(version), true);
    } catch {
      return { readiness: 'unavailable', reason: 'Unable to read the document portrait or reach the face model.' };
    }
    if (!document?.ok || document.count !== 1) {
      return { readiness: 'document_quality', reason: document?.reason || 'A single clear portrait is required.', document };
    }
    if (this.processing.has(version.id)) throw AppError.conflict('A verification is in progress.');
    return { readiness: health.mode, document, versionId: version.id,
      ...challenges.issue({ documentId, organizationId, userId, versionId: version.id, mode: health.mode }) };
  }

  async sample(documentId, organizationId, userId, input, bytes) {
    const version = await this.current(documentId, organizationId);
    const context = { ...input, documentId, organizationId, userId, versionId: version.id };
    const checked = challenges.inspect(context);
    if (!checked.ok) throw AppError.conflict('Session no longer active.', checked.reasonCode);
    const { entry } = checked;
    if (entry.busy || entry.terminal || input.sequence !== entry.sequence) {
      throw AppError.conflict('Stale or repeated frame. Restart the check.');
    }
    entry.busy = true;
    entry.sequence++;
    try {
      const result = await aiClient.guided('sample', entry, bytes);
      if (!challenges.inspect(context).ok) throw AppError.conflict('Challenge expired.', 'CHALLENGE_EXPIRED');
      const { correct, hint, completed, terminal, frames, digest } = result;
      if (!Number.isInteger(completed) || completed < 0 || completed > 4 ||
          typeof terminal !== 'boolean' || terminal !== (completed === 4) || typeof correct !== 'boolean') {
        throw AppError.badGateway('Invalid camera measurements.');
      }
      if (terminal && (!/^[a-f0-9]{64}$/.test(digest) || !challenges.claimVideoSequence(digest))) {
        challenges.close(input.challengeId);
        throw AppError.conflict('Repeated sequence. Retry with a fresh challenge.');
      }
      entry.terminal = terminal;
      entry.best = Math.max(entry.best, completed);
      return { correct, hint, completed, terminal, frames };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw AppError.badGateway('Live analysis unavailable. Retry or request manual review.');
    } finally {
      entry.busy = false;
    }
  }

  async verifyFace(documentId, organizationId, options = {}, reqMeta = {}) {
    const version = await this.current(documentId, organizationId);
    if (this.processing.has(version.id)) throw AppError.conflict('Verification already in progress.');
    if (options.versionNumber && Number(version.version_number) !== Number(options.versionNumber)) {
      throw AppError.conflict('The document changed. Restart verification.');
    }
    this.processing.add(version.id);
    try {
      const start = Date.now();
      const context = { documentId, organizationId, userId: reqMeta.userId, versionId: version.id };
      let report;
      if (options.manualReview) {
        challenges.invalidate(documentId, organizationId, reqMeta.userId);
        report = review('MANUAL_REVIEW_REQUESTED', 'Manual review requested. No automated comparison was made.');
      } else if (options.livenessChallengeId && options.livenessNonce) {
        const proof = { ...context, challengeId: options.livenessChallengeId, nonce: options.livenessNonce };
        const checked = challenges.inspect(proof, true);
        if (!checked.ok) throw AppError.conflict('Session expired, replaced or already submitted.', checked.reasonCode);
        const {entry} = checked;
        if (!entry.terminal && !checked.expired) throw AppError.conflict('Complete the camera instructions first.');
        challenges.consume(proof, true);
        if (!entry.terminal) {
          report = {...review('LIVENESS_TIMEOUT', 'Liveness is not verified: time limit exceeded (2 minutes 30 seconds). Retry with your face in the guide.'),
            active: 'INCOMPLETE', passive: 'NOT_RUN', similarity: null};
          void aiClient.guided('cancel', entry).catch(() => {});
        } else {
          try {
            const [document, policies] = await Promise.all([
              storageService.getDecryptedBuffer(version),
              policyService.getEffectivePolicies(),
            ]);
            report = decision(await aiClient.guided('finish', entry, document), entry, {
              faceThreshold: options.threshold ?? policies.face_match_threshold.value,
              strictnessConfig: policies.livenessConfig,
            });
          } catch {
            report = unavailable();
            void aiClient.guided('cancel', entry).catch(() => {});
          }
        }
        report.completed_tasks = entry.best;
        report.task_score = entry.best * 25;
        report.elapsed_ms = Date.now() - entry.startedAt;
      } else {
        report = review(options.livenessResult ? 'CLIENT_ASSERTION_IGNORED' : 'CHALLENGE_NOT_PERFORMED',
          'A server challenge and live camera samples are required.');
      }
      if ((await this.current(documentId, organizationId)).id !== version.id) {
        throw AppError.conflict('Document version changed during verification. Start again.');
      }
      report = retainedReport(report);
      const status = ({ VERIFIED: 'MATCH', FACE_MISMATCH: 'NO_MATCH', SUSPECTED_SPOOF: 'LIVENESS_FAILED' })[report.outcome]
        || (report.liveness === 'LIVE' ? 'INCONCLUSIVE' : 'LIVENESS_INCONCLUSIVE');
      const processingTimeMs = Date.now() - start;
      const legacy = report.liveness === 'LIVE' ? 'PASS' : status;
      const metadata = {
        biometric: report, match: status === 'MATCH', similarity: report.similarity ?? null,
        client_reference_ignored: Boolean(options.referenceFaceBuffer || options.referenceFaceBase64),
        rejectionReason: status === 'MATCH' ? null : report.reason,
        face_count: { doc: report.doc_quality?.count ?? 0, live: report.live_quality?.count ?? 0 },
        doc_quality: report.doc_quality, live_quality: report.live_quality,
        liveness: { status: legacy, calibrated: report.calibrated === true, reason: report.reason,
          reason_code: report.reason_code, sampled_face_frames: report.sampled_face_frames },
      };
      const record = await faceVerificationRepository.create({
        ...context, id: crypto.randomUUID(), status, similarityScore: report.similarity ?? 0,
        confidence: 0, matchThreshold: report.threshold ?? 0, modelName: report.engine || 'not-run',
        faceDetectedInDoc: report.doc_quality?.count === 1, referenceFaceProvided: report.similarity != null,
        processingTimeMs, metadata,
      });
      await auditService.log({ organizationId, actorUserId: reqMeta.userId, action: AUDIT_ACTIONS.FACE_VERIFICATION_COMPLETED,
        resourceType: 'face_verification', resourceId: record.id, description: 'Biometric attempt: ' + report.outcome,
        metadata: { documentId, versionId: version.id, status, outcome: report.outcome, reasonCode: report.reason_code,
          durationMs: processingTimeMs, engine: report.engine }, ipAddress: reqMeta.ipAddress, userAgent: reqMeta.userAgent });
      return presentation(record);
    } finally {
      this.processing.delete(version.id);
    }
  }

  async getLatestVerification(documentId, organizationId, versionId = null) {
    const current = await this.current(documentId, organizationId);
    const record = await faceVerificationRepository.findLatestByDocument(documentId, organizationId, versionId || current.id);
    if (!record) return null;
    return presentation(record);
  }
}

export const faceVerificationService = new FaceVerificationService();
