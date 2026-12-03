// Citation item interface and agent state type
import { CitationItem, KnowraAgentState } from '../state.js';

const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
  hundred: '100',
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'not',
  'this', 'that', 'these', 'those', 'their', 'our', 'your', 'its', 'they', 'them', 'who', 'which',
  'he', 'him', 'his', 'she', 'her', 'it', 'per', 'upon', 'into', 'from', 'each', 'only', 'also',
  'when', 'where', 'while', 'such', 'than', 'off', 'out', 'again', 'both',
  // Common Hindi postpositions, conjunctions, and copulas so Devanagari content words determine overlap
  'और', 'है', 'हैं', 'था', 'थी', 'थे', 'से', 'को', 'का', 'की', 'के', 'में', 'पर', 'ने', 'हो',
  'करना', 'करने', 'किया', 'जाता', 'पहले', 'बाद', 'तथा', 'या',
]);

// Canonical unit and ordinal expansions so paraphrases match shorthand table/telemetry labels
const TOKEN_ABBREVIATIONS: Record<string, string> = {
  '1st': 'first',
  '2nd': 'second',
  '3rd': 'third',
  inn: 'inning',
  innings: 'inning',
  deg: 'degree',
  degrees: 'degree',
  kph: 'kmh',
  kmh: 'kmh',
  meters: 'm',
  metres: 'm',
  runs: 'run',
  scored: 'score',
  recorded: 'record',
  yrs: 'year',
  years: 'year',
};

// High-risk absolute quantifiers or gratuitous benefits often injected by LLM hallucinations
const EXTREME_QUANTIFIERS = new Set([
  'unlimited', 'infinite', 'free', 'always', 'never', 'guaranteed', 'forever',
  'every', 'everyone', 'everything', 'mandatory', 'compulsory', 'zero', 'complimentary',
]);

// Strips [Evidence ...] brackets safely when scoring factual claim words/numbers
function stripEvidenceBrackets(text: string): string {
  return text.replace(/\[Evidence[^\]]*\]/gi, '');
}

// Extracts ALL cited evidence 1-based indices from brackets like "[Evidence 1]" or "[Evidence 1, Evidence 2]"
// returns: number[]
export function extractEvidenceIndices(sentence: string): number[] {
  const bracketRegex = /\[Evidence([^\]]*)\]/gi;
  const indices = new Set<number>();
  let bracketMatch: RegExpExecArray | null;

  while ((bracketMatch = bracketRegex.exec(sentence)) !== null) {
    // Discard optional "| Section: 4.2" metadata before scanning numeric citation IDs
    const head = bracketMatch[1].split('|')[0];
    const numMatches = head.match(/\d+/g) || [];
    for (const rawNum of numMatches) {
      const idx = parseInt(rawNum, 10);
      if (!isNaN(idx) && idx > 0) {
        indices.add(idx);
      }
    }
  }

  return Array.from(indices);
}

