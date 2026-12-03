// Drizzle SQL template operator and comparison functions
import { and, inArray, sql } from 'drizzle-orm';
// Main database client and tenant-pinned RLS transaction helper
import { db, withTenantTransaction } from '../../db/index.js';
// Validated environment variables
import { env } from '../../config/env.js';
// Chunks schema table
import { chunks } from '../../db/schema/index.js';
// Vector embedder for query embedding
import { generateEmbedding } from '../ingestion/embedder.js';

// Common English stopwords omitted from broad OR-prefix lexical fallback
const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'can', 'could', 'would',
  'should', 'will', 'shall', 'may', 'might', 'this', 'that', 'these', 'those', 'our', 'your', 'my',
  'me', 'us', 'we', 'you', 'they', 'them', 'it', 'its', 'from', 'about', 'into', 'than', 'then',
]);

// TypeScript Concept: Interface
// Defines input parameters for multi-tenant hybrid retrieval
export interface HybridSearchOptions {
  query: string;
  tenantId: string;
  userId?: string;
  roleIds?: string[];
  isSuperAdmin?: boolean;
  documentId?: string;
  vectorCandidateK?: number;
  lexicalCandidateK?: number;
  rrfKConstant?: number;
  limit?: number;
}

// TypeScript Concept: Nested Interface
// Encapsulates surrounding macro context from the parent chunk
export interface ParentChunkContext {
  id: string;
  content: string;
  tokenCount: number;
  sectionHeading: string | null;
  headingPath: string | null;
}

// TypeScript Concept: Fused Result Structure
// Combines vector cosine score, lexical rank, and RRF score with parent context
export interface HybridSearchResult {
  id: string;
  tenantId: string;
  documentId: string;
  documentTitle: string;
  documentFilename: string;
  versionId: string;
  parentChunkId: string | null;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  headingPath: string | null;
  chunkStrategy: string;
  rrfScore: number;
  vectorRank: number | null;
  lexicalRank: number | null;
  vectorScore: number | null;
  lexicalScore: number | null;
  parentChunk: ParentChunkContext | null;
}

// Internal candidate row returned by PostgreSQL raw queries
interface RawCandidateRow {
  id: string;
  tenant_id: string;
  document_id: string;
  document_title?: string;
  document_filename?: string;
  version_id: string;
  parent_chunk_id: string | null;
  chunk_index: number;
  content: string;
  token_count: number;
  page_number: number | null;
  section_heading: string | null;
  heading_path: string | null;
  chunk_strategy: string;
  score?: number;
}

