-- Phase 4: LabOS Dashboard, Booking Operations, Financial Ledger & Inventory Management
-- Purely additive and non-destructive across existing Phase 1-3 tables and seeded rows.

-- 1. Extend bookings with workflow assignment & acceptance metadata
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS assigned_department_id UUID REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS accepted_by UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_lab_status ON bookings (lab_id, status, scheduled_date DESC);

-- 2. Extend payments for reception POS/transfer channels, reconciliation & refund tracking
DO $$
DECLARE
    con RECORD;
BEGIN
    FOR con IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'payments'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%provider%'
    LOOP
        EXECUTE format('ALTER TABLE payments DROP CONSTRAINT %I', con.conname);
    END LOOP;
END $$;

ALTER TABLE payments ADD CONSTRAINT chk_payments_provider CHECK (
    provider IN ('paystack', 'mock', 'cash_pos', 'bank_transfer', 'pos')
);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(50);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reconciled_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reconciliation_notes TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_kobo INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_payments_lab_status ON payments (lab_id, status, created_at DESC);

-- 3. Refunds Ledger (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
    reason TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'processed' CHECK (status IN ('pending', 'processed', 'failed')),
    refund_reference VARCHAR(120) UNIQUE NOT NULL,
    processed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_refunds_lab_id ON refunds (lab_id, created_at DESC);

-- 4. Inventory Suppliers (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    contact_name VARCHAR(150),
    email VARCHAR(255),
    phone VARCHAR(50),
    address TEXT,
    lead_time_days INTEGER NOT NULL DEFAULT 5,
    payment_terms VARCHAR(100) DEFAULT 'Net 14',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, name)
);

-- 5. Inventory Reagents & Consumables (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS inventory_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    sku VARCHAR(80) NOT NULL,
    name VARCHAR(200) NOT NULL,
    item_type VARCHAR(40) NOT NULL DEFAULT 'reagent' CHECK (item_type IN ('reagent', 'consumable', 'calibrator', 'qc_material')),
    unit VARCHAR(50) NOT NULL DEFAULT 'kits',
    quantity_on_hand NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
    minimum_threshold NUMERIC(12, 2) NOT NULL DEFAULT 5,
    reorder_quantity NUMERIC(12, 2) NOT NULL DEFAULT 10,
    unit_cost_kobo INTEGER NOT NULL DEFAULT 0,
    batch_number VARCHAR(100),
    expiry_date DATE,
    storage_condition VARCHAR(120) DEFAULT '2-8°C Refrigerated',
    linked_test_code VARCHAR(50),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_inventory_items_lab ON inventory_items (lab_id, is_active);

-- 6. Inventory Purchases (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS inventory_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    invoice_number VARCHAR(120) NOT NULL,
    quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
    unit_cost_kobo INTEGER NOT NULL DEFAULT 0,
    total_cost_kobo INTEGER NOT NULL DEFAULT 0,
    batch_number VARCHAR(100),
    expiry_date DATE,
    purchased_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (lab_id, invoice_number, item_id)
);

-- 7. Stock Movements Ledger (Tenant-Owned with RLS)
CREATE TABLE IF NOT EXISTS stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_id UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    purchase_id UUID REFERENCES inventory_purchases(id) ON DELETE SET NULL,
    booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
    movement_type VARCHAR(40) NOT NULL CHECK (movement_type IN ('receipt', 'consumption', 'adjustment', 'expired_writeoff', 'return')),
    quantity_delta NUMERIC(12, 2) NOT NULL,
    balance_after NUMERIC(12, 2) NOT NULL,
    unit_cost_kobo INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON stock_movements (lab_id, item_id, created_at DESC);

-- 8. Enable and force RLS across all Phase 4 tenant tables
DO $$
DECLARE
    tbl text;
    phase4_tables text[] := ARRAY['refunds', 'suppliers', 'inventory_items', 'inventory_purchases', 'stock_movements'];
BEGIN
    FOREACH tbl IN ARRAY phase4_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (lab_id = current_lab_id() OR is_platform_admin()) WITH CHECK (lab_id = current_lab_id() OR is_platform_admin())',
            tbl
        );
    END LOOP;
END $$;
