import { DBClient } from '../../db/client';

export type SupportedDateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
export type UnitSystem = 'SI' | 'conventional';

export interface AddressSchema {
  admin1Label: string;
  admin2Label: string;
  postalLabel: string;
  postalRequired: boolean;
  phonePrefix: string;
}

export interface TaxConfig {
  taxName: string;
  rateBps: number;
  medicalExempt: boolean;
  taxInclusive: boolean;
}

export interface RegulatoryConfig {
  bodyCode: string;
  bodyName: string;
  licenseLabel: string;
  corporateRegLabel: string;
  requiredDocTypes: string[];
}

export interface CountryMarketConfig {
  countryCode: string;
  countryName: string;
  isSupported: boolean;
  isDefault: boolean;
  currencyCode: string;
  currencySymbol: string;
  minorUnitFactor: number;
  locale: string;
  timezone: string;
  dateFormat: SupportedDateFormat;
  defaultUnitSystem: UnitSystem;
  addressSchema: AddressSchema;
  taxConfig: TaxConfig;
  regulatoryConfig: RegulatoryConfig;
  paymentProviders: string[];
}

export const FALLBACK_NIGERIA_MARKET: CountryMarketConfig = {
  countryCode: 'NG',
  countryName: 'Nigeria',
  isSupported: true,
  isDefault: true,
  currencyCode: 'NGN',
  currencySymbol: '₦',
  minorUnitFactor: 100,
  locale: 'en-NG',
  timezone: 'Africa/Lagos',
  dateFormat: 'DD/MM/YYYY',
  defaultUnitSystem: 'SI',
  addressSchema: {
    admin1Label: 'State',
    admin2Label: 'LGA / District',
    postalLabel: 'Postal Code',
    postalRequired: false,
    phonePrefix: '+234'
  },
  taxConfig: {
    taxName: 'VAT',
    rateBps: 750,
    medicalExempt: true,
    taxInclusive: true
  },
  regulatoryConfig: {
    bodyCode: 'MLSCN',
    bodyName: 'Medical Laboratory Science Council of Nigeria',
    licenseLabel: 'MLSCN Registration Number',
    corporateRegLabel: 'CAC Number',
    requiredDocTypes: ['mlscn_licence', 'cac_certificate', 'iso_15189']
  },
  paymentProviders: ['paystack', 'cash_pos']
};

function mapMarketRow(row: any): CountryMarketConfig {
  return {
    countryCode: row.country_code,
    countryName: row.country_name,
    isSupported: Boolean(row.is_supported),
    isDefault: Boolean(row.is_default),
    currencyCode: row.currency_code,
    currencySymbol: row.currency_symbol,
    minorUnitFactor: Number(row.minor_unit_factor || 100),
    locale: row.locale || 'en-NG',
    timezone: row.timezone || 'Africa/Lagos',
    dateFormat: (row.date_format || 'DD/MM/YYYY') as SupportedDateFormat,
    defaultUnitSystem: (row.default_unit_system || 'SI') as UnitSystem,
    addressSchema: row.address_schema || FALLBACK_NIGERIA_MARKET.addressSchema,
    taxConfig: row.tax_config || FALLBACK_NIGERIA_MARKET.taxConfig,
    regulatoryConfig: row.regulatory_config || FALLBACK_NIGERIA_MARKET.regulatoryConfig,
    paymentProviders: Array.isArray(row.payment_providers) ? row.payment_providers : ['paystack', 'cash_pos']
  };
}

export async function getMarketConfigs(
  db: DBClient,
  opts?: { includeUnsupported?: boolean }
): Promise<CountryMarketConfig[]> {
  const where = opts?.includeUnsupported ? '' : 'WHERE is_supported = true';
  const res = await db.query<any>(
    `SELECT country_code, country_name, is_supported, is_default,
            currency_code, currency_symbol, minor_unit_factor, locale,
            timezone, date_format, default_unit_system,
            address_schema, tax_config, regulatory_config, payment_providers
     FROM country_configs
     ${where}
     ORDER BY is_default DESC, is_supported DESC, country_name ASC`
  );
  if (res.rows.length === 0) {
    return [FALLBACK_NIGERIA_MARKET];
  }
  return res.rows.map(mapMarketRow);
}

export async function getMarketConfigByCountry(
  db: DBClient,
  countryCode?: string | null
): Promise<CountryMarketConfig> {
  const code = (countryCode || 'NG').trim().toUpperCase();
  const res = await db.query<any>(
    `SELECT country_code, country_name, is_supported, is_default,
            currency_code, currency_symbol, minor_unit_factor, locale,
            timezone, date_format, default_unit_system,
            address_schema, tax_config, regulatory_config, payment_providers
     FROM country_configs
     WHERE country_code = $1
     LIMIT 1`,
    [code]
  );
  if (!res.rows[0]) {
    return FALLBACK_NIGERIA_MARKET;
  }
  return mapMarketRow(res.rows[0]);
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: '₦',
  GHS: 'GH₵',
  KES: 'KSh',
  GBP: '£',
  USD: '$',
  EUR: '€'
};