// Executes dense vector search using pgvector cosine distance with HNSW ef_search/iterative scan mitigation
// returns: Promise<Array<RawCandidateRow & { vectorScore: number }>>
export async function executeVectorBranch(
  queryVector: number[],
  tenantId: string,
  candidateK: number,
  userId?: string,
  roleIds?: string[],
  isSuperAdmin?: boolean,
  documentId?: string
): Promise<Array<RawCandidateRow & { vectorScore: number }>> {
  const vectorStr = `[${queryVector.join(',')}]`;
  const efSearchTarget = Math.max(100, candidateK * 4);

  // Run inside RLS-pinned transaction so both PostgreSQL RLS and compound SQL filters enforce tenant boundary
  const rawRows = await withTenantTransaction(tenantId, async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL hnsw.ef_search = ${efSearchTarget}`));
    try {
      await tx.execute(sql`SAVEPOINT hnsw_iter_sp`);
      await tx.execute(sql.raw(`SET LOCAL hnsw.iterative_scan = relaxed_order`));
      await tx.execute(sql`RELEASE SAVEPOINT hnsw_iter_sp`);
    } catch {
      await tx.execute(sql`ROLLBACK TO SAVEPOINT hnsw_iter_sp`).catch(() => {});
    }

    const res = await tx.execute(sql`
      SELECT
        c.id,
        c.tenant_id,
        c.document_id,
        d.title AS document_title,
        d.filename AS document_filename,
        c.version_id,
        c.parent_chunk_id,
        c.chunk_index,
        c.content,
        c.token_count,
        c.page_number,
        c.section_heading,
        c.heading_path,
        c.chunk_strategy,
        1 - (c.embedding <=> ${vectorStr}::vector) AS score
      FROM chunks c
      INNER JOIN documents d ON c.document_id = d.id
      WHERE c.tenant_id = ${tenantId}
        AND d.status = 'READY'
        AND c.embedding IS NOT NULL
        AND c.chunk_strategy IN ('child', 'table', 'semantic')
        AND c.version_id = (
          SELECT dv.id FROM document_versions dv
          WHERE dv.document_id = d.id
          ORDER BY dv.version_number DESC
          LIMIT 1
        )
        ${documentId ? sql`AND c.document_id = ${documentId}` : sql``}
        ${
          isSuperAdmin
            ? sql``
            : sql`AND (
                d.is_public_within_tenant = true
                ${userId ? sql`OR d.created_by = ${userId}` : sql``}
                ${
                  userId
                    ? sql`OR EXISTS (
                        SELECT 1 FROM document_permissions dp
                        WHERE dp.document_id = d.id
                          AND (
                            dp.user_id = ${userId}
                            ${roleIds && roleIds.length > 0 ? sql`OR dp.role_id IN (${sql.join(roleIds.map((r) => sql`${r}::uuid`), sql`, `)})` : sql``}
                          )
                      )`
                    : sql``
                }
              )`
        }
      ORDER BY c.embedding <=> ${vectorStr}::vector ASC
      LIMIT ${candidateK};
    `);
    return res.rows;
  });

  const results: Array<RawCandidateRow & { vectorScore: number }> = [];
  for (const row of rawRows) {
    const r = row as unknown as RawCandidateRow & { score: number };
    results.push({
      ...r,
      vectorScore: Number(r.score),
    });
  }

  return results;
}

// Executes Unicode-aware sparse lexical search supporting English stemming and non-ASCII terms (e.g. Hindi)
// returns: Promise<Array<RawCandidateRow & { lexicalScore: number }>>
export async function executeLexicalBranch(
  cleanQuery: string,
  tenantId: string,
  candidateK: number,
  userId?: string,
  roleIds?: string[],
  isSuperAdmin?: boolean,
  documentId?: string
): Promise<Array<RawCandidateRow & { lexicalScore: number }>> {
  if (!cleanQuery || cleanQuery.trim().length === 0) return [];

  // Extract ASCII alphanumeric words (excluding stop-words) for English GIN tsvector + OR-prefix branch
  const asciiKeywords = (cleanQuery.match(/[a-zA-Z0-9]+/g) || [])
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 2 && !ENGLISH_STOPWORDS.has(w));

  // Extract non-ASCII Unicode script tokens (e.g. Hindi/Devanagari) so multilingual queries do not drop to zero
  const unicodeKeywords = (cleanQuery.match(/[^\x00-\x7F\p{P}\p{S}\s]+/gu) || [])
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .slice(0, 8);

  if (asciiKeywords.length === 0 && unicodeKeywords.length === 0) {
    // Fallback for purely short ASCII terms when filtered by length > 2
    const shortTerms = (cleanQuery.match(/[a-zA-Z0-9]+/g) || []).filter((w) => w.length >= 2);
    if (shortTerms.length === 0) return [];
    asciiKeywords.push(...shortTerms);
  }

  const orQueryTerms = asciiKeywords.map((k) => `${k}:*`).join(' | ');
  const unicodeConditions = unicodeKeywords.map((tok) => sql`c.content ILIKE ${'%' + tok + '%'}`);

  const rawLexicalRows = await withTenantTransaction(tenantId, async (tx) => {
    return await tx.execute(sql`
    SELECT
      c.id,
      c.tenant_id,
      c.document_id,
      d.title AS document_title,
      d.filename AS document_filename,
      c.version_id,
      c.parent_chunk_id,
      c.chunk_index,
      c.content,
      c.token_count,
      c.page_number,
      c.section_heading,
      c.heading_path,
      c.chunk_strategy,
      ts_rank_cd(c.search_vector, websearch_to_tsquery('english', ${cleanQuery}))
      + ${orQueryTerms.length > 0 ? sql`0.5 * ts_rank_cd(c.search_vector, to_tsquery('english', ${orQueryTerms}))` : sql`0`}
      + ${unicodeConditions.length > 0 ? sql`ts_rank_cd(to_tsvector('simple', c.content), websearch_to_tsquery('simple', ${unicodeKeywords.join(' ')})) + 0.2` : sql`0`} AS score
    FROM chunks c
    INNER JOIN documents d ON c.document_id = d.id
    WHERE c.tenant_id = ${tenantId}
      AND d.status = 'READY'
      AND c.chunk_strategy IN ('child', 'table', 'semantic')
      AND c.version_id = (
        SELECT dv.id FROM document_versions dv
        WHERE dv.document_id = d.id
        ORDER BY dv.version_number DESC
        LIMIT 1
      )
      ${documentId ? sql`AND c.document_id = ${documentId}` : sql``}
      AND (
        c.search_vector @@ websearch_to_tsquery('english', ${cleanQuery})
        ${orQueryTerms.length > 0 ? sql`OR c.search_vector @@ to_tsquery('english', ${orQueryTerms})` : sql``}
        ${unicodeConditions.length > 0 ? sql`OR (${sql.join(unicodeConditions, sql` OR `)})` : sql``}
      )
      ${
        isSuperAdmin
          ? sql``
          : sql`AND (
              d.is_public_within_tenant = true
              ${userId ? sql`OR d.created_by = ${userId}` : sql``}
              ${
                userId
                  ? sql`OR EXISTS (
                      SELECT 1 FROM document_permissions dp
                      WHERE dp.document_id = d.id
                        AND (
                          dp.user_id = ${userId}
                          ${roleIds && roleIds.length > 0 ? sql`OR dp.role_id IN (${sql.join(roleIds.map((r) => sql`${r}::uuid`), sql`, `)})` : sql``}
                        )
                    )`
                  : sql``
              }
            )`
      }
    ORDER BY score DESC
    LIMIT ${candidateK};
  `);
  });

  const results: Array<RawCandidateRow & { lexicalScore: number }> = [];
  for (const row of rawLexicalRows.rows) {
    const r = row as unknown as RawCandidateRow & { score: number };
    results.push({
      ...r,
      lexicalScore: Number(r.score),
    });
  }

  return results;
}

// Fetches macro parent chunk records in batch strictly scoped by tenantId
// returns: Promise<Map<string, ParentChunkContext>>
async function fetchParentChunksBatch(
  parentIds: string[],
  tenantId: string
): Promise<Map<string, ParentChunkContext>> {
  const map = new Map<string, ParentChunkContext>();
  if (parentIds.length === 0) return map;

  const parentRows = await withTenantTransaction(tenantId, async (tx) => {
    return await tx
      .select({
        id: chunks.id,
        content: chunks.content,
        tokenCount: chunks.tokenCount,
        sectionHeading: chunks.sectionHeading,
        headingPath: chunks.headingPath,
      })
      .from(chunks)
      .where(and(inArray(chunks.id, parentIds), eqOrNullSafeTenant(tenantId)));
  });

  for (const row of parentRows) {
    map.set(row.id, {
      id: row.id,
      content: row.content,
      tokenCount: row.tokenCount,
      sectionHeading: row.sectionHeading,
      headingPath: row.headingPath,
    });
  }

  return map;
}

function eqOrNullSafeTenant(tenantId: string) {
  return sql`${chunks.tenantId} = ${tenantId}`;
}

// Executes hybrid search combining pgvector, Unicode-aware tsvector, Reciprocal Rank Fusion, and Parent Swap
// returns: Promise<HybridSearchResult[]>
export async function hybridSearch(options: HybridSearchOptions): Promise<HybridSearchResult[]> {
  const {
    query,
    tenantId,
    userId,
    roleIds,
    isSuperAdmin = false,
    documentId,
    vectorCandidateK = env.VECTOR_CANDIDATE_K,
    lexicalCandidateK = env.LEXICAL_CANDIDATE_K,
    rrfKConstant = env.RRF_K_CONSTANT,
    limit = env.VECTOR_CANDIDATE_K,
  } = options;

  if (!query || query.trim().length === 0) return [];

  // Preserve Unicode letters & numbers when cleaning punctuation for lexical search
  const queryVector = await generateEmbedding(query);
  const cleanLexicalQuery = query.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

  const [vectorCandidates, lexicalCandidates] = await Promise.all([
    executeVectorBranch(queryVector, tenantId, vectorCandidateK, userId, roleIds, isSuperAdmin, documentId),
    executeLexicalBranch(cleanLexicalQuery, tenantId, lexicalCandidateK, userId, roleIds, isSuperAdmin, documentId),
  ]);

  interface FusionAccumulator {
    candidate: RawCandidateRow;
    rrfScore: number;
    vectorRank: number | null;
    lexicalRank: number | null;
    vectorScore: number | null;
    lexicalScore: number | null;
  }

  const fusionMap = new Map<string, FusionAccumulator>();

  for (let rank = 1; rank <= vectorCandidates.length; rank++) {
    const item = vectorCandidates[rank - 1];
    const rrfContribution = 1.0 / (rrfKConstant + rank);

    const existing = fusionMap.get(item.id);
    if (existing) {
      existing.rrfScore += rrfContribution;
      existing.vectorRank = rank;
      existing.vectorScore = item.vectorScore;
    } else {
      fusionMap.set(item.id, {
        candidate: item,
        rrfScore: rrfContribution,
        vectorRank: rank,
        lexicalRank: null,
        vectorScore: item.vectorScore,
        lexicalScore: null,
      });
    }
  }

  for (let rank = 1; rank <= lexicalCandidates.length; rank++) {
    const item = lexicalCandidates[rank - 1];
    const rrfContribution = 1.0 / (rrfKConstant + rank);

    const existing = fusionMap.get(item.id);
    if (existing) {
      existing.rrfScore += rrfContribution;
      existing.lexicalRank = rank;
      existing.lexicalScore = item.lexicalScore;
    } else {
      fusionMap.set(item.id, {
        candidate: item,
        rrfScore: rrfContribution,
        vectorRank: null,
        lexicalRank: rank,
        vectorScore: null,
        lexicalScore: item.lexicalScore,
      });
    }
  }

  const sortedAccumulators = Array.from(fusionMap.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, limit);

  const neededParentIds: string[] = [];
  for (const item of sortedAccumulators) {
    if (item.candidate.chunk_strategy === 'child' && item.candidate.parent_chunk_id) {
      neededParentIds.push(item.candidate.parent_chunk_id);
    }
  }

  const uniqueParentIds = Array.from(new Set(neededParentIds));
  const parentMap = await fetchParentChunksBatch(uniqueParentIds, tenantId);

  const finalResults: HybridSearchResult[] = [];
  for (const item of sortedAccumulators) {
    const c = item.candidate;
    const parentContext = c.parent_chunk_id ? parentMap.get(c.parent_chunk_id) || null : null;

    finalResults.push({
      id: c.id,
      tenantId: c.tenant_id,
      documentId: c.document_id,
      documentTitle: c.document_title || c.document_filename || 'Knowledge Document',
      documentFilename: c.document_filename || '',
      versionId: c.version_id,
      parentChunkId: c.parent_chunk_id,
      chunkIndex: c.chunk_index,
      content: c.content,
      tokenCount: c.token_count,
      pageNumber: c.page_number,
      sectionHeading: c.section_heading,
      headingPath: c.heading_path,
      chunkStrategy: c.chunk_strategy,
      rrfScore: item.rrfScore,
      vectorRank: item.vectorRank,
      lexicalRank: item.lexicalRank,
      vectorScore: item.vectorScore,
      lexicalScore: item.lexicalScore,
      parentChunk: parentContext,
    });
  }

  return finalResults;
}