// Extracts normalized number strings handling commas ($1,500 -> 1500), underscore IDs (T20WC_2022), and cardinal words
// returns: Set<string>
function extractNormalizedNumbers(text: string): Set<string> {
  const result = new Set<string>();
  const lower = text.toLowerCase();

  // Numeric digits including optional comma separators, decimals, percentages, and underscore-delimited IDs
  const numericMatches = lower.match(/(?<![a-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?%?(?![a-z0-9])/g) || [];
  for (const m of numericMatches) {
    const normalized = m.replace(/,/g, '').trim();
    result.add(normalized);
    if (normalized.endsWith('%')) {
      result.add(normalized.slice(0, -1));
    }
  }

  // English cardinal number words ("three", "twenty", "zero")
  const words = lower.match(/\b[a-z]+\b/g) || [];
  for (const w of words) {
    if (NUMBER_WORDS[w] !== undefined) {
      result.add(NUMBER_WORDS[w]);
    }
  }

  return result;
}

// Light morphological normalization for comparing claim nouns/verbs cleanly
function stemWord(word: string): string {
  if (/[\u0900-\u097F]/.test(word) && word.length > 3) {
    // Light Devanagari verb-inflection trim (-ने / -ना / -ें -> root)
    return word.replace(/(?:\u0928\u0947|\u0928\u093e|\u0947\u0902)$/u, '');
  }
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 3 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function extractSubstantiveTokens(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  return words
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w) && NUMBER_WORDS[w] === undefined && !/^\d+$/.test(w))
    .map((w) => TOKEN_ABBREVIATIONS[w] || stemWord(w));
}

const EXPLICIT_NEGATION_REGEX = /\b(?:never|not|did\s+not|didn't|no|neither|without|none)\b/i;
const ABSTENTION_CLAUSE_REGEX =
  /(?:does not contain|cannot find sufficient evidence|insufficient evidence|not present in the document|not disclosed|no .* exists in)/i;

// Verifies whether numbers, extreme quantifiers, clauses, and core concepts in a claim are attested in chunkContent
// returns: boolean
export function verifyClaimGroundedness(
  claim: string,
  chunkContent: string,
  userQuery?: string
): boolean {
  if (!claim || !chunkContent) return false;

  const cleanClaim = claim.trim();
  const cleanChunk = chunkContent.trim();
  const claimWithoutTags = stripEvidenceBrackets(cleanClaim).trim();
  if (!claimWithoutTags) return false;

  // 1. Strict Normalized Numerical Entailment (supports digits + English cardinal words + negated query-echoed numbers)
  const claimNumbers = extractNormalizedNumbers(claimWithoutTags);
  if (claimNumbers.size > 0) {
    const chunkNumbers = extractNormalizedNumbers(cleanChunk);
    const hasNegation = EXPLICIT_NEGATION_REGEX.test(claimWithoutTags);
    const queryNumbers = hasNegation && userQuery ? extractNormalizedNumbers(userQuery) : new Set<string>();

    for (const num of claimNumbers) {
      if (!chunkNumbers.has(num) && !(hasNegation && queryNumbers.has(num))) {
        return false;
      }
    }
  }

  // Build normalized stem set & raw token set from evidence chunk
  const rawChunkWords = new Set((cleanChunk.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || []));
  const stemmedChunkTokens = new Set(extractSubstantiveTokens(cleanChunk));

  // 2. Reject unattested extreme quantifiers/promises ("unlimited", "free", "always", etc.)
  const rawClaimWords = claimWithoutTags.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  for (const rawWord of rawClaimWords) {
    if (EXTREME_QUANTIFIERS.has(rawWord) && !rawChunkWords.has(rawWord) && !stemmedChunkTokens.has(stemWord(rawWord))) {
      return false;
    }
  }

  // 3. Clause-level verification prevents tacking a fabricated clause onto a valid fact
  const clauses = claimWithoutTags
    .split(/(?:;\s+|,\s+(?:and|while|but|plus)\s+|\s+as\s+well\s+as\s+|\s+and\s+)/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  if (clauses.length > 1) {
    for (const clause of clauses) {
      if (ABSTENTION_CLAUSE_REGEX.test(clause)) continue;
      const clauseTokens = extractSubstantiveTokens(clause);
      if (clauseTokens.length < 2) continue;
      let clauseHits = 0;
      for (const ct of clauseTokens) {
        if (stemmedChunkTokens.has(ct) || rawChunkWords.has(ct)) {
          clauseHits++;
        }
      }
      if (clauseHits / clauseTokens.length < 0.45) {
        return false;
      }
    }
  }

  // 4. Overall non-stopword semantic alignment threshold (>= 55%) excluding leading abstention disclosure clause
  const effectiveClaimForOverlap =
    clauses.length > 1 ? clauses.filter((c) => !ABSTENTION_CLAUSE_REGEX.test(c)).join(' ') || claimWithoutTags : claimWithoutTags;
  const claimTokens = extractSubstantiveTokens(effectiveClaimForOverlap);
  if (claimTokens.length === 0) {
    return claimNumbers.size > 0;
  }

  let matchedCount = 0;
  for (const token of claimTokens) {
    if (stemmedChunkTokens.has(token) || rawChunkWords.has(token)) {
      matchedCount++;
    }
  }

  return matchedCount / claimTokens.length >= 0.55;
}

// Splits generated prose and markdown bullets cleanly without merging separate lines without periods
function splitResponseUnits(answer: string): string[] {
  const lines = answer.split(/\r?\n+/);
  const units: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed === '---') continue;
    const cleanedLine = trimmed.replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/, '').trim();
    if (!cleanedLine) continue;

    const sentences = cleanedLine
      .split(/(?<=[.?!।])\s+/u)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    units.push(...sentences);
  }

  return units;
}

// Removes invalid/unverified [Evidence N] markers cleanly inside bracket tokens only (never touching prose numbers like 3.3.9 or newlines)
function stripInvalidTagFromAnswer(text: string, invalidIndex: number): string {
  return text
    .replace(/\[Evidence[^\]]*\]/gi, (bracket) => {
      const head = bracket.slice(1, -1).split('|')[0];
      const remaining = (head.match(/\d+/g) || [])
        .map((n) => parseInt(n, 10))
        .filter((n) => !isNaN(n) && n > 0 && n !== invalidIndex);
      if (remaining.length === 0) return '';
      return remaining.map((n) => `[Evidence ${n}]`).join('');
    })
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,;?!])/g, '$1')
    .trim();
}

