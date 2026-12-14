-- Phase 3: Laboratory Onboarding, 8-Role RBAC, Departments, KYC Documents & Multi-Tenant Foundation
-- Purely additive and backwards-compatible with Phase 1/2 seeded rows.

-- 1. Expand memberships sub_role constraint to support full 8-role LabOS RBAC + legacy 'approver'
DO $$
DECLARE
    con RECORD;
BEGIN
    FOR con IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'memberships'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%sub_role%'
    LOOP
        EXECUTE format('ALTER TABLE memberships DROP CONSTRAINT %I', con.conname);
    END LOOP;
END $$;

ALTER TABLE memberships ADD CONSTRAINT chk_memberships_sub_role CHECK (
    sub_role IN (
        'lab_owner',
        'lab_admin',
        'lab_manager',
        'scientist',
        'phlebotomist',
        'receptionist',
        'finance_officer',
        'qa_officer',
        'approver'
    )
);

ALTER TABLE memberships ADD COLUMN IF NOT EXISTS can_validate_results BOOLEAN DEFAULT false;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS can_release_results BOOLEAN DEFAULT false;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES users(id);
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- 2. Extend labs with onboarding, localization-ready, and compliance metadata
ALTER TABLE labs ADD COLUMN IF NOT EXISTS country_code VARCHAR(2) DEFAULT 'NG';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3) DEFAULT 'NGN';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS timezone VARCHAR(60) DEFAULT 'Africa/Lagos';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS city VARCHAR(100);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS onboarding_notes TEXT;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP WITH TIME ZONE;

-- 3. Laboratory Departments (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    code VARCHAR(40) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    head_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, code)
);

ALTER TABLE tests ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;

-- 4. Staff Invitations (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS lab_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    sub_role VARCHAR(50) NOT NULL CHECK (
        sub_role IN (
            'lab_owner', 'lab_admin', 'lab_manager', 'scientist',
            'phlebotomist', 'receptionist', 'finance_officer', 'qa_officer', 'approver'
        )
    ),
    license_number VARCHAR(100),
    token_hash VARCHAR(128) UNIQUE NOT NULL,
    invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lab_invitations_lab_id ON lab_invitations (lab_id, status);

-- 5. Onboarding & Compliance KYC Documents (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS lab_onboarding_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    document_type VARCHAR(60) NOT NULL CHECK (
        document_type IN ('mlscn_licence', 'cac_certificate', 'director_practising_licence', 'facility_insurance', 'other')
    ),
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    size_bytes INTEGER NOT NULL,
    storage_key TEXT NOT NULL,
    review_status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'verified', 'rejected')),
    review_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Enable and force RLS on new tenant-owned tables
DO $$
DECLARE
    tbl text;
    new_tables text[] := ARRAY['departments', 'lab_invitations', 'lab_onboarding_documents'];
BEGIN
    FOREACH tbl IN ARRAY new_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (lab_id = current_lab_id() OR is_platform_admin()) WITH CHECK (lab_id = current_lab_id() OR is_platform_admin())',
            tbl
        );
    END LOOP;
END $$;
