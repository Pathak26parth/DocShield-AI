// src/services/risk/riskScore.service.js
import { riskScoreRepository } from '../../repositories/riskScore.repository.js';
import { tamperingRepository } from '../../repositories/tampering.repository.js';
import { faceVerificationRepository } from '../../repositories/faceVerification.repository.js';
import { analysisRepository } from '../../repositories/analysis.repository.js';
import { extractionRepository } from '../../repositories/extraction.repository.js';
import { documentVersionRepository } from '../../repositories/documentVersion.repository.js';
import { documentRepository } from '../../repositories/document.repository.js';
import { documentValidationService } from '../validation/documentValidation.service.js';
import { resolveTamperingOutcome } from '../tampering/tamperingOutcome.js';
import { policyService } from '../policy.service.js';
import { auditService } from '../audit.service.js';
import { AUDIT_ACTIONS, RISK_LEVELS } from '../../config/constants.js';
import { AppError } from '../../errors/AppError.js';
import crypto from 'crypto';
import { readFileSync } from 'fs';

const RISK_CALIBRATION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../../../../AI/image_tampering/calibration/risk_v1.json', import.meta.url), 'utf8'));
  } catch {
    return {
      version: 'risk_v1',
      calibration_status: 'uncalibrated_fallback',
      aggregation: 'corroborated_independent_block_score',
      score_semantics: 'uncalibrated_ordinal_index',
      fallback: {
        component_caps: { tampering: 100, validation: 45, biometric: 20, ocr_quality: 10 },
        risk_level_boundaries: { medium: 25, high: 50, critical: 75 },
        terminal_outcome_scores: { TAMPERED: 100, CONFIRMED_SEMANTIC: 100 },
        validation_points: {
          analysis: { CRITICAL: 25, HIGH: 15, MEDIUM: 8, LOW: 2 },
          standards: { CRITICAL: 35, HIGH: 20, MEDIUM: 10, LOW: 0 },
        },
        biometric_points: { NO_MATCH: 20, NO_FACE_DETECTED: 12 },
        ocr_quality: {
          low_confidence_boundary: 0.70,
          medium_confidence_boundary: 0.85,
          low_points: 10,
          medium_points: 5,
          missing_extraction_points: 5,
        },
      },
    };
  }
})();

