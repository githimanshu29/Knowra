// Environment variables for reranking thresholds and external API keys
import { env } from '../../config/env.js';
// HybridSearchResult type from hybrid search engine
import { HybridSearchResult } from './hybridSearch.js';

// Common stopwords excluded from exact word overlap scoring
const RERANK_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'can', 'could', 'would',
  'should', 'will', 'shall', 'may', 'might', 'this', 'that', 'these', 'those', 'our', 'your', 'my',
]);

// TypeScript Concept: Interface
// Represents an individually scored candidate chunk after cross-encoder or fused relevance evaluation
export interface RerankedCandidate {
  id: string;
  tenantId: string;
  documentId: string;
  documentTitle?: string;
  documentFilename?: string;
  versionId: string;
  parentChunkId: string | null;
  chunkIndex: number;
  content: string;
  microContent: string;
  tokenCount: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  headingPath: string | null;
  chunkStrategy: string;
  rrfScore: number;
  rerankScore: number;
  citationTag: string;
}

// TypeScript Concept: Interface
// Represents final compressed context payload ready for injection into LLM prompts
export interface CompressedContext {
  formattedContext: string;
  evidenceChunks: RerankedCandidate[];
  totalTokens: number;
  deduplicatedParentCount: number;
}

// Extracts Unicode letter/number/combining-mark whole-word tokens excluding short noise and English stopwords
// returns: string[]
export function extractUnicodeWords(text: string): string[] {
  if (!text) return [];
  const raw = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!raw) return [];
  return raw.filter((w) => w.length >= 2 && !RERANK_STOPWORDS.has(w));
}

// Deduplicates hybrid search results by macro parentChunkId BEFORE reranking so reranker slots are never wasted
// returns: HybridSearchResult[]
export function deduplicateByParentBeforeRerank(candidates: HybridSearchResult[]): HybridSearchResult[] {
  const seenParents = new Set<string>();
  const deduped: HybridSearchResult[] = [];

  for (const cand of candidates) {
    const dedupeKey = cand.parentChunkId ? `parent:${cand.parentChunkId}` : `chunk:${cand.id}`;
    if (seenParents.has(dedupeKey)) {
      continue;
    }
    seenParents.add(dedupeKey);
    deduped.push(cand);
  }

  return deduped;
}

// Computes exact whole-word lexical precision signal combined with RRF and cosine signal (never substring .includes())
// Preserves semantic RRF ranking order for non-ASCII / paraphrased hits instead of flattening to 0.5
function computeCalibratedRelevanceScore(query: string, candidate: HybridSearchResult): number {
  const queryWords = extractUnicodeWords(query);
  const effectiveContent = candidate.parentChunk ? candidate.parentChunk.content : candidate.content;
  const headingText = candidate.headingPath || candidate.sectionHeading || '';

  // Normalized RRF signal relative to theoretical maximum RRF score at rank 1 in both branches (2 / (60 + 1) ~= 0.03278)
  const rrfNorm = Math.min(1.0, candidate.rrfScore / (2 / (env.RRF_K_CONSTANT + 1)));
  const vectorSignal = typeof candidate.vectorScore === 'number' ? Math.max(0, Math.min(1, candidate.vectorScore)) : rrfNorm;

  if (queryWords.length === 0) {
    return Number((vectorSignal * 0.6 + rrfNorm * 0.4).toFixed(4));
  }

  const docTokenSet = new Set(extractUnicodeWords(`${headingText} ${effectiveContent}`));
  let exactMatches = 0;
  for (const w of queryWords) {
    if (docTokenSet.has(w)) {
      exactMatches++;
    }
  }
  const wordCoverage = exactMatches / queryWords.length;

  // Weight semantic vector + RRF consensus higher than raw lexical overlap so paraphrases keep their rank
  const blended = rrfNorm * 0.5 + vectorSignal * 0.3 + wordCoverage * 0.2;
  return Number(Math.min(1.0, Math.max(0.01, blended)).toFixed(4));
}

// Filters candidates below RELEVANCE_SCORE_THRESHOLD when neither cosine similarity nor lexical match supports relevance
function passesRelevanceGate(candidate: HybridSearchResult, rerankScore: number, usesExternalReranker: boolean): boolean {
  const threshold = env.RELEVANCE_SCORE_THRESHOLD;
  if (usesExternalReranker) {
    return rerankScore >= threshold;
  }

  // If vector similarity is positive or lexical branch matched, enforce calibrated threshold
  const hasLexicalMatch = typeof candidate.lexicalScore === 'number' && candidate.lexicalScore > 0;
  const vectorOk = candidate.vectorScore === null || candidate.vectorScore >= threshold;
  return hasLexicalMatch || (vectorOk && rerankScore >= threshold);
}

