// Direct schema migration script for PostgreSQL, pgvector HNSW/GIN indexes, and multi-tenant RLS
import { sql } from 'drizzle-orm';
// Main database client and pool close helper
import { closeDatabaseConnection, db } from './index.js';

// Applies additive schema migrations, missing indexes, and native Postgres Row-Level Security policies
// returns: Promise<void>
export async function applySchemaAndRls(): Promise<void> {
  console.log('Applying database schema, index, and RLS updates...');

  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector;`);

  // Auth hardening column: token_version allows instant JWT revocation on logout/offboarding
  await db.execute(sql`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
  `);

  // Ensure embedding metadata columns exist
  await db.execute(sql`
    ALTER TABLE chunks
    ADD COLUMN IF NOT EXISTS embedding_model VARCHAR(100) NOT NULL DEFAULT 'text-embedding-3-small';
  `);
  await db.execute(sql`
    ALTER TABLE chunks
    ADD COLUMN IF NOT EXISTS embedding_dimension INTEGER NOT NULL DEFAULT 1536;
  `);

  // Critical B-tree, GIN full-text, and pgvector HNSW indexes
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_documents_tenant_hash ON documents (tenant_id, content_hash);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_documents_tenant_status ON documents (tenant_id, status);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_doc_perms_doc_id ON document_permissions (document_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_tenant_id ON chunks (tenant_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks (document_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_parent_chunk_id ON chunks (parent_chunk_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_version_id ON chunks (version_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_tenant_strategy ON chunks (tenant_id, chunk_strategy);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_search_vector ON chunks USING gin (search_vector);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw ON chunks USING hnsw (embedding vector_cosine_ops);`);

  // Multi-turn conversation tables
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS conversations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL DEFAULT 'New Conversation',
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL,
      content TEXT NOT NULL,
      citations JSONB,
      metadata JSONB,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    ALTER TABLE ingestion_jobs
    ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0;
  `);
  await db.execute(sql`
    ALTER TABLE ingestion_jobs
    ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 3;
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_status_updated ON ingestion_jobs (status, updated_at);
  `);

  // Native PostgreSQL Row-Level Security (RLS) defense-in-depth across tenant-scoped tables
  // Create a non-superuser NOBYPASSRLS role so pooled owner roles (like neondb_owner with rolbypassrls=true)
  // enforce RLS cleanly inside tenant transactions via SET LOCAL ROLE knowra_app_rls
  await db.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'knowra_app_rls') THEN
        CREATE ROLE knowra_app_rls NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
      EXECUTE format('GRANT knowra_app_rls TO %I', current_user);
    END $$;
  `);
  await db.execute(sql`GRANT USAGE ON SCHEMA public TO knowra_app_rls;`);
  await db.execute(sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO knowra_app_rls;`);
  await db.execute(sql`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO knowra_app_rls;`);

  const rlsTables = ['documents', 'chunks', 'ingestion_jobs', 'conversations'] as const;
  for (const tbl of rlsTables) {
    await db.execute(sql.raw(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`));
    await db.execute(sql.raw(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY;`));
    await db.execute(sql.raw(`DROP POLICY IF EXISTS ${tbl}_tenant_isolation ON ${tbl};`));
    await db.execute(
      sql.raw(`
        CREATE POLICY ${tbl}_tenant_isolation ON ${tbl}
        USING (
          NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
          OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
        )
        WITH CHECK (
          NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
          OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
        );
      `)
    );
  }

  console.log('Database schema, B-tree/GIN/HNSW indexes, and PostgreSQL RLS policies synchronized.');
}

// Run automatically when invoked directly via CLI (`npx tsx src/db/migrate-schema.ts`)
if (process.argv[1]?.includes('migrate-schema')) {
  applySchemaAndRls()
    .then(async () => {
      await closeDatabaseConnection();
    })
    .catch((err) => {
      console.error('Schema migration failed:', err);
      process.exit(1);
    });
}
