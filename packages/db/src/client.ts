import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export type Schema = typeof schema;
export type Db = NodePgDatabase<Schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface DbHandle {
  db: Db;
  pool: pg.Pool;
  close(): Promise<void>;
}

/**
 * TLS to a managed database whose certificate authority is the provider's own
 * (DigitalOcean, for one): put the CA certificate (PEM) in DATABASE_CA_CERT and the
 * server is fully verified, hostname included. The URL's own ssl* parameters are
 * dropped then, because pg lets them override this.
 */
export function connectionConfig(url: string, ca = process.env.DATABASE_CA_CERT): pg.PoolConfig {
  if (!ca) return { connectionString: url };
  const u = new URL(url);
  for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl']) u.searchParams.delete(k);
  return { connectionString: u.toString(), ssl: { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true } };
}

export function createDb(url: string, options: { max?: number } = {}): DbHandle {
  const pool = new pg.Pool({ ...connectionConfig(url), max: options.max ?? 10 });
  const db = drizzle(pool, { schema });
  return { db, pool, close: () => pool.end() };
}

export interface TenantScope {
  organizationId: string;
  userId: string | null;
}

/**
 * Runs `fn` in a transaction with the tenant set for row-level security.
 * set_config(..., true) is the parameterisable form of SET LOCAL: it ends with
 * the transaction, so it is safe behind a connection pooler.
 */
export async function withTenant<T>(db: Db, scope: TenantScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', ${scope.organizationId}, true),
                                set_config('app.user_id', ${scope.userId ?? ''}, true)`);
    return fn(tx);
  });
}

/** A transaction with only the user set: for cross-tenant reads of the user's own rows (e.g. /me). */
export async function withUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', '', true), set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}
