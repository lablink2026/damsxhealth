-- Phase 7: LabLink AI Foundation & Operations Copilot Traceability Governance
-- Purely additive on ai_interactions and backwards-compatible with Phases 1-6.

ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS actor_role VARCHAR(50);
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS intent VARCHAR(100);
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS provider VARCHAR(50) DEFAULT 'mock';
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS sources_used JSONB DEFAULT '[]'::jsonb;
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS recommendations JSONB DEFAULT '[]'::jsonb;
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS governance_disclaimer TEXT;
ALTER TABLE ai_interactions ADD COLUMN IF NOT EXISTS user_feedback VARCHAR(30) CHECK (
    user_feedback IN ('helpful', 'flagged_inaccurate')
);

CREATE INDEX IF NOT EXISTS idx_ai_interactions_lab_created ON ai_interactions (lab_id, created_at DESC);
