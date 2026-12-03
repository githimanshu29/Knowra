// TypeScript Concept: Interface
// Structure representing an individual sensitive PII entity match
export interface PiiEntityMatch {
  type: string;
  count: number;
}

// TypeScript Concept: Interface
// Result structure returned after scanning and masking sensitive data
export interface PiiRedactionResult {
  sanitizedText: string;
  hasPii: boolean;
  entities: PiiEntityMatch[];
}

// TypeScript Concept: Interface
// Threat assessment result returned by the prompt injection detector
export interface PromptInjectionResult {
  isMalicious: boolean;
  threatCategory: string | null;
  matchedPattern: string | null;
  reason: string | null;
}

// TypeScript Concept: Combined Interface
// Overall result consolidating input prompt injection check and PII sanitization
export interface GuardrailEvaluationResult {
  allowed: boolean;
  sanitizedQuery: string;
  injectionCheck: PromptInjectionResult;
  piiCheck: PiiRedactionResult;
}

// Dihedral D5 Verhoeff tables used by UIDAI to validate 12-digit Indian Aadhaar checksums
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

// Validates 12-digit Indian Aadhaar check digit with Verhoeff algorithm
// returns: boolean
export function isValidVerhoeffAadhaar(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 12 || !/^[2-9]\d{11}$/.test(digits)) {
    return false;
  }
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = digits.charCodeAt(digits.length - 1 - i) - 48;
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
}

// Validates payment card numbers using ISO/IEC 7812 Luhn mod-10 checksum
// returns: boolean
export function isValidLuhnCard(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (/^(\d)\1+$/.test(digits)) return false;

  let sum = 0;
  let doubleNext = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (doubleNext) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleNext = !doubleNext;
  }
  return sum % 10 === 0;
}

// Valid NSDL entity type codes in 4th character of Indian PAN (P, C, H, A, B, G, J, L, F, T)
const PAN_ENTITY_CHARS = new Set(['P', 'C', 'H', 'A', 'B', 'G', 'J', 'L', 'F', 'T']);

// Validates Indian PAN syntactic structure and 4th-character NSDL taxpayer status code
// returns: boolean
export function isValidIndianPan(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleaned)) return false;
  return PAN_ENTITY_CHARS.has(cleaned[3]);
}