export class RiskScoreService {
  /**
   * Calculate deterministic multi-factor risk score for document version
   */
  async calculateRiskScore(documentId, organizationId, options = {}, reqMeta = {}) {
    const doc = await documentRepository.findById(documentId, organizationId);
    if (!doc) {
      throw AppError.notFound('Document not found in organization', 'DOCUMENT_NOT_FOUND');
    }

    const targetVersionNumber = options.versionNumber || doc.current_version;
    const version = await documentVersionRepository.findByVersionNumber(documentId, targetVersionNumber);
    if (!version) {
      throw AppError.notFound(`Version ${targetVersionNumber} not found`, 'VERSION_NOT_FOUND');
    }

    // 1. Fetch signal sources
    const [extraction, analysis, tampering, faceVerification] = await Promise.all([
      extractionRepository.findByDocument(documentId, organizationId, version.id),
      analysisRepository.findLatestByDocument(documentId, organizationId, version.id),
      tamperingRepository.findLatestByDocument(documentId, organizationId, version.id),
      faceVerificationRepository.findLatestByDocument(documentId, organizationId, version.id),
    ]);
    const semanticSignals = tampering?.analysis_metadata?.semanticTamperSignals || [];
    const confirmedSemanticSignals = semanticSignals.filter((signal) => signal?.confirmed === true);
    const semanticRules = new Set(semanticSignals.map((signal) => signal.code).filter(Boolean));
    const isAlreadySemantic = (finding) => semanticRules.has(finding?.rule);
    let tamperingOutcome = resolveTamperingOutcome(tampering).outcome;
    const policies = await policyService.getEffectivePolicies();
    const tamperingSensitivity = Number(policies.tampering_sensitivity?.value ?? 40);
    const rawTamperingPoints = Math.round(parseFloat(tampering?.overall_tampering_score || 0) * 100);
    if (tamperingOutcome === 'GENUINE' && tampering && rawTamperingPoints >= tamperingSensitivity) {
      tamperingOutcome = 'SUSPICIOUS';
    }

    // 2. Run official standards & watchlist validation
    let validationResult = null;
    if (extraction && extraction.extracted_fields) {
      try {
        validationResult = await documentValidationService.validateDocument(
          extraction.extracted_fields,
          doc.document_type,
          organizationId,
          reqMeta
        );
      } catch (err) {
        // Fallback gracefully
      }
    }

    // 3. Compute component scores (max 100 points total across all 4 modules)
    const caps = RISK_CALIBRATION.fallback.component_caps;
    const validationPoints = RISK_CALIBRATION.fallback.validation_points;
    const biometricPoints = RISK_CALIBRATION.fallback.biometric_points;
    const ocrQuality = RISK_CALIBRATION.fallback.ocr_quality;
    const breakdown = {
      tamperingScore: 0,
      validationScore: 0,
      biometricScore: 0,
      ocrQualityScore: 0,
      calibrationStatus: RISK_CALIBRATION.calibration_status,
      calibrationVersion: RISK_CALIBRATION.version,
      scoreSemantics: RISK_CALIBRATION.score_semantics || 'uncalibrated_ordinal_index',
      aggregation: RISK_CALIBRATION.aggregation || 'maximum_independent_block_score',
      modelProbability: tampering?.analysis_metadata?.modelProbability ?? null,
      tamperingOutcome,
      confirmedSemanticSignals,
    };

    const explanationItems = [];

    // --- A. Tampering Signals (Module 3: 0 to 40 points) ---
    if (tampering) {
      if (tamperingOutcome === 'INCONCLUSIVE' || tamperingOutcome === 'GENUINE') {
        breakdown.tamperingScore = 0;
      } else if (tamperingOutcome === 'TAMPERED') {
        breakdown.tamperingScore = Number(RISK_CALIBRATION.fallback.terminal_outcome_scores.TAMPERED);
      } else {
        const tampScore = parseFloat(tampering.overall_tampering_score || 0);
        breakdown.tamperingScore = Math.min(95, Math.round(tampScore * Number(caps.tampering)));
      }

      if (tamperingOutcome === 'INCONCLUSIVE') {
        explanationItems.push('Tampering forensics are inconclusive because image quality is insufficient; retake or manual review is required.');
      } else if (tamperingOutcome === 'SUSPICIOUS' || tamperingOutcome === 'TAMPERED') {
        explanationItems.push(`Tampering forensics detected anomalies (score: ${tampering.overall_tampering_score}).`);
      }
    }

    // --- B. Official Validation, Format Standards & Watchlist (Module 2: 0 to 45 points) ---
    let findingPoints = 0;
    if (analysis && analysis.findings) {
      for (const f of analysis.findings) {
        if (isAlreadySemantic(f)) continue;
        findingPoints = Math.max(findingPoints, Number(validationPoints.analysis[f.severity] || 0));
      }
    }

    if (validationResult && validationResult.findings) {
      for (const f of validationResult.findings) {
        if (isAlreadySemantic(f)) continue;
        if (f.severity === 'CRITICAL') {
          findingPoints = Math.max(findingPoints, Number(validationPoints.standards[f.severity] || 0));
        } else if (f.severity === 'HIGH') {
          findingPoints = Math.max(findingPoints, Number(validationPoints.standards[f.severity] || 0));
        } else if (f.severity === 'MEDIUM') {
          findingPoints = Math.max(findingPoints, Number(validationPoints.standards[f.severity] || 0));
        }
        explanationItems.push(f.description);
      }
    }

    breakdown.validationScore = Math.min(Number(caps.validation), findingPoints);

    if (analysis && analysis.findings) {
      const criticalFindings = analysis.findings.filter((f) => !isAlreadySemantic(f) && (f.severity === 'CRITICAL' || f.severity === 'HIGH'));
      if (criticalFindings.length > 0) {
        explanationItems.push(`${criticalFindings.length} high/critical validation anomalies found (e.g. ${criticalFindings[0].title}).`);
      }
    }

    // --- C. Biometric Face Verification (Module 4: 0 to 20 points) ---
    if (faceVerification) {
      const meta = faceVerification.metadata || {};
      const isLivenessFailed = meta.liveness && meta.liveness.status === 'FAIL';
      const biometricReport = meta.biometric || {};

      if (biometricReport.reason_code === 'LIVENESS_TIMEOUT') {
        const taskScore = Number.isFinite(Number(biometricReport.task_score))
          ? Math.max(0, Math.min(100, Number(biometricReport.task_score)))
          : 0;
        const maxBiometricCap = Number(caps.biometric || 20);
        breakdown.biometricScore = Math.min(
          maxBiometricCap,
          Math.max(5, Math.round(((100 - taskScore) / 100) * maxBiometricCap)),
        );
        breakdown.biometricTaskScore = taskScore;
        explanationItems.push(
          biometricReport.reason
          || `Liveness is not verified: time limit exceeded (task score ${taskScore}/100).`,
        );
      } else if (['LIVENESS_FAILED', 'LIVENESS_INCONCLUSIVE', 'INCONCLUSIVE'].includes(faceVerification.status)) {
        breakdown.biometricScore = 0;
        explanationItems.push(meta.liveness?.reason || 'Biometric evidence is inconclusive and was not counted as fraud risk.');
      } else if (isLivenessFailed) {
        breakdown.biometricScore = 0;
        explanationItems.push(`Liveness failed (${meta.liveness.reason || 'manual review required'}); this is not a confirmed identity mismatch.`);
      } else if (faceVerification.status === 'NO_MATCH') {
        breakdown.biometricScore = Number(biometricPoints.NO_MATCH);
        explanationItems.push('Biometric portrait mismatch against presented reference subject.');
      } else if (faceVerification.status === 'NO_FACE_DETECTED' && ['PASSPORT', 'NATIONAL_ID'].includes(doc.document_type)) {
        breakdown.biometricScore = Number(biometricPoints.NO_FACE_DETECTED);
        explanationItems.push('Mandatory photo portrait absent from primary identity document.');
      }
    }

    // --- D. OCR & Extraction Quality (Module 1: 0 to 10 points) ---
    const rawConfidence = Number(extraction?.confidence_score);
    const hasOcrConfidence = Number.isFinite(rawConfidence);
    const ocrConfidence = hasOcrConfidence ? rawConfidence : null;
    const ocrNeedsReview = !hasOcrConfidence || ocrConfidence < Number(ocrQuality.medium_confidence_boundary);
    breakdown.ocrQualityScore = 0;
    breakdown.qualityReview = {
      required: ocrNeedsReview,
      reason: !hasOcrConfidence
        ? 'OCR confidence is unavailable.'
        : ocrNeedsReview
          ? 'OCR confidence is below the configured review boundary.'
          : null,
      confidence: ocrConfidence,
      counted_as_fraud_risk: false,
    };
    if (ocrNeedsReview) explanationItems.push(breakdown.qualityReview.reason);

    // Fallback risk is an ordinal index, not a calibrated probability. Taking
    // the strongest independent block plus half of corroborating secondary
    // blocks avoids summing duplicates within a module while letting multi-
    // module failures raise overall risk.
    const blockScores = [
      breakdown.tamperingScore,
      breakdown.validationScore,
      breakdown.biometricScore,
    ].sort((a, b) => b - a);
    let finalScore = Math.min(
      100,
      blockScores[0] + Math.round(0.5 * (blockScores[1] + blockScores[2])),
    );

    const hasConfirmedSemanticTampering = confirmedSemanticSignals.length > 0;
    if (hasConfirmedSemanticTampering) {
      finalScore = Number(RISK_CALIBRATION.fallback.terminal_outcome_scores.CONFIRMED_SEMANTIC);
      breakdown.semanticOverride = {
        applied: true,
        signalCodes: confirmedSemanticSignals.map((signal) => signal.code).filter(Boolean),
        score: finalScore,
      };
      explanationItems.push('Confirmed high-confidence semantic tampering evidence determined the risk outcome.');
    }
    if (tamperingOutcome === 'TAMPERED') finalScore = Math.max(finalScore, Number(RISK_CALIBRATION.fallback.terminal_outcome_scores.TAMPERED));

    const evidenceBlocks = [
      {
        name: 'tampering',
        score: breakdown.tamperingScore,
        reason: tamperingOutcome === 'TAMPERED'
          ? 'Forensic outcome is TAMPERED.'
          : tamperingOutcome === 'SUSPICIOUS'
            ? 'Forensic evidence requires review; it is not a confirmed tamper verdict.'
            : tamperingOutcome === 'INCONCLUSIVE'
              ? 'Forensics are inconclusive and contribute no fraud points.'
              : 'Forensics reported no tampering evidence.',
        outcome: tamperingOutcome,
      },
      {
        name: 'semantic',
        score: hasConfirmedSemanticTampering
          ? Number(RISK_CALIBRATION.fallback.terminal_outcome_scores.CONFIRMED_SEMANTIC)
          : 0,
        reason: hasConfirmedSemanticTampering
          ? `Confirmed high-confidence semantic evidence: ${confirmedSemanticSignals.map((signal) => signal.field || signal.code).filter(Boolean).join(', ')}.`
          : semanticSignals.length
            ? 'Semantic differences are present but are not confirmed; they do not trigger the terminal score.'
            : 'No semantic tamper signals were returned.',
      },
      {
        name: 'validation',
        score: breakdown.validationScore,
        reason: findingPoints > 0 ? 'Strongest non-semantic validation finding; duplicate findings are not summed.' : 'No scored non-semantic validation finding.',
      },
      {
        name: 'biometric',
        score: breakdown.biometricScore,
        reason: faceVerification?.status === 'NO_MATCH'
          ? 'A live face mismatch was returned after liveness.'
          : faceVerification?.status === 'NO_FACE_DETECTED'
            ? 'No document portrait was detected.'
            : faceVerification?.metadata?.biometric?.reason_code === 'LIVENESS_TIMEOUT'
              ? `Liveness is not verified within the time limit (task score ${faceVerification.metadata.biometric.task_score ?? 0}/100).`
              : 'Inconclusive or absent biometric evidence contributes no fraud points.',
      },
      {
        name: 'ocr_quality',
        score: 0,
        reason: breakdown.qualityReview.reason || 'OCR quality did not require a manual review flag.',
        counted_as_fraud_risk: false,
      },
    ];
    breakdown.evidenceBlocks = evidenceBlocks;
    breakdown.aggregation = RISK_CALIBRATION.aggregation || 'corroborated_independent_block_score';
    breakdown.scoreSemantics = 'uncalibrated_ordinal_index';

    // 5. Map to Risk Level
    let riskLevel = RISK_LEVELS.LOW;
    const boundaries = RISK_CALIBRATION.fallback.risk_level_boundaries;
    if (finalScore >= Number(boundaries.critical)) {
      riskLevel = RISK_LEVELS.CRITICAL;
    } else if (finalScore >= Number(boundaries.high)) {
      riskLevel = RISK_LEVELS.HIGH;
    } else if (finalScore >= Number(boundaries.medium)) {
      riskLevel = RISK_LEVELS.MEDIUM;
    } else {
      riskLevel = RISK_LEVELS.LOW;
    }

    const explanation = explanationItems.length > 0
      ? explanationItems.join(' ')
      : 'Document passed all standard identity, forensic integrity, and validation checks with no anomalies detected.';

    // 6. Persist Risk Score
    const riskRecord = await riskScoreRepository.create({
      id: crypto.randomUUID(),
      documentId: doc.id,
      versionId: version.id,
      organizationId,
      riskScore: finalScore,
      riskLevel,
      confidence: 0,
      scoringModelVersion: `risk-${RISK_CALIBRATION.version}-${RISK_CALIBRATION.calibration_status}`,
      scoreBreakdown: breakdown,
      explanation,
    });

    // 7. Audit log
    await auditService.log({
      organizationId,
      userId: reqMeta.userId || null,
      action: AUDIT_ACTIONS.RISK_ASSESSMENT_COMPLETED,
      resourceType: 'risk_score',
      resourceId: riskRecord.id,
      description: `Risk score evaluated for "${doc.name}" v${version.version_number}: ${finalScore}/100 (${riskLevel})`,
      metadata: {
        documentId: doc.id,
        versionId: version.id,
        riskScore: finalScore,
        riskLevel,
        scoreBreakdown: breakdown,
      },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return riskRecord;
  }

  /**
   * Get latest risk score for a document
   */
  async getLatestRiskScore(documentId, organizationId, versionId = null) {
    const doc = await documentRepository.findById(documentId, organizationId);
    if (!doc) {
      throw AppError.notFound('Document not found in organization', 'DOCUMENT_NOT_FOUND');
    }

    return riskScoreRepository.findLatestByDocument(documentId, organizationId, versionId);
  }
}

export const riskScoreService = new RiskScoreService();
