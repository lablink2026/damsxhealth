-- Phase 9: International-Ready Architecture
-- Supports multiple countries, currencies, payment gateways, time zones, localized addresses,
-- tax configuration, date formats, regulatory frameworks, clinical unit systems & interface locales.
-- Purely additive and backwards-compatible with Phases 1-8. Nigeria remains the initial supported market.

-- 1. Platform Country & Regulatory Market Configuration Registry
CREATE TABLE IF NOT EXISTS country_configs (
    country_code VARCHAR(2) PRIMARY KEY,
    country_name VARCHAR(120) NOT NULL,
    is_supported BOOLEAN NOT NULL DEFAULT false,
    is_default BOOLEAN NOT NULL DEFAULT false,
    currency_code VARCHAR(3) NOT NULL,
    currency_symbol VARCHAR(8) NOT NULL,
    minor_unit_factor INTEGER NOT NULL DEFAULT 100 CHECK (minor_unit_factor IN (1, 100, 1000)),
    locale VARCHAR(20) NOT NULL DEFAULT 'en-NG',
    timezone VARCHAR(100) NOT NULL DEFAULT 'Africa/Lagos',
    date_format VARCHAR(30) NOT NULL DEFAULT 'DD/MM/YYYY' CHECK (
        date_format IN ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')
    ),
    default_unit_system VARCHAR(20) NOT NULL DEFAULT 'SI' CHECK (
        default_unit_system IN ('SI', 'conventional')
    ),
    address_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    tax_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    regulatory_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    payment_providers JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Extend Labs with Localization, Tax, Clinical Unit System & Regulatory Profile
ALTER TABLE labs ADD COLUMN IF NOT EXISTS locale VARCHAR(20) NOT NULL DEFAULT 'en-NG';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS date_format VARCHAR(30) NOT NULL DEFAULT 'DD/MM/YYYY';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS unit_system VARCHAR(20) NOT NULL DEFAULT 'SI' CHECK (
    unit_system IN ('SI', 'conventional')
);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS regulatory_body VARCHAR(60) NOT NULL DEFAULT 'MLSCN';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS regulatory_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 5000);

-- 3. Extend Bookings for Explicit Multi-Currency & Tax Breakdown
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3) NOT NULL DEFAULT 'NGN';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tax_kobo INTEGER NOT NULL DEFAULT 0 CHECK (tax_kobo >= 0);

-- 4. Extend Reference Ranges for Unit System (SI vs Conventional) & Optional Country Overrides
ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS unit_system VARCHAR(20) NOT NULL DEFAULT 'SI' CHECK (
    unit_system IN ('SI', 'conventional', 'universal')
);
ALTER TABLE reference_ranges ADD COLUMN IF NOT EXISTS country_code VARCHAR(2);
CREATE INDEX IF NOT EXISTS idx_ref_ranges_test_unit_country ON reference_ranges (test_id, unit_system, country_code);
