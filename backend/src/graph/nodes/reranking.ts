// Knowra agent state type
import { KnowraAgentState } from '../state.js';
// Cross-encoder reranker and context compression functions
import { compressAndAssembleContext, rerankCandidates } from '../../services/retrieval/reranker.js';
// Environment variables
import { env } from '../../config/env.js';

// Node 3: Pre-rerank dedupe, calibrated cross-scoring/Cohere reranking, relevance gating, and context compression
// returns: Promise<Partial<KnowraAgentState>>
export async function rerankingNode(state: KnowraAgentState): Promise<Partial<KnowraAgentState>> {
  if (state.isConversationalOnly || state.retrievedCandidates.length === 0) {
    return {
      rerankedEvidence: [],
      assembledContext: '',
    };
  }

  const startTime = Date.now();
  const effectiveQuery = state.rewrittenQuery || state.query;
  const evidenceLimit = Math.min(env.FINAL_EVIDENCE_K, env.RERANKER_TOP_K);

  const reranked = await rerankCandidates(effectiveQuery, state.retrievedCandidates, evidenceLimit);
  const compressed = compressAndAssembleContext(reranked, env.MAX_CONTEXT_TOKENS);

  const durationMs = Date.now() - startTime;

  return {
    rerankedEvidence: compressed.evidenceChunks,
    assembledContext: compressed.formattedContext,
    executionMetrics: {
      ...state.executionMetrics,
      rerankerDurationMs: durationMs,
    },
  };
}
