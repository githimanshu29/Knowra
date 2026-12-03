// PostgreSQL native non-blocking connection pool handle karne ke liye
import pg from 'pg';
// PostgreSQL pool ko wrap karke type-safe Drizzle ORM client create karne ke liye
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
// Validated database connection URL lene ke liye
import { env } from '../config/env.js';
// All Drizzle ORM table schemas and relational mappings
import * as schema from './schema/index.js';

const { Pool } = pg;

// TypeScript Concept: Dynamic SSL Configuration for Cloud Databases
// Neon, Supabase, AWS RDS, Railway, Fly, DigitalOcean, and cloud production databases enforce TLS encryption
const requiresSsl =
  env.DATABASE_URL.includes('neon.tech') ||
  env.DATABASE_URL.includes('supabase') ||
  env.DATABASE_URL.includes('amazonaws.com') ||
  env.DATABASE_URL.includes('rlwy.net') ||
  env.DATABASE_URL.includes('digitalocean.com') ||
  env.DATABASE_URL.includes('fly.dev') ||
  env.DATABASE_URL.includes('cockroachlabs.cloud') ||
  env.DATABASE_URL.includes('sslmode=require') ||
  env.DATABASE_URL.includes('sslmode=verify-full') ||
  env.DATABASE_URL.includes('ssl=true') ||
  env.DATABASE_URL.includes('render.com') ||
  env.DATABASE_URL.includes('aivencloud.com') ||
  (env.NODE_ENV === 'production' &&
    !env.DATABASE_URL.includes('localhost') &&
    !env.DATABASE_URL.includes('127.0.0.1'));

// PostgreSQL connection pool configuration
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: requiresSsl ? { rejectUnauthorized: !env.DB_SSL_ALLOW_SELF_SIGNED } : undefined,
});

// Pool error event listener
pool.on('error', (err: Error) => {
  console.error('Unexpected idle PostgreSQL client error:', err.message);
});

// Type-Safe Drizzle ORM Instance with Relational Query API
export const db = drizzle(pool, {
  schema,
  logger: env.NODE_ENV === 'development',
});

export type DbClient = NodePgDatabase<typeof schema>;

// Executes database work inside a transaction pinned to PostgreSQL RLS session variable app.current_tenant_id
// Uses NOBYPASSRLS role knowra_app_rls when available so owner/bypassrls connections cannot skip RLS policies
// returns: Promise<T>
export async function withTenantTransaction<T>(
  tenantId: string,
  callback: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>
): Promise<T> {
  return await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`);
    try {
      await tx.execute(sql`SAVEPOINT rls_role_sp`);
      await tx.execute(sql`SET LOCAL ROLE knowra_app_rls`);
      await tx.execute(sql`RELEASE SAVEPOINT rls_role_sp`);
    } catch {
      await tx.execute(sql`ROLLBACK TO SAVEPOINT rls_role_sp`).catch(() => {});
    }
    return await callback(tx);
  });
}

// Checks PostgreSQL server connectivity and health
// returns: Promise<boolean>
export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    const client = await pool.connect();
    try {
      await client.query('SELECT 1');
      return true;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('PostgreSQL connection check failed:', (error as Error).message);
    return false;
  }
}

// Gracefully closes all active connections in the PostgreSQL pool
// returns: Promise<void>
export async function closeDatabaseConnection(): Promise<void> {
  await pool.end();
  console.log('PostgreSQL connection pool closed gracefully');
}
