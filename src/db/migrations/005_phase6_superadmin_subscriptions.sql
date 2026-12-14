-- Phase 6: Super Administrator Console, Configurable Subscriptions, Commissions, Categories & Support
-- Purely additive and backwards-compatible with Phases 1-5.

-- 1. Configurable Subscription Plans (Platform Level)
CREATE TABLE IF NOT EXISTS subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    monthly_price_kobo INTEGER NOT NULL DEFAULT 0 CHECK (monthly_price_kobo >= 0),
    annual_price_kobo INTEGER NOT NULL DEFAULT 0 CHECK (annual_price_kobo >= 0),
    currency_code VARCHAR(3) NOT NULL DEFAULT 'NGN',
    commission_bps INTEGER NOT NULL DEFAULT 500 CHECK (commission_bps >= 0 AND commission_bps <= 5000),
    entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tenant Subscriptions & Custom Overrides (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS lab_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID UNIQUE NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'trialing' CHECK (
        status IN ('trialing', 'active', 'past_due', 'suspended', 'cancelled')
    ),
    billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
    custom_commission_bps INTEGER CHECK (custom_commission_bps >= 0 AND custom_commission_bps <= 5000),
    entitlement_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
    trial_ends_at TIMESTAMP WITH TIME ZONE,
    current_period_start TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    current_period_end TIMESTAMP WITH TIME ZONE,
    assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Platform-Wide Diagnostic Test Categories (Platform Level)
CREATE TABLE IF NOT EXISTS platform_test_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. Platform Settings (Commission defaults, billing & onboarding configuration)
CREATE TABLE IF NOT EXISTS platform_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value JSONB NOT NULL,
    description TEXT,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. Support Requests & Escalation Tickets (Tenant-Scoped + Platform Admin)
CREATE TABLE IF NOT EXISTS support_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID REFERENCES labs(id) ON DELETE SET NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ticket_reference VARCHAR(50) UNIQUE NOT NULL,
    subject VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'technical' CHECK (
        category IN ('onboarding', 'billing', 'technical', 'compliance', 'patient_dispute')
    ),
    priority VARCHAR(30) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    description TEXT NOT NULL,
    resolution_notes TEXT,
    assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_support_requests_status ON support_requests (status, priority, created_at DESC);

-- Enable & force RLS on lab_subscriptions and support_requests
DO $$
DECLARE
    tbl text;
    phase6_rls_tables text[] := ARRAY['lab_subscriptions', 'support_requests'];
BEGIN
    FOREACH tbl IN ARRAY phase6_rls_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (lab_id = current_lab_id() OR is_platform_admin()) WITH CHECK (lab_id = current_lab_id() OR is_platform_admin())',
            tbl
        );
    END LOOP;
END $$;
