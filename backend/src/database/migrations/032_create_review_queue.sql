-- Migration: 032_create_review_queue.sql
-- Manual review queue cases and assignment/resolution event history

CREATE TABLE IF NOT EXISTS review_cases (
  id VARCHAR(36) PRIMARY KEY,
  document_id VARCHAR(36) NOT NULL,
  version_id VARCHAR(36) NOT NULL,
  screening_id VARCHAR(36) NULL,
  organization_id VARCHAR(36) NOT NULL,
  system_verdict VARCHAR(40) NOT NULL,
  queue_status ENUM('OPEN', 'CLAIMED', 'APPROVED', 'REJECTED', 'RETAKE_REQUESTED') NOT NULL DEFAULT 'OPEN',
  officer_decision ENUM('APPROVE', 'REJECT', 'REQUEST_RETAKE') NULL,
  decision_note TEXT NULL,
  assigned_to VARCHAR(36) NULL,
  assigned_by VARCHAR(36) NULL,
  claimed_at DATETIME NULL,
  resolved_by VARCHAR(36) NULL,
  resolved_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_review_doc_ver (document_id, version_id),
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  INDEX idx_review_org_status (organization_id, queue_status),
  INDEX idx_review_assignee (assigned_to),
  INDEX idx_review_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS review_case_events (
  id VARCHAR(36) PRIMARY KEY,
  review_case_id VARCHAR(36) NOT NULL,
  event_type ENUM('CREATED', 'CLAIMED', 'ASSIGNED', 'RESOLVED') NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  assignee_user_id VARCHAR(36) NULL,
  decision VARCHAR(40) NULL,
  note TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (review_case_id) REFERENCES review_cases(id) ON DELETE CASCADE,
  INDEX idx_review_events_case (review_case_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
