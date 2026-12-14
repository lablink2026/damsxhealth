-- Phase 5: 7-Stage Sample Lifecycle, Test & Reference Range Management, Result Entry & Authorized Sign-Off
-- Purely additive and backwards-compatible with Phase 1-4 records.

-- 1. Expand samples stage constraint to full 7-stage lifecycle + rejection/recollection + legacy aliases
DO $$
DECLARE
    con RECORD;
BEGIN
    FOR con IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'samples'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%current_stage%'
    LOOP
        EXECUTE format('ALTER TABLE samples DROP CONSTRAINT %I', con.conname);
    END LOOP;
END $$;

ALTER TABLE samples ADD CONSTRAINT chk_samples_stage CHECK (
    current_stage IN (
        'registered',
        'collected',
        'received',
        'received_at_lab',
        'processing',
        'completed',
        'validated',
        'released',
        'rejected',
        'recollection_requested',
        'stored',
        'disposed'
    )
);

ALTER TABLE samples ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS test_id UUID REFERENCES tests(id) ON DELETE SET NULL;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS collection_location TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS received_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS received_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS recollection_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_samples_lab_stage ON samples (lab_id, current_stage, created_at DESC);

-- 2. Extend tests & reference_ranges with result_type and critical thresholds
ALTER TABLE tests ADD COLUMN IF NOT EXISTS result_type VARCHAR(30) NOT NULL DEFAULT 'numerical' CHECK (
    result_type IN ('numerical', 'qualitative', 'textual', 'panel')
);
ALTER TABLE tests ADD COLUMN IF NOT EXISTS clinical_category_code VARCHAR(50);
ALTER TABLE tests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS critical_low NUMERIC(10, 2);
ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS critical_high NUMERIC(10, 2);
ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS qualitative_options JSONB;
ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- 3. Extend results for explicit entry -> validation -> authorized release separation
ALTER TABLE results ADD COLUMN IF NOT EXISTS sample_id UUID REFERENCES samples(id) ON DELETE SET NULL;
ALTER TABLE results ADD COLUMN IF NOT EXISTS result_type VARCHAR(30) NOT NULL DEFAULT 'numerical' CHECK (
    result_type IN ('numerical', 'qualitative', 'textual', 'panel')
);
ALTER TABLE results ADD COLUMN IF NOT EXISTS entered_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE results ADD COLUMN IF NOT EXISTS validated_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE results ADD COLUMN IF NOT EXISTS validated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE results ADD COLUMN IF NOT EXISTS released_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE results ADD COLUMN IF NOT EXISTS validation_notes TEXT;
ALTER TABLE results ADD COLUMN IF NOT EXISTS critical_flag BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_results_lab_status ON results (lab_id, status, created_at DESC);
