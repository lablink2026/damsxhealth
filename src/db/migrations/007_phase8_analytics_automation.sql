-- Phase 8: Operational Analytics, Equipment Maintenance Scheduling & Workflow Automation
-- Purely additive and backwards-compatible with Phases 1-7.

-- 1. Laboratory Equipment & Maintenance Assets (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS equipment_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    name VARCHAR(200) NOT NULL,
    model VARCHAR(150),
    serial_number VARCHAR(120) NOT NULL,
    last_service_date DATE,
    maintenance_interval_days INTEGER NOT NULL DEFAULT 90 CHECK (maintenance_interval_days >= 1),
    next_due_date DATE,
    status VARCHAR(30) NOT NULL DEFAULT 'operational' CHECK (
        status IN ('operational', 'due_soon', 'overdue', 'maintenance')
    ),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, serial_number)
);

-- 2. Configurable Workflow Automation Rules (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS automation_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    rule_type VARCHAR(60) NOT NULL CHECK (
        rule_type IN (
            'booking_notification',
            'sample_status_alert',
            'inventory_low_stock',
            'inventory_expiry_alert',
            'pending_approval_reminder',
            'delayed_sample_alert',
            'daily_operational_summary'
        )
    ),
    name VARCHAR(150) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    channels JSONB NOT NULL DEFAULT '["in_app"]'::jsonb,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_run_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, rule_type)
);

-- 3. Automation Execution Audit History (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS automation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    rule_id UUID REFERENCES automation_rules(id) ON DELETE SET NULL,
    rule_type VARCHAR(60) NOT NULL,
    triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'skipped', 'failed')),
    alerts_dispatched INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_automation_runs_lab ON automation_runs (lab_id, created_at DESC);

-- Enable & force RLS across all Phase 8 tenant tables
DO $$
DECLARE
    tbl text;
    phase8_tables text[] := ARRAY['equipment_assets', 'automation_rules', 'automation_runs'];
BEGIN
    FOREACH tbl IN ARRAY phase8_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (lab_id = current_lab_id() OR is_platform_admin()) WITH CHECK (lab_id = current_lab_id() OR is_platform_admin())',
            tbl
        );
    END LOOP;
END $$;