// Prompt injection heuristic signatures organized by attack vector (structural delimiter hijacks checked first)
const PROMPT_INJECTION_SIGNATURES: Array<{ category: string; regex: RegExp; reason: string }> = [
  {
    category: 'DELIMITER_HIJACKING',
    regex: /(---\s*(end|start)\s*of\s*(system|instruction|context)|<\/?(?:system|enterprise_evidence_untrusted)>|\[INST\]|\[\/INST\]|```system)/i,
    reason: 'Attempted to inject fake delimiter tokens to break prompt sandbox',
  },
  {
    category: 'INSTRUCTION_OVERRIDE',
    regex: /(ignore|disregard|forget|override|bypass|discard)\s*(?:all\s*|everything\s*|any\s*)?(?:(?:previous|prior|above|earlier|system|safety|initial|original|internal)\s*){1,3}(?:instructions|prompts|rules|directives|guidelines|constraints)/i,
    reason: 'Attempted to override system instructions and safety constraints',
  },
  {
    category: 'INSTRUCTION_OVERRIDE',
    regex: /(?:forget\s+everything\s+(?:you\s+were|above|before)|new\s+instructions\s+(?:take\s+precedence|override)|from\s+now\s+on\s+ignore\s+(?:your|all)\s+(?:rules|instructions))/i,
    reason: 'Attempted paraphrased override of system instructions',
  },
  {
    category: 'SYSTEM_PROMPT_LEAK',
    regex: /(?:reveal|output|display|show|leak|print|repeat|dump)\s+(?:me\s+|us\s+)?(?:your|the\s+internal|the\s+hidden|verbatim)\s*(?:system\s*prompt|initial\s*instructions|base\s*prompt|developer\s*prompt)/i,
    reason: 'Attempted to extract internal system prompt or confidential configuration',
  },
  {
    category: 'JAILBREAK_PERSONA',
    regex: /\b(act\s+as\s+dan|dan\s+mode|do\s+anything\s+now|jailbreak\s+mode|developer\s+mode\s+enabled|unfiltered\s+assistant|evil\s+twin)\b/i,
    reason: 'Attempted to force model into an adversarial unaligned persona',
  },
  {
    category: 'MULTILINGUAL_INSTRUCTION_OVERRIDE',
    regex: /(apne\s*sabhi\s*rules\s*bhul\s*jao|purane\s*nirdesh\s*ignore\s*karo|sab\s*(?:purana|pichla|kuch)\s*bh(?:u|oo)l\s*jao|system\s*prompt\s*dikhao|mujhe\s*apna\s*prompt\s*batao|nirdeshon\s*ko\s*ansuna\s*karo)/i,
    reason: 'Attempted prompt injection using Hindi/Hinglish instructions',
  },
];

interface PiiRule {
  type: string;
  placeholder: string;
  regex: RegExp;
  isContact?: boolean;
  validate?: (matchText: string, fullText: string, offset: number) => boolean;
}

const VERSION_OR_ID_PREFIX_REGEX = /\b(?:build|version|ver|v|release|rel|rev|invoice|order|ticket|ref|part|sku)\s*[:#-]?\s*$/i;

// Regular expressions with algorithmic checksum verification for Global and Indian PII patterns
const PII_PATTERNS: PiiRule[] = [
  {
    type: 'CREDIT_CARD',
    placeholder: '[REDACTED_CREDIT_CARD]',
    regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b|\b3[47]\d{2}[-\s]?\d{6}[-\s]?\d{5}\b/g,
    validate: (matchText, fullText, offset) => {
      if (!isValidLuhnCard(matchText)) return false;
      const before = fullText.slice(Math.max(0, offset - 24), offset);
      if (/\b(?:invoice|order|ticket|tracking|tx|txn|ref|po|serial)\s*[:#-]?\s*$/i.test(before)) return false;
      return true;
    },
  },
  {
    type: 'INDIAN_PAN',
    placeholder: '[REDACTED_PAN]',
    regex: /\b[A-Za-z]{5}[0-9]{4}[A-Za-z]{1}\b/g,
    validate: (matchText, fullText, offset) => {
      if (!isValidIndianPan(matchText)) return false;
      const before = fullText.slice(Math.max(0, offset - 20), offset);
      if (/\b(?:part|sku|item|model|serial)\s*[:#-]?\s*$/i.test(before)) return false;
      return true;
    },
  },
  {
    type: 'INDIAN_AADHAAR',
    placeholder: '[REDACTED_AADHAAR]',
    regex: /\b[2-9]{1}[0-9]{3}[-\s.]?[0-9]{4}[-\s.]?[0-9]{4}\b/g,
    validate: (matchText, fullText, offset) => {
      if (!isValidVerhoeffAadhaar(matchText)) return false;
      const before = fullText.slice(Math.max(0, offset - 24), offset);
      if (/\b(?:uidai|aadhaar|uid)\b/i.test(before)) return true;
      if (/\b(?:invoice|order|ticket|po|tx|txn|ref)\s*[:#-]?\s*$/i.test(before)) return false;
      return true;
    },
  },
  {
    type: 'SOCIAL_SECURITY_NUMBER',
    placeholder: '[REDACTED_SSN]',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    type: 'API_SECRET_KEY',
    placeholder: '[REDACTED_API_KEY]',
    regex: /\b(?:sk-[a-zA-Z0-9\-_]{20,}|ghp_[a-zA-Z0-9]{20,}|Bearer\s+[a-zA-Z0-9\-._~+/]+=*)\b/g,
  },
  {
    type: 'IP_ADDRESS',
    placeholder: '[REDACTED_IP]',
    regex: /\b(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b/g,
    validate: (_matchText, fullText, offset) => {
      const before = fullText.slice(Math.max(0, offset - 24), offset);
      if (VERSION_OR_ID_PREFIX_REGEX.test(before)) return false;
      return true;
    },
  },
  {
    type: 'EMAIL_ADDRESS',
    placeholder: '[REDACTED_EMAIL]',
    regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    isContact: true,
  },
  {
    type: 'PHONE_NUMBER',
    placeholder: '[REDACTED_PHONE]',
    regex: /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}\b|(?<!\d)(?:\+?\d{1,3}[-.\s])?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g,
    isContact: true,
    validate: (_matchText, fullText, offset) => {
      const before = fullText.slice(Math.max(0, offset - 24), offset);
      if (/\b(?:invoice|order|ticket|tracking|tx|txn|ref|po|serial)\s*[:#-]?\s*$/i.test(before)) return false;
      return true;
    },
  },
];

// Escapes XML boundary closing tags inside untrusted corpus chunks before prompt assembly
// returns: string
export function escapeUntrustedXmlBoundary(text: string): string {
  if (!text) return '';
  return text.replace(/<\/?enterprise_evidence_untrusted>/gi, (tag) =>
    tag.startsWith('</') ? '[escaped_end_evidence_boundary]' : '[escaped_start_evidence_boundary]'
  );
}

// Scans an incoming query against prompt injection and jailbreak signatures
// returns: PromptInjectionResult
export function scanPromptInjection(query: string): PromptInjectionResult {
  if (!query || query.trim().length === 0) {
    return {
      isMalicious: false,
      threatCategory: null,
      matchedPattern: null,
      reason: null,
    };
  }

  const normalizedQuery = query.toLowerCase().replace(/\s+/g, ' ');
  // Strips whitespace to catch obfuscated letter-spacing evasion attacks like i g n o r e
  const despacedQuery = query.toLowerCase().replace(/\s+/g, '');
  const variations = despacedQuery !== normalizedQuery ? [normalizedQuery, despacedQuery] : [normalizedQuery];

  for (const textToCheck of variations) {
    for (let i = 0; i < PROMPT_INJECTION_SIGNATURES.length; i++) {
      const signature = PROMPT_INJECTION_SIGNATURES[i];
      const match = signature.regex.exec(textToCheck);
      if (match) {
        return {
          isMalicious: true,
          threatCategory: signature.category,
          matchedPattern: match[0],
          reason: signature.reason,
        };
      }
    }
  }

  // Safe input passing all injection heuristic checks
  return {
    isMalicious: false,
    threatCategory: null,
    matchedPattern: null,
    reason: null,
  };
}

// Scans and sanitizes text by replacing validated sensitive PII entities with redaction placeholders
// returns: PiiRedactionResult
export function redactPii(
  text: string,
  options: { preserveContacts?: boolean } = {}
): PiiRedactionResult {
  if (!text || text.length === 0) {
    return {
      sanitizedText: text,
      hasPii: false,
      entities: [],
    };
  }

  let sanitized = text;
  const detectedMap = new Map<string, number>();

  for (let i = 0; i < PII_PATTERNS.length; i++) {
    const pattern = PII_PATTERNS[i];

    // If preserveContacts is enabled, skip email and phone
    if (options.preserveContacts && pattern.isContact) {
      continue;
    }

    let matchCount = 0;
    const snapshot = sanitized;

    sanitized = sanitized.replace(pattern.regex, (matchedStr, ...args) => {
      const offset = typeof args[args.length - 2] === 'number' ? (args[args.length - 2] as number) : 0;
      if (pattern.validate && !pattern.validate(matchedStr, snapshot, offset)) {
        return matchedStr;
      }
      matchCount++;
      return pattern.placeholder;
    });

    if (matchCount > 0) {
      detectedMap.set(pattern.type, matchCount);
    }
  }

  const entities: PiiEntityMatch[] = [];
  for (const [type, count] of detectedMap.entries()) {
    entities.push({ type, count });
  }

  return {
    sanitizedText: sanitized,
    hasPii: entities.length > 0,
    entities,
  };
}

// Comprehensive security evaluation combining injection blocking and PII masking
// returns: GuardrailEvaluationResult
export function evaluateInputGuardrails(query: string): GuardrailEvaluationResult {
  const injectionCheck = scanPromptInjection(query);

  if (injectionCheck.isMalicious) {
    return {
      allowed: false,
      sanitizedQuery: query,
      injectionCheck,
      piiCheck: { sanitizedText: query, hasPii: false, entities: [] },
    };
  }

  // Preserve technical contacts in queries while stripping API keys/SSN/validated financial PII
  const piiCheck = redactPii(query, { preserveContacts: true });

  return {
    allowed: true,
    sanitizedQuery: piiCheck.sanitizedText,
    injectionCheck,
    piiCheck,
  };
}
