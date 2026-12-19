-- Migration: 033_update_watchlists_dob_expiry.sql
-- Adds date_of_birth, expires_at, and explicit local source label to watchlists

ALTER TABLE watchlists
  ADD COLUMN date_of_birth DATE NULL AFTER full_name,
  ADD COLUMN expires_at DATETIME NULL AFTER is_active,
  ADD COLUMN source VARCHAR(100) NOT NULL DEFAULT 'local watchlist' AFTER listed_by,
  ADD INDEX idx_watchlists_dob (date_of_birth),
  ADD INDEX idx_watchlists_expires (expires_at);

UPDATE watchlists SET source = 'local watchlist';