// Node 5: Verifies every cited & uncited factual claim against evidence chunks and computes grounding score
// returns: Promise<Partial<KnowraAgentState>>
export async function citationVerificationNode(state: KnowraAgentState): Promise<Partial<KnowraAgentState>> {
  const startTime = Date.now();
  let workingAnswer = state.generatedAnswer || '';
  const evidenceList = state.rerankedEvidence || [];

  const abstentionKeywords = [
    'cannot find sufficient evidence',
    'insufficient evidence',
    'no relevant information found',
    'does not contain sufficient information',
    'does not contain information about',
    'does not detail',
    'does not specify',
    'beyond stating',
    'not detailed in',
    'not present in the document',
    'not disclosed in',
    'pending verification',
    'cannot provide',
    'completely absent',
    'completely missing',
    'absent and unrecorded',
  ];

  // Evaluate cited sentences first so partial answers noting one gap while grounding another are preserved
  const units = splitResponseUnits(workingAnswer);
  const verifiedCitations: CitationItem[] = [];
  const invalidTagIndices = new Set<number>();

  let totalCitedClaims = 0;
  let entailedClaimsCount = 0;
  let uncitedFactualSentences = 0;

  for (const unit of units) {
    const referencedIndices = extractEvidenceIndices(unit);
    const unitHasAbstention = abstentionKeywords.some((p) => unit.toLowerCase().includes(p));

    if (referencedIndices.length > 0) {
      totalCitedClaims += referencedIndices.length;

      for (const indexNum of referencedIndices) {
        const chunkIndex = indexNum - 1;
        if (chunkIndex >= 0 && chunkIndex < evidenceList.length) {
          const chunk = evidenceList[chunkIndex];
          const isGrounded = verifyClaimGroundedness(unit, chunk.content, state.query);

          if (isGrounded) {
            entailedClaimsCount++;
            const alreadyExists = verifiedCitations.some(
              (c) => c.citationTag === `[Evidence ${indexNum}]` && c.documentId === chunk.documentId
            );
            if (!alreadyExists) {
              verifiedCitations.push({
                citationTag: `[Evidence ${indexNum}]`,
                chunkId: chunk.id,
                documentId: chunk.documentId,
                documentTitle:
                  chunk.documentTitle || chunk.documentFilename || chunk.sectionHeading || 'Knowledge Document',
                pageNumber: chunk.pageNumber,
                sectionHeading: chunk.sectionHeading,
                headingPath: chunk.headingPath,
                snippet: chunk.content.slice(0, 300).replace(/\n/g, ' '),
                sourceSnippet: chunk.content,
                claim: unit,
                isEntailed: true,
                relevanceScore: chunk.rerankScore,
              });
            }
          } else {
            invalidTagIndices.add(indexNum);
          }
        } else {
          invalidTagIndices.add(indexNum);
        }
      }
    } else if (!state.isConversationalOnly && evidenceList.length > 0 && !unitHasAbstention) {
      // Substantive uncited declarative claim (ignores short intro headings ending with ':')
      const substantiveTokens = extractSubstantiveTokens(unit);
      if (!unit.endsWith(':') && substantiveTokens.length >= 4) {
        uncitedFactualSentences++;
      }
    }
  }

  // Only treat overall answer as abstention when flagged or no verified citations exist alongside abstention wording
  const answerContainsAbstention = abstentionKeywords.some((phrase) =>
    workingAnswer.toLowerCase().includes(phrase)
  );
  const isAbstaining =
    Boolean(state.abstentionFlag) || (answerContainsAbstention && verifiedCitations.length === 0);

  if (isAbstaining) {
    return {
      abstentionFlag: true,
      citations: [],
      groundingScore: 0.0,
      executionMetrics: {
        ...state.executionMetrics,
        verificationDurationMs: Date.now() - startTime,
      },
    };
  }

  // Scrub invalid/ungrounded [Evidence X] tags from answer so UI never displays orphaned citations
  for (const invalidIdx of invalidTagIndices) {
    const stillValidElsewhere = verifiedCitations.some(
      (c) => c.citationTag === `[Evidence ${invalidIdx}]`
    );
    if (!stillValidElsewhere) {
      workingAnswer = stripInvalidTagFromAnswer(workingAnswer, invalidIdx);
    }
  }

  // Penalize both invalid citations and uncited factual assertions
  const totalEvaluatedClaims = totalCitedClaims + uncitedFactualSentences;
  let groundingScore = 1.0;
  if (totalEvaluatedClaims > 0) {
    groundingScore = Number((entailedClaimsCount / totalEvaluatedClaims).toFixed(2));
  } else if (!state.isConversationalOnly && evidenceList.length > 0) {
    groundingScore = 0.0;
  }

  return {
    generatedAnswer: workingAnswer,
    abstentionFlag: isAbstaining,
    citations: verifiedCitations,
    groundingScore,
    correctiveFeedback:
      groundingScore < 0.6 && evidenceList.length > 0
        ? 'Previous draft contained ungrounded or uncited claims. Answer strictly from <enterprise_evidence_untrusted> with valid [Evidence N] tags for every factual sentence, or abstain verbatim.'
        : undefined,
    executionMetrics: {
      ...state.executionMetrics,
      verificationDurationMs: Date.now() - startTime,
    },
  };
}
