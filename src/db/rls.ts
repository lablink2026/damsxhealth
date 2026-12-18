import { DBClient } from './client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TenantContextOptions {
  labId?: string;
  isPlatformAdmin?: boolean;
}

/**
 * Executes a database operation within a transaction-scoped tenant session.
 * Enforces PostgreSQL Row-Level Security (RLS) by running SET LOCAL ROLE lablink_app
 * and transaction-local set_config('app.current_lab_id', ..., true) on a dedicated
 * connection so pg.Pool connections never leak tenant or role state across requests.
 */
export async function withTenantContext<T>(
  db: DBClient,
  options: TenantContextOptions,
  operation: (scopedDb: DBClient) => Promise<T>
): Promise<T> {
  if (!options.isPlatformAdmin) {
    if (!options.labId || !UUID_REGEX.test(options.labId)) {
      throw new Error('Tenant context requires a valid UUID labId');
    }
  }

  return db.withTransaction(async (txDb) => {
    if (options.isPlatformAdmin) {
      await txDb.query("SELECT set_config('app.is_platform_admin', 'true', true)");
      await txDb.query("SELECT set_config('app.current_lab_id', '', true)");
    } else {
      await txDb.exec(`
        DO $$
        BEGIN
          IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'lablink_app') THEN
            SET LOCAL ROLE lablink_app;
          END IF;
        EXCEPTION
          WHEN insufficient_privilege OR undefined_object THEN NULL;
        END $$;
      `);
      await txDb.query("SELECT set_config('app.current_lab_id', $1, true)", [options.labId]);
      await txDb.query("SELECT set_config('app.is_platform_admin', 'false', true)");
    }

    return await operation(txDb);
  });
}
