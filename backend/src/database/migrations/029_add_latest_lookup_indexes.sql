-- Keep latest-by-document lookups on a covering narrow index instead of filesorting
-- records that contain large JSON, LONGTEXT, or heatmap payloads.
ALTER TABLE document_analyses
  ADD INDEX idx_da_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE document_extractions
  ADD INDEX idx_dext_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE document_processing_jobs
  ADD INDEX idx_dpj_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE document_risk_scores
  ADD INDEX idx_risk_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE face_verifications
  ADD INDEX idx_face_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE tampering_analyses
  ADD INDEX idx_tampering_doc_org_created (document_id, organization_id, created_at);

ALTER TABLE document_screenings
  ADD INDEX idx_screening_doc_org_created (document_id, organization_id, created_at);
