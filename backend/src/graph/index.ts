// LangChain Core message type
import { BaseMessage } from '@langchain/core/messages';
// LangGraph StateGraph, START, END, and Annotation helpers
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
// State definition and interfaces
import { CitationItem, KnowraAgentState } from './state.js';
// HybridSearchResult and RerankedCandidate types
import { HybridSearchResult } from '../services/retrieval/hybridSearch.js';
import { RerankedCandidate } from '../services/retrieval/reranker.js';
// Graph node executors
import { queryAnalysisNode } from './nodes/queryAnalysis.js';
import { retrievalNode } from './nodes/retrieval.js';
import { rerankingNode } from './nodes/reranking.js';
import { generationNode } from './nodes/generation.js';
import { citationVerificationNode } from './nodes/citationVerification.js';

// TypeScript Concept: LangGraph Annotation Definition
// Defines state channels, reducers, and default value factories for the agent workflow
export const AgentStateAnnotation = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  query: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  rewrittenQuery: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  tenantId: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  userId: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  roleIds: Annotation<string[] | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  documentId: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  isSuperAdmin: Annotation<boolean | undefined>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  isConversationalOnly: Annotation<boolean | undefined>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  isSecurityFlagged: Annotation<boolean | undefined>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  securityViolationReason: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  piiEntitiesDetected: Annotation<any[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  retrievalAttempts: Annotation<number | undefined>({
    reducer: (_, update) => update,
    default: () => 0,
  }),
  generationAttempts: Annotation<number | undefined>({
    reducer: (_, update) => update,
    default: () => 0,
  }),
  correctiveFeedback: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  retrievedCandidates: Annotation<HybridSearchResult[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  rerankedEvidence: Annotation<RerankedCandidate[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  assembledContext: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  generatedAnswer: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  citations: Annotation<CitationItem[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  groundingScore: Annotation<number | undefined>({
    reducer: (_, update) => update,
    default: () => 1.0,
  }),
  abstentionFlag: Annotation<boolean>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  abstentionReason: Annotation<string | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  streamTokenCallback: Annotation<((token: string) => void) | undefined>({
    reducer: (_, update) => update,
    default: () => undefined,
  }),
  executionMetrics: Annotation<Record<string, number | string | boolean | undefined>>({
    reducer: (current, update) => ({ ...current, ...update }),
    default: () => ({}),
  }),
});

// Conditional routing after queryAnalysis: halt security violations, bypass retrieval for greetings, or search
function routeAfterQueryAnalysis(state: typeof AgentStateAnnotation.State): string {
  if (state.isSecurityFlagged) {
    return 'securityHalt';
  }
  if (state.isConversationalOnly) {
    return 'generationNode';
  }
  return 'retrievalNode';
}

// Corrective retrieval edge: retries retrieval once with broadened query if 0 qualifying evidence returned on rewrite
function routeAfterReranking(state: typeof AgentStateAnnotation.State): string {
  const noEvidence = state.rerankedEvidence.length === 0;
  const attempts = state.retrievalAttempts ?? 0;
  const hasGreetingPrefixOrRewrite =
    /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening)|please|can\s+you|could\s+you)\b/i.test(
      state.query || ''
    );

  if (
    !state.isConversationalOnly &&
    noEvidence &&
    attempts === 1 &&
    hasGreetingPrefixOrRewrite
  ) {
    return 'retrievalNode';
  }
  return 'generationNode';
}

// Corrective verification edge: regenerates once in non-streaming mode when grounding falls below 0.6
function routeAfterVerification(state: typeof AgentStateAnnotation.State): string {
  if (
    !state.streamTokenCallback &&
    !state.isConversationalOnly &&
    !state.isSecurityFlagged &&
    !state.abstentionFlag &&
    state.rerankedEvidence.length > 0 &&
    (state.groundingScore ?? 1.0) < 0.6 &&
    (state.generationAttempts ?? 0) < 2 &&
    state.correctiveFeedback
  ) {
    return 'generationNode';
  }
  return 'complete';
}

// Builds and compiles the stateful LangGraph orchestrator with bounded corrective self-check loops
// returns: Compiled StateGraph
export function buildKnowraAgent() {
  const workflow = new StateGraph(AgentStateAnnotation)
    .addNode('queryAnalysisNode', queryAnalysisNode)
    .addNode('retrievalNode', retrievalNode)
    .addNode('rerankingNode', rerankingNode)
    .addNode('generationNode', generationNode)
    .addNode('citationVerificationNode', citationVerificationNode)
    .addEdge(START, 'queryAnalysisNode')
    .addConditionalEdges('queryAnalysisNode', routeAfterQueryAnalysis, {
      securityHalt: END,
      generationNode: 'generationNode',
      retrievalNode: 'retrievalNode',
    })
    .addEdge('retrievalNode', 'rerankingNode')
    .addConditionalEdges('rerankingNode', routeAfterReranking, {
      retrievalNode: 'retrievalNode',
      generationNode: 'generationNode',
    })
    .addEdge('generationNode', 'citationVerificationNode')
    .addConditionalEdges('citationVerificationNode', routeAfterVerification, {
      generationNode: 'generationNode',
      complete: END,
    });

  return workflow.compile();
}

// Pre-compiled singleton instance of the Knowra Agent
export const knowraAgent = buildKnowraAgent();

// Primary entry point for invoking the Knowra agent
// returns: Promise<KnowraAgentState>
export async function executeKnowraQuery(
  query: string,
  tenantId: string,
  options: {
    userId?: string;
    roleIds?: string[];
    isSuperAdmin?: boolean;
    documentId?: string;
    messages?: BaseMessage[];
    streamTokenCallback?: (token: string) => void;
  } = {}
): Promise<KnowraAgentState> {
  const totalStartTime = Date.now();

  const initialState = {
    messages: options.messages || [],
    query,
    rewrittenQuery: query,
    tenantId,
    userId: options.userId,
    roleIds: options.roleIds,
    isSuperAdmin: options.isSuperAdmin || false,
    documentId: options.documentId,
    isConversationalOnly: false,
    isSecurityFlagged: false,
    securityViolationReason: undefined,
    piiEntitiesDetected: [],
    retrievalAttempts: 0,
    generationAttempts: 0,
    correctiveFeedback: undefined,
    retrievedCandidates: [],
    rerankedEvidence: [],
    assembledContext: '',
    generatedAnswer: '',
    citations: [],
    groundingScore: 1.0,
    abstentionFlag: false,
    streamTokenCallback: options.streamTokenCallback,
    executionMetrics: {},
  };

  const finalState = (await knowraAgent.invoke(initialState)) as KnowraAgentState;

  finalState.executionMetrics.totalDurationMs = Date.now() - totalStartTime;

  return finalState;
}
