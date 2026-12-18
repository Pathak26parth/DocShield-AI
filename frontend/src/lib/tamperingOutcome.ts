export type TamperingOutcome = 'GENUINE' | 'SUSPICIOUS' | 'TAMPERED' | 'INCONCLUSIVE';

const VALID_OUTCOMES = new Set<TamperingOutcome>(['GENUINE', 'SUSPICIOUS', 'TAMPERED', 'INCONCLUSIVE']);

/** Resolve the explicit four-state result before falling back to legacy fields. */
export function getTamperingOutcome(analysis: any): TamperingOutcome {
  const explicit = String(
    analysis?.outcome
      || analysis?.tampering_outcome
      || analysis?.analysis_metadata?.tamperingOutcome
      || analysis?.analysis_metadata?.outcome
      || '',
  ).trim().toUpperCase() as TamperingOutcome;
  if (VALID_OUTCOMES.has(explicit)) return explicit;

  if (analysis?.status === 'FAILED' || analysis?.analysis_metadata?.forensicStatus === 'UNRELIABLE') {
    return 'INCONCLUSIVE';
  }
  if (analysis?.has_tampering_detected || analysis?.hasTamperingDetected
    || ['HIGH', 'CRITICAL'].includes(String(analysis?.analysis_metadata?.riskLevel || '').toUpperCase())) {
    // Old analyses do not carry calibrated outcomes. Keep them reviewable,
    // rather than presenting their boolean/risk flag as confirmed tampering.
    return 'SUSPICIOUS';
  }
  return analysis?.status === 'COMPLETED' ? 'GENUINE' : 'INCONCLUSIVE';
}

export function tamperingOutcomeVariant(outcome: TamperingOutcome): 'safe' | 'warning' | 'threat' {
  if (outcome === 'TAMPERED') return 'threat';
  if (outcome === 'SUSPICIOUS' || outcome === 'INCONCLUSIVE') return 'warning';
  return 'safe';
}

export function tamperingOutcomeLabel(outcome: TamperingOutcome): string {
  if (outcome === 'TAMPERED') return 'TAMPERED';
  if (outcome === 'SUSPICIOUS') return 'SUSPICIOUS · REVIEW';
  if (outcome === 'INCONCLUSIVE') return 'INCONCLUSIVE · REVIEW';
  return 'GENUINE';
}
