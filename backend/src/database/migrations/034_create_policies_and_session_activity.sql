-- Migration: 034_create_policies_and_session_activity.sql
-- Persisted security & biometric policies and user session inactivity timestamp

CREATE TABLE IF NOT EXISTS policies (
  policy_key VARCHAR(100) PRIMARY KEY,
  policy_value VARCHAR(255) NOT NULL,
  updated_by VARCHAR(36) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_policies_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE users
  ADD COLUMN last_active_at DATETIME NULL AFTER last_login_at;
