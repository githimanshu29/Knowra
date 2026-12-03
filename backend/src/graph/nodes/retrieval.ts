// Knowra agent state type
import { KnowraAgentState } from '../state.js';
// Hybrid search engine function
import { hybridSearch } from '../../services/retrieval/hybridSearch.js';
// Environment variables
import { env } from '../../config/env.js';

// Strips leading conversational filler phrases for cleaner retry retrieval when first pass yields zero hits
function buildBroadenedRetryQuery(query: string): string {
  const withoutGreeting = query
    .replace(/^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening)|please|can\s+you|could\s+you|tell\s+me)\b[,:\s]*/gi, '')
    .trim();
  return withoutGreeting.length >= 3 ? withoutGreeting : query;
}

// Node 2: Retrieves candidate chunks across dense vector and sparse lexical branches
// returns: Promise<Partial<KnowraAgentState>>
export async function retrievalNode(state: KnowraAgentState): Promise<Partial<KnowraAgentState>> {
  if (state.isConversationalOnly) {
    return { retrievedCandidates: [] };
  }

  const startTime = Date.now();
  const attempt = (state.retrievalAttempts ?? 0) + 1;
  const baseQuery = state.rewrittenQuery || state.query;
  const searchQuery = attempt > 1 ? buildBroadenedRetryQuery(baseQuery) : baseQuery;

  const candidates = await hybridSearch({
    query: searchQuery,
    tenantId: state.tenantId,
    userId: state.userId,
    roleIds: state.roleIds,
    isSuperAdmin: state.isSuperAdmin,
    documentId: state.documentId,
    limit: attempt > 1 ? Math.max(env.VECTOR_CANDIDATE_K, 30) : env.VECTOR_CANDIDATE_K,
  });

  const durationMs = Date.now() - startTime;

  return {
    retrievedCandidates: candidates,
    retrievalAttempts: attempt,
    executionMetrics: {
      ...state.executionMetrics,
      retrievalDurationMs: (state.executionMetrics?.retrievalDurationMs || 0) + durationMs,
    },
  };
}
