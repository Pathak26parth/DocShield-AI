-- Persist server-authoritative liveness failure and inconclusive outcomes.
ALTER TABLE face_verifications
  MODIFY COLUMN status ENUM(
    'MATCH',
    'NO_MATCH',
    'INCONCLUSIVE',
    'NO_FACE_DETECTED',
    'SKIPPED',
    'LIVENESS_FAILED',
    'LIVENESS_INCONCLUSIVE'
  ) NOT NULL DEFAULT 'INCONCLUSIVE';