// Evaluates candidate chunks using Cohere Rerank v3.5 or RRF-preserving calibrated scorer with threshold gating
// returns: Promise<RerankedCandidate[]>
export async function rerankCandidates(
  query: string,
  candidates: HybridSearchResult[],
  topK: number = env.FINAL_EVIDENCE_K || env.RERANKER_TOP_K
): Promise<RerankedCandidate[]> {
  if (!candidates || candidates.length === 0) return [];

  const dedupedCandidates = deduplicateByParentBeforeRerank(candidates);
  const rerankPool = dedupedCandidates.slice(0, Math.max(topK, env.RERANKER_TOP_K));

  // Cohere Rerank API integration when COHERE_API_KEY is configured
  if (env.COHERE_API_KEY && env.COHERE_API_KEY.trim().length > 0) {
    try {
      const documentsPayload = rerankPool.map((c) => (c.parentChunk ? c.parentChunk.content : c.content));

      const response = await fetch('https://api.cohere.com/v2/rerank', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.COHERE_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'rerank-v3.5',
          query,
          documents: documentsPayload,
          top_n: topK,
        }),
      });

      if (response.ok) {
        const cohereData = (await response.json()) as {
          results: Array<{ index: number; relevance_score: number }>;
        };

        const rerankedList: RerankedCandidate[] = [];
        for (const item of cohereData.results) {
          const candidate = rerankPool[item.index];
          if (!candidate || !passesRelevanceGate(candidate, item.relevance_score, true)) {
            continue;
          }
          const effectiveContent = candidate.parentChunk ? candidate.parentChunk.content : candidate.content;
          const effectiveTokens = candidate.parentChunk ? candidate.parentChunk.tokenCount : candidate.tokenCount;

          rerankedList.push({
            id: candidate.id,
            tenantId: candidate.tenantId,
            documentId: candidate.documentId,
            documentTitle: candidate.documentTitle,
            documentFilename: candidate.documentFilename,
            versionId: candidate.versionId,
            parentChunkId: candidate.parentChunkId,
            chunkIndex: candidate.chunkIndex,
            content: effectiveContent,
            microContent: candidate.content,
            tokenCount: effectiveTokens,
            pageNumber: candidate.pageNumber,
            sectionHeading: candidate.sectionHeading,
            headingPath: candidate.headingPath,
            chunkStrategy: candidate.chunkStrategy,
            rrfScore: candidate.rrfScore,
            rerankScore: item.relevance_score,
            citationTag: `[Evidence ${rerankedList.length + 1} | Section: ${candidate.headingPath ?? 'General'}]`,
          });
        }

        return rerankedList;
      } else {
        console.warn(`Cohere reranking returned non-ok status: ${response.status}. Falling back to calibrated RRF ordering.`);
      }
    } catch (error) {
      console.warn('Cohere rerank failed, falling back to calibrated RRF ordering:', (error as Error).message);
    }
  }

  // Fallback without external cross-encoder: preserve fused RRF consensus + whole-word boost
  const scoredList: RerankedCandidate[] = [];
  for (const c of rerankPool) {
    const score = computeCalibratedRelevanceScore(query, c);
    if (!passesRelevanceGate(c, score, false)) {
      continue;
    }

    const effectiveContent = c.parentChunk ? c.parentChunk.content : c.content;
    const effectiveTokens = c.parentChunk ? c.parentChunk.tokenCount : c.tokenCount;

    scoredList.push({
      id: c.id,
      tenantId: c.tenantId,
      documentId: c.documentId,
      documentTitle: c.documentTitle,
      documentFilename: c.documentFilename,
      versionId: c.versionId,
      parentChunkId: c.parentChunkId,
      chunkIndex: c.chunkIndex,
      content: effectiveContent,
      microContent: c.content,
      tokenCount: effectiveTokens,
      pageNumber: c.pageNumber,
      sectionHeading: c.sectionHeading,
      headingPath: c.headingPath,
      chunkStrategy: c.chunkStrategy,
      rrfScore: c.rrfScore,
      rerankScore: score,
      citationTag: `[Evidence | Section: ${c.headingPath ?? 'General'}]`,
    });
  }

  scoredList.sort((a, b) => {
    if (b.rerankScore !== a.rerankScore) {
      return b.rerankScore - a.rerankScore;
    }
    return b.rrfScore - a.rrfScore;
  });

  const topResults = scoredList.slice(0, topK);
  for (let idx = 0; idx < topResults.length; idx++) {
    topResults[idx].citationTag = `[Evidence ${idx + 1} | Section: ${topResults[idx].headingPath ?? 'General'}]`;
  }

  return topResults;
}

// Deduplicates macro parents and compresses context within maximum token ceiling
// returns: CompressedContext
export function compressAndAssembleContext(
  rerankedChunks: RerankedCandidate[],
  maxTokens: number = env.MAX_CONTEXT_TOKENS
): CompressedContext {
  const seenParentIds = new Set<string>();
  const evidenceChunks: RerankedCandidate[] = [];
  let totalTokens = 0;
  let deduplicatedParentCount = 0;

  for (const chunk of rerankedChunks) {
    if (chunk.parentChunkId) {
      if (seenParentIds.has(chunk.parentChunkId)) {
        deduplicatedParentCount++;
        continue;
      }
      seenParentIds.add(chunk.parentChunkId);
    }

    if (totalTokens + chunk.tokenCount > maxTokens && evidenceChunks.length > 0) {
      break;
    }

    evidenceChunks.push(chunk);
    totalTokens += chunk.tokenCount;
  }

  const contextBlocks = evidenceChunks.map((chunk, idx) => {
    const docName = chunk.documentTitle || chunk.documentFilename || `Document ${chunk.documentId}`;
    const pageTag = chunk.pageNumber ? ` | Page ${chunk.pageNumber}` : '';
    const citation = `[Evidence ${idx + 1}: ${docName} | Section: ${chunk.headingPath ?? 'General'}${pageTag}]`;
    return `${citation}\n${chunk.content}`;
  });

  const formattedContext = contextBlocks.join('\n\n---\n\n');

  return {
    formattedContext,
    evidenceChunks,
    totalTokens,
    deduplicatedParentCount,
  };
}
