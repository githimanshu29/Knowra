// Knowra agent state type
import { KnowraAgentState } from '../state.js';
// Security guardrails service for prompt injection scanning and PII redaction
import { evaluateInputGuardrails } from '../../services/security/guardrails.js';

// Strict full-message patterns: only treat input as conversational when no factual question follows
const STANDALONE_CONVERSATIONAL_PATTERNS = [
  /^(?:hi+|hello+|hey+|howdy|good\s+(?:morning|afternoon|evening))(?:\s+(?:there|team|all|everyone|folks|knowra))?(?:\s*[!.,?]+)?$/i,
  /^(?:hi+|hello+|hey+)[,!.\s]+how\s+(?:are\s+you|r\s+u|is\s+it\s+going)(?:\s+today)?\s*[!?.]*$/i,
  /^how\s+are\s+you(?:\s+doing)?(?:\s+today)?\s*[!?.]*$/i,
  /^who\s+are\s+you(?:\s*\?)*$/i,
  /^what\s+can\s+you\s+do(?:\s*\?)*$/i,
  /^(?:thanks|thank\s+you|thx|cheers|bye|goodbye)(?:\s+(?:very\s+much|so\s+much|a\s+lot|team|knowra))?(?:\s*[!.,]*)$/i,
];

const FOLLOWUP_ANAPHORA_REGEX =
  /\b(?:it|its|they|them|their|this|that|those|these|same|above)\b|^(?:and|what\s+about|how\s+about|also)\b/i;

// Evaluates whether a sanitized user query is pure small-talk with zero document retrieval intent
// returns: boolean
export function isStandaloneConversationalQuery(query: string): boolean {
  const trimmed = (query || '').trim();
  if (!trimmed) return false;
  return STANDALONE_CONVERSATIONAL_PATTERNS.some((pattern) => pattern.test(trimmed));
}

// Rewrites short or pronoun-dependent follow-up questions with recent user topic context from history
// returns: string
export function condenseFollowUpQuery(query: string, messages: KnowraAgentState['messages']): string {
  const trimmed = (query || '').trim();
  if (!trimmed || !messages || messages.length === 0) {
    return trimmed;
  }

  const wordCount = trimmed.split(/\s+/).length;
  const needsContext = wordCount <= 9 || FOLLOWUP_ANAPHORA_REGEX.test(trimmed);
  if (!needsContext) {
    return trimmed;
  }

  // Locate most recent human message in prior conversation turns
  let lastHumanQuery = '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const roleStr = typeof m.getType === 'function' ? m.getType() : 'user';
    if (roleStr === 'human' || roleStr === 'user') {
      const content = typeof m.content === 'string' ? m.content.trim() : '';
      if (content.length > 0 && content.toLowerCase() !== trimmed.toLowerCase()) {
        lastHumanQuery = content;
        break;
      }
    }
  }

  if (!lastHumanQuery) {
    return trimmed;
  }

  const topicKeywords = lastHumanQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 6)
    .join(' ');

  if (!topicKeywords) {
    return trimmed;
  }

  return `${trimmed} (${topicKeywords})`;
}

// Node 1: Executes input security guardrails, PII redaction, conversational routing, and follow-up condensation
// returns: Promise<Partial<KnowraAgentState>>
export async function queryAnalysisNode(state: KnowraAgentState): Promise<Partial<KnowraAgentState>> {
  // 1. Execute enterprise input guardrail scanner
  const guardrailResult = evaluateInputGuardrails(state.query);

  // If prompt injection or jailbreak payload detected, halt execution immediately
  if (!guardrailResult.allowed) {
    const violationReason = guardrailResult.injectionCheck.reason || 'Prompt injection attack detected';
    const blockedMessage = `Security Alert: Your query has been flagged by enterprise input guardrails (${violationReason}). Request blocked.`;
    if (state.streamTokenCallback) {
      state.streamTokenCallback(blockedMessage);
    }
    return {
      isSecurityFlagged: true,
      securityViolationReason: violationReason,
      abstentionFlag: true,
      groundingScore: 0.0,
      generatedAnswer: blockedMessage,
      citations: [],
    };
  }

  // 2. Use sanitized query with sensitive PII masked
  const sanitizedQuery = guardrailResult.sanitizedQuery;

  // 3. Only route as conversational when the entire message is standalone small-talk
  const isConversational = isStandaloneConversationalQuery(sanitizedQuery);

  // 4. Condense follow-up questions with recent conversation topic keywords for accurate retrieval
  const rewrittenQuery = isConversational
    ? sanitizedQuery
    : condenseFollowUpQuery(sanitizedQuery, state.messages);

  return {
    query: sanitizedQuery,
    rewrittenQuery,
    isSecurityFlagged: false,
    isConversationalOnly: isConversational,
    piiEntitiesDetected: guardrailResult.piiCheck.entities,
  };
}
