-- Support organization-scoped document pages without sorting the full
-- document table for every upload, scan, or vault refresh.
ALTER TABLE documents
  ADD INDEX idx_doc_org_created_id (organization_id, created_at, id);
