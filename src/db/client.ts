import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import fs from 'fs';
import path from 'path';

export interface DBClient {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[]; rowCount: number }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  withTransaction<T>(fn: (txDb: DBClient) => Promise<T>): Promise<T>;
}

class PGliteAdapter implements DBClient {
  private pglite: PGlite;
  private txChain: Promise<unknown> = Promise.resolve();

  constructor(pglite: PGlite) {
    this.pglite = pglite;
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<{ rows: T[]; rowCount: number }> {
    const res = await this.pglite.query(sql, params);
    return {
      rows: res.rows as T[],
      rowCount: res.rows.length
    };
  }

  async exec(sql: string): Promise<void> {
    await this.pglite.exec(sql);
  }

  async close(): Promise<void> {
    await this.pglite.close();
  }

  async withTransaction<T>(fn: (txDb: DBClient) => Promise<T>): Promise<T> {
    // Serialize transactions on the single embedded PGlite instance
    const run = this.txChain.then(async () => {
      const txClient: DBClient = {
        query: <R = any>(sql: string, params: any[] = []) => this.query<R>(sql, params),
        exec: (sql: string) => this.exec(sql),
        close: async () => {},
        withTransaction: <R>(nested: (db: DBClient) => Promise<R>) => nested(txClient)
      };

      await this.pglite.exec('BEGIN');
      try {
        const result = await fn(txClient);
        await this.pglite.exec('COMMIT');
        return result;
      } catch (err) {
        await this.pglite.exec('ROLLBACK').catch(() => {});
        throw err;
      }
    });

    this.txChain = run.catch(() => {});
    return run;
  }
}

class NodePgAdapter implements DBClient {
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 10 });
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<{ rows: T[]; rowCount: number }> {
    const res = await this.pool.query(sql, params);
    return {
      rows: res.rows as T[],
      rowCount: res.rowCount ?? res.rows.length
    };
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async withTransaction<T>(fn: (txDb: DBClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const txClient: DBClient = {
      query: async <R = any>(sql: string, params: any[] = []) => {
        const res = await client.query(sql, params);
        return {
          rows: res.rows as R[],
          rowCount: res.rowCount ?? res.rows.length
        };
      },
      exec: async (sql: string) => {
        await client.query(sql);
      },
      close: async () => {},
      withTransaction: <R>(nested: (db: DBClient) => Promise<R>) => nested(txClient)
    };

    await client.query('BEGIN');
    try {
      const result = await fn(txClient);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}

function resolveDbFile(relativePathFromRoot: string): string | null {
  const cwdCandidate = path.resolve(process.cwd(), 'src', 'db', relativePathFromRoot);
  if (fs.existsSync(cwdCandidate)) return cwdCandidate;
  const dirCandidate = path.resolve(__dirname, relativePathFromRoot);
  if (fs.existsSync(dirCandidate)) return dirCandidate;
  return null;
}

export async function runMigrations(client: DBClient): Promise<void> {
  const schemaPath = resolveDbFile('schema.sql');
  if (schemaPath) {
    // Only apply base schema if core labs table doesn't exist yet (non-destructive)
    const tableCheck = await client.query<{ exists: string | null }>(
      `SELECT to_regclass('public.labs') AS exists`
    );
    if (!tableCheck.rows[0]?.exists) {
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await client.exec(schemaSql);
    }
  }

  // Ensure application non-superuser role exists for RLS enforcement
  await client.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lablink_app') THEN
        CREATE ROLE lablink_app NOSUPERUSER NOBYPASSRLS;
      END IF;
    END $$;
  `);

  // Ensure schema_migrations exists before querying it
  await client.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) PRIMARY KEY,
      applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const migrationsDir = resolveDbFile('migrations');
  if (migrationsDir && fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const applied = await client.query(
        'SELECT version FROM schema_migrations WHERE version = $1',
        [file]
      );
      if (applied.rows.length === 0) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.exec(sql);
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
          [file]
        );
      }
    }
  }

  // Ensure app role has grants on newly added tables/sequences
  await client.exec(`
    GRANT USAGE ON SCHEMA public TO lablink_app;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO lablink_app;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO lablink_app;
  `);
}

type GlobalDbState = {
  __lablinkDbClient?: DBClient;
  __lablinkDbPromise?: Promise<DBClient>;
};

const globalState = globalThis as unknown as GlobalDbState;

export async function getDb(): Promise<DBClient> {
  if (globalState.__lablinkDbClient) {
    return globalState.__lablinkDbClient;
  }

  if (globalState.__lablinkDbPromise) {
    return globalState.__lablinkDbPromise;
  }

  globalState.__lablinkDbPromise = (async () => {
    const dbUrl = process.env.DATABASE_URL;
    let adapter: DBClient;

    if (dbUrl && dbUrl.trim() !== '') {
      adapter = new NodePgAdapter(dbUrl);
      await runMigrations(adapter);
    } else {
      const useDisk = process.env.NODE_ENV !== 'test' && !process.env.VERCEL;
      let pgliteInstance: PGlite;
      if (useDisk) {
        const dataDir = path.resolve(process.cwd(), '.pglite-data');
        try {
          pgliteInstance = new PGlite(dataDir);
        } catch {
          pgliteInstance = new PGlite();
        }
      } else {
        pgliteInstance = new PGlite();
      }
      adapter = new PGliteAdapter(pgliteInstance);
      await runMigrations(adapter);
    }

    globalState.__lablinkDbClient = adapter;
    return adapter;
  })();

  try {
    return await globalState.__lablinkDbPromise;
  } catch (err) {
    globalState.__lablinkDbPromise = undefined;
    throw err;
  }
}

export async function createIsolatedDb(): Promise<DBClient> {
  const pgliteInstance = new PGlite();
  const adapter = new PGliteAdapter(pgliteInstance);
  await runMigrations(adapter);
  return adapter;
}