export function formatMinorCurrency(
  amountMinor: number,
  currencyCode = 'NGN',
  locale = 'en-NG',
  minorUnitFactor = 100
): string {
  const major = Number(amountMinor || 0) / Math.max(1, minorUnitFactor);
  const symbol = CURRENCY_SYMBOLS[currencyCode] || `${currencyCode} `;
  try {
    const formattedNumber = new Intl.NumberFormat(locale, {
      minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
      maximumFractionDigits: 2
    }).format(major);
    return `${symbol}${formattedNumber}`;
  } catch {
    return `${symbol}${major.toLocaleString()}`;
  }
}

export function formatLocalizedDate(
  input: Date | string | null | undefined,
  opts?: { timezone?: string; dateFormat?: SupportedDateFormat; includeTime?: boolean; locale?: string }
): string {
  if (!input) return '—';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);

  const tz = opts?.timezone || 'Africa/Lagos';
  const fmt = opts?.dateFormat || 'DD/MM/YYYY';
  const locale = opts?.locale || 'en-NG';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';

  let dateStr = `${d}/${m}/${y}`;
  if (fmt === 'MM/DD/YYYY') dateStr = `${m}/${d}/${y}`;
  else if (fmt === 'YYYY-MM-DD') dateStr = `${y}-${m}-${d}`;

  if (!opts?.includeTime) return dateStr;

  const timeStr = new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(date);

  return `${dateStr} ${timeStr}`;
}

export function computeTaxBreakdown(
  subtotalMinor: number,
  opts: { rateBps: number; medicalExempt?: boolean; taxInclusive?: boolean }
): { subtotalMinor: number; taxMinor: number; totalMinor: number; effectiveRateBps: number } {
  const rateBps = opts.medicalExempt ? 0 : Math.max(0, Math.min(5000, Math.round(opts.rateBps || 0)));
  if (rateBps === 0 || subtotalMinor <= 0) {
    return { subtotalMinor, taxMinor: 0, totalMinor: subtotalMinor, effectiveRateBps: 0 };
  }

  if (opts.taxInclusive) {
    const netMinor = Math.round((subtotalMinor * 10000) / (10000 + rateBps));
    const taxMinor = subtotalMinor - netMinor;
    return { subtotalMinor: netMinor, taxMinor, totalMinor: subtotalMinor, effectiveRateBps: rateBps };
  }

  const taxMinor = Math.round((subtotalMinor * rateBps) / 10000);
  return {
    subtotalMinor,
    taxMinor,
    totalMinor: subtotalMinor + taxMinor,
    effectiveRateBps: rateBps
  };
}

interface UnitConversionRule {
  analytePattern: RegExp;
  siUnit: string;
  convUnit: string;
  /** Multiply SI value by factor to get Conventional value */
  siToConvFactor: number;
  decimals: number;
}

const CLINICAL_UNIT_CONVERSIONS: UnitConversionRule[] = [
  { analytePattern: /glucose|fbs|rbs|fasting/i, siUnit: 'mmol/L', convUnit: 'mg/dL', siToConvFactor: 18.0182, decimals: 1 },
  { analytePattern: /cholesterol|triglyceride|hdl|ldl/i, siUnit: 'mmol/L', convUnit: 'mg/dL', siToConvFactor: 38.67, decimals: 0 },
  { analytePattern: /creatinine/i, siUnit: 'umol/L', convUnit: 'mg/dL', siToConvFactor: 0.01131, decimals: 2 },
  { analytePattern: /urea|bun/i, siUnit: 'mmol/L', convUnit: 'mg/dL', siToConvFactor: 2.801, decimals: 1 },
  { analytePattern: /bilirubin/i, siUnit: 'umol/L', convUnit: 'mg/dL', siToConvFactor: 0.05848, decimals: 2 },
  { analytePattern: /calcium/i, siUnit: 'mmol/L', convUnit: 'mg/dL', siToConvFactor: 4.008, decimals: 2 },
  { analytePattern: /hemoglobin|haemoglobin|hb\b/i, siUnit: 'g/L', convUnit: 'g/dL', siToConvFactor: 0.1, decimals: 1 }
];

export function convertClinicalUnitValue(
  analyteName: string,
  value: number,
  currentUnit: string | null | undefined,
  targetSystem: UnitSystem
): { value: number; unit: string; converted: boolean } {
  const unit = (currentUnit || '').trim();
  if (!unit || !Number.isFinite(value)) {
    return { value, unit, converted: false };
  }

  const rule = CLINICAL_UNIT_CONVERSIONS.find((r) => r.analytePattern.test(analyteName));
  if (!rule) return { value, unit, converted: false };

  const norm = unit.replace('µ', 'u').toLowerCase();
  if (targetSystem === 'conventional' && norm === rule.siUnit.toLowerCase()) {
    return {
      value: Number((value * rule.siToConvFactor).toFixed(rule.decimals)),
      unit: rule.convUnit,
      converted: true
    };
  }
  if (targetSystem === 'SI' && norm === rule.convUnit.toLowerCase()) {
    return {
      value: Number((value / rule.siToConvFactor).toFixed(rule.decimals)),
      unit: rule.siUnit,
      converted: true
    };
  }
  return { value, unit, converted: false };
}
