import { NextRequest, NextResponse } from 'next/server';
import { DBClient, getDb } from '../../db/client';
import { ensureDemoBootstrapped } from '../../db/bootstrap';
import { getAuthenticatedUser } from '../auth/session';
import { getPermissionsForRole, hasLabPermission, LabPermission } from '../auth/rbac';
import { AuthUser, LabSubRole } from '../auth/types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ResolvedLabRecord {
  id: string;
  name: string;
  slug: string;
  mlscnNumber: string;
  cacNumber: string | null;
  verificationStatus: 'pending' | 'verified' | 'suspended';
  address: string;
  city: string | null;
  lga: string;
  state: string;
  postalCode: string | null;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  locale: string;
  dateFormat: string;
  unitSystem: 'SI' | 'conventional';
  regulatoryBody: string;
  taxRateBps: number;
  phone: string;
  email: string;
  homeCollectionEnabled: boolean;
  homeCollectionFeeKobo: number;
  openingHours: Record<string, string>;
  turnaroundSummary: string;
  highlights: string | null;
  isSeedDemo: boolean;
}

export interface TenantMembershipRecord {
  id: string;
  subRole: LabSubRole;
  licenseNumber: string | null;
  canValidateResults: boolean;
  canReleaseResults: boolean;
}

export interface TenantAccessSuccess {
  db: DBClient;
  user: AuthUser;
  lab: ResolvedLabRecord;
  membership: TenantMembershipRecord | null;
  permissions: LabPermission[];
  isPlatformAdmin: boolean;
  errorResponse: null;
}

export interface TenantAccessFailure {
  errorResponse: NextResponse;
  user: null;
}

export async function resolveTenantAccess(
  req: NextRequest,
  slugOrId: string,
  requiredPermission?: LabPermission
): Promise<TenantAccessSuccess | TenantAccessFailure> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    };
  }

  const db = await getDb();
  await ensureDemoBootstrapped(db);

  const key = decodeURIComponent(slugOrId || '').trim();
  const isUuid = UUID_REGEX.test(key);

  const labRes = await db.query<any>(
    `SELECT id, name, slug, mlscn_number, cac_number, verification_status,
            address, city, lga, state, postal_code,
            COALESCE(country_code, 'NG') AS country_code,
            COALESCE(currency_code, 'NGN') AS currency_code,
            COALESCE(timezone, 'Africa/Lagos') AS timezone,
            COALESCE(locale, 'en-NG') AS locale,
            COALESCE(date_format, 'DD/MM/YYYY') AS date_format,
            COALESCE(unit_system, 'SI') AS unit_system,
            COALESCE(regulatory_body, 'MLSCN') AS regulatory_body,
            COALESCE(tax_rate_bps, 0) AS tax_rate_bps,
            phone, email, home_collection_enabled, home_collection_fee_kobo,
            opening_hours, COALESCE(turnaround_summary, '2-4 hours') AS turnaround_summary,
            highlights, COALESCE(is_seed_demo, false) AS is_seed_demo
     FROM labs
     WHERE ${isUuid ? 'id = $1' : 'slug = $1'}
     LIMIT 1`,
    [key]
  );

  const labRow = labRes.rows[0];
  if (!labRow) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Laboratory workspace not found' }, { status: 404 })
    };
  }

  const lab: ResolvedLabRecord = {
    id: labRow.id,
    name: labRow.name,
    slug: labRow.slug,
    mlscnNumber: labRow.mlscn_number,
    cacNumber: labRow.cac_number,
    verificationStatus: labRow.verification_status,
    address: labRow.address,
    city: labRow.city,
    lga: labRow.lga,
    state: labRow.state,
    postalCode: labRow.postal_code,
    countryCode: labRow.country_code,
    currencyCode: labRow.currency_code,
    timezone: labRow.timezone,
    locale: labRow.locale,
    dateFormat: labRow.date_format,
    unitSystem: labRow.unit_system === 'conventional' ? 'conventional' : 'SI',
    regulatoryBody: labRow.regulatory_body,
    taxRateBps: Number(labRow.tax_rate_bps || 0),
    phone: labRow.phone,
    email: labRow.email,
    homeCollectionEnabled: labRow.home_collection_enabled,
    homeCollectionFeeKobo: labRow.home_collection_fee_kobo,
    openingHours: labRow.opening_hours || {},
    turnaroundSummary: labRow.turnaround_summary,
    highlights: labRow.highlights,
    isSeedDemo: labRow.is_seed_demo
  };

  if (user.role === 'platform_admin') {
    const allPermissions = getPermissionsForRole('lab_owner');
    return {
      db,
      user,
      lab,
      membership: null,
      permissions: allPermissions,
      isPlatformAdmin: true,
      errorResponse: null
    };
  }

  const memRes = await db.query<{
    id: string;
    sub_role: LabSubRole;
    license_number: string | null;
    can_validate_results: boolean;
    can_release_results: boolean;
  }>(
    `SELECT id, sub_role, license_number,
            COALESCE(can_validate_results, false) AS can_validate_results,
            COALESCE(can_release_results, false) AS can_release_results
     FROM memberships
     WHERE user_id = $1 AND lab_id = $2 AND is_active = true
     LIMIT 1`,
    [user.id, lab.id]
  );

  const memRow = memRes.rows[0];
  if (!memRow) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: you do not have active membership in this laboratory workspace' },
        { status: 403 }
      )
    };
  }

  const overrides = {
    canValidateResults: memRow.can_validate_results,
    canReleaseResults: memRow.can_release_results
  };

  if (requiredPermission && !hasLabPermission(memRow.sub_role, requiredPermission, overrides)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: `Forbidden: role "${memRow.sub_role}" lacks permission "${requiredPermission}"` },
        { status: 403 }
      )
    };
  }

  return {
    db,
    user,
    lab,
    membership: {
      id: memRow.id,
      subRole: memRow.sub_role,
      licenseNumber: memRow.license_number,
      canValidateResults: memRow.can_validate_results,
      canReleaseResults: memRow.can_release_results
    },
    permissions: getPermissionsForRole(memRow.sub_role, overrides),
    isPlatformAdmin: false,
    errorResponse: null
  };
}
