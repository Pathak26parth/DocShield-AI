const OUTCOMES = new Set(['GENUINE', 'SUSPICIOUS', 'TAMPERED', 'INCONCLUSIVE']);

function metadataOf(tampering) {
  return tampering?.analysis_metadata || tampering?.analysisMetadata || {};
}

/** Normalize explicit AI outcomes and safely downgrade uncalibrated legacy risk. */
export function resolveTamperingOutcome(tampering) {
  if (!tampering) {
    return { outcome: 'INCONCLUSIVE', source: 'tampering_analysis_unavailable' };
  }

  const metadata = metadataOf(tampering);
  const semanticSignals = tampering.semantic_tamper_signals
    || tampering.semanticTamperSignals
    || metadata.semanticTamperSignals
    || [];
  if (Array.isArray(semanticSignals) && semanticSignals.some((signal) => signal?.confirmed === true)) {
    return { outcome: 'TAMPERED', source: 'confirmed_semantic_evidence' };
  }
  const explicit = String(
    tampering.outcome
      || tampering.tampering_outcome
      || metadata.tamperingOutcome
      || metadata.outcome
      || '',
  ).trim().toUpperCase();
  if (OUTCOMES.has(explicit)) {
    if (explicit === 'GENUINE' && Array.isArray(semanticSignals) && semanticSignals.length > 0) {
      return { outcome: 'SUSPICIOUS', source: 'semantic_evidence_fallback' };
    }
    return {
      outcome: explicit,
      source: tampering.outcome_source || metadata.outcomeSource || 'forensic_pipeline',
    };
  }

  const forensicStatus = String(metadata.forensicStatus || metadata.forensic_status || '').toUpperCase();
  if (tampering.status === 'FAILED' || forensicStatus === 'UNRELIABLE') {
    return { outcome: 'INCONCLUSIVE', source: 'legacy_forensic_reliability' };
  }

  if (Array.isArray(semanticSignals) && semanticSignals.length > 0) {
    return { outcome: 'SUSPICIOUS', source: 'semantic_evidence_fallback' };
  }

  const riskLevel = String(
    tampering.risk_level
      || tampering.riskLevel
      || metadata.riskLevel
      || metadata.risk_level
      || '',
  ).toUpperCase();
  const hasEvidence = Boolean(
    tampering.has_tampering_detected
      || tampering.hasTamperingDetected
      || (Array.isArray(tampering.indicators) && tampering.indicators.length),
  );

  // Legacy high risk is not calibrated enough to reject; it remains reviewable.
  if (hasEvidence || ['MEDIUM', 'HIGH', 'CRITICAL'].includes(riskLevel)) {
    return { outcome: 'SUSPICIOUS', source: 'legacy_fusion_mapping' };
  }
  if (riskLevel === 'LOW' && tampering.status === 'COMPLETED') {
    return { outcome: 'GENUINE', source: 'legacy_fusion_mapping' };
  }
  return { outcome: 'INCONCLUSIVE', source: 'legacy_outcome_unavailable' };
}

export function classifyScreeningVerdict({
  tamperingOutcome,
  nonTamperingRiskScore = 0,
  hasWatchlistHit = false,
  hasDocTypeMismatch = false,
  hasCriticalValidationFailure = false,
  requiresManualReview = false,
  faceStatus = null,
  riskScore = 0,
}) {
  if (
    tamperingOutcome === 'TAMPERED'
      || Number(nonTamperingRiskScore) >= 50
      || hasWatchlistHit
      || hasDocTypeMismatch
      || hasCriticalValidationFailure
  ) {
    return 'REJECTED';
  }

  if (
    tamperingOutcome === 'SUSPICIOUS'
      || tamperingOutcome === 'INCONCLUSIVE'
      || requiresManualReview
      || Number(riskScore) >= 25
      || ['NO_MATCH', 'NO_FACE_DETECTED', 'SKIPPED', 'INCONCLUSIVE', 'LIVENESS_FAILED', 'LIVENESS_INCONCLUSIVE'].includes(faceStatus)
  ) {
    return 'REVIEW_REQUIRED';
  }

  return 'PASSED';
}
