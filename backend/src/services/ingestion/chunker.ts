// Node crypto module for generating standard UUID v4 strings
import { randomUUID } from 'crypto';
// SemanticBlock and DocumentChunkMetadata imported from parsers
import { SemanticBlock, DocumentChunkMetadata, ParsedDocument } from './parsers.js';
// Tiktoken BPE tokenizer for exact token counting
import { get_encoding } from 'tiktoken';

// Singleton tokenizer instance initialized lazily
let tokenizerInstance: ReturnType<typeof get_encoding> | null = null;
const utf8Decoder = new TextDecoder();

// Retrieves or initializes the shared tiktoken cl100k_base tokenizer
// returns: ReturnType<typeof get_encoding> | null
function getTokenizer(): ReturnType<typeof get_encoding> | null {
  if (!tokenizerInstance) {
    try {
      tokenizerInstance = get_encoding('cl100k_base');
    } catch {
      tokenizerInstance = null;
    }
  }
  return tokenizerInstance;
}

// TypeScript Concept: Interface
// Defines the exact shape of a processed chunk ready for vector embedding and database insertion
export interface ProcessedChunk {
  id: string;
  parentChunkId: string | null;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageNumber: number;
  sectionHeading: string | null;
  headingPath: string | null;
  chunkStrategy: 'parent' | 'child' | 'semantic' | 'table';
  metadata: DocumentChunkMetadata;
}

// TypeScript Concept: Optional Interface Properties
// Chunker configuration options with sensible enterprise RAG defaults
export interface ChunkerOptions {
  parentChunkTargetTokens?: number;
  parentChunkOverlapTokens?: number;
  childChunkTargetTokens?: number;
  childChunkOverlapTokens?: number;
  maxHardTokens?: number;
  enableParentChild?: boolean;
  enrichWithHeadingContext?: boolean;
}

// Default configuration constants for hierarchical chunking
const DEFAULT_PARENT_TARGET_TOKENS = 800;
const DEFAULT_CHILD_TARGET_TOKENS = 200;
const DEFAULT_CHILD_OVERLAP_TOKENS = 30;
const DEFAULT_MAX_HARD_TOKENS = 1200;

// Counts exact tokens using OpenAI BPE tokenizer (cl100k_base) with heuristic fallback
// returns: number
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  const tokenizer = getTokenizer();
  if (tokenizer) {
    try {
      return tokenizer.encode(text).length;
    } catch {
      return Math.ceil(text.length / 3);
    }
  }
  return Math.ceil(text.length / 3);
}

// Splits text strictly using BPE token arrays so Devanagari, CJK, and emojis never exceed token limits
// returns: string[]
export function splitTextByExactTokens(
  text: string,
  maxTokens: number,
  overlapTokens: number = 0
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  const tokenizer = getTokenizer();
  if (!tokenizer) {
    const safeCharLimit = Math.max(64, maxTokens * 2);
    const slices: string[] = [];
    for (let i = 0; i < cleaned.length; i += safeCharLimit) {
      const part = cleaned.slice(i, i + safeCharLimit).trim();
      if (part) slices.push(part);
    }
    return slices;
  }

  const tokens = tokenizer.encode(cleaned);
  if (tokens.length <= maxTokens) {
    return [cleaned];
  }

  const step = Math.max(1, maxTokens - Math.min(overlapTokens, Math.floor(maxTokens / 2)));
  const pieces: string[] = [];

  for (let start = 0; start < tokens.length; start += step) {
    const slice = tokens.slice(start, start + maxTokens);
    const decoded = utf8Decoder.decode(tokenizer.decode(slice)).replace(/\uFFFD/g, '').trim();
    if (decoded) {
      pieces.push(decoded);
    }
    if (start + maxTokens >= tokens.length) {
      break;
    }
  }

  return pieces;
}

// Converts array of heading strings into a breadcrumb path like Topic > Subtopic
// returns: string
export function formatHeadingBreadcrumb(headingPath?: string[], sourceTitle?: string): string {
  const parts: string[] = [];
  if (headingPath && headingPath.length > 0) {
    parts.push(...headingPath);
  }
  if (parts.length === 0 && sourceTitle) {
    return sourceTitle;
  }
  return parts.join(' > ');
}

// Enriches text content by prepending the hierarchical section or document context
// returns: string
export function enrichContentWithContext(content: string, breadcrumb: string): string {
  if (!breadcrumb) return content;
  return `[Context: ${breadcrumb}]\n${content}`;
}

// Splits text into sentence-like segments avoiding common abbreviations and numeric decimals
// returns: string[]
function splitIntoSentences(text: string): string[] {
  const result: string[] = [];
  // Protect common abbreviations like Dr., Mr., Ms., e.g., i.e., No., Sec., Fig. before sentence split
  const protectedText = text
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof|Sr|Jr|Sec|Fig|No|Inc|Ltd|vs|e\.g|i\.e)\./gi, '$1__DOT__')
    .replace(/\b(\d+)\.(?=\d)/g, '$1__DOT__');

  const rawSentences = protectedText.split(/(?<=[.?!])\s+/);

  for (const sentence of rawSentences) {
    const restored = sentence.replace(/__DOT__/g, '.').trim();
    if (restored.length > 0) {
      result.push(restored);
    }
  }

  return result;
}

// Splits text content into overlapping child windows strictly under targetTokens
// returns: Array<{ text: string; startSearchHint: string }>
function splitTextIntoChildWindows(
  text: string,
  targetTokens: number,
  overlapTokens: number
): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const units: string[] = [];
  for (const para of paragraphs) {
    const paraTokens = estimateTokenCount(para);
    if (paraTokens <= targetTokens) {
      units.push(para);
    } else {
      const sentences = splitIntoSentences(para);
      for (const s of sentences) {
        if (estimateTokenCount(s) > targetTokens) {
          units.push(...splitTextByExactTokens(s, targetTokens, overlapTokens));
        } else {
          units.push(s);
        }
      }
    }
  }

  if (units.length === 0) return [];

  const chunks: string[] = [];
  let currentWindow: string[] = [];
  let currentWindowTokens = 0;

  for (const unit of units) {
    const unitTokens = estimateTokenCount(unit);

    if (currentWindowTokens + unitTokens > targetTokens && currentWindow.length > 0) {
      chunks.push(currentWindow.join(' '));

      const retained: string[] = [];
      let retainedTokens = 0;
      for (let i = currentWindow.length - 1; i >= 0; i--) {
        const candTokens = estimateTokenCount(currentWindow[i]);
        if (retainedTokens + candTokens <= overlapTokens) {
          retained.unshift(currentWindow[i]);
          retainedTokens += candTokens;
        } else {
          break;
        }
      }

      currentWindow = retained;
      currentWindowTokens = retainedTokens;
    }

    currentWindow.push(unit);
    currentWindowTokens += unitTokens;
  }

  if (currentWindow.length > 0) {
    chunks.push(currentWindow.join(' '));
  }

  return chunks;
}

// Ensures any individual block never exceeds hard token ceiling before parent accumulation
function splitOversizedBlocks(blocks: SemanticBlock[], maxBlockTokens: number): SemanticBlock[] {
  const normalized: SemanticBlock[] = [];

  for (const block of blocks) {
    if (block.blockType === 'table' || block.blockType === 'heading') {
      normalized.push(block);
      continue;
    }

    const tokens = estimateTokenCount(block.content);
    if (tokens <= maxBlockTokens) {
      normalized.push(block);
      continue;
    }

    const windows = splitTextIntoChildWindows(block.content, maxBlockTokens, 40);
    for (const piece of windows) {
      normalized.push({
        content: piece,
        blockType: block.blockType,
        metadata: { ...block.metadata },
      });
    }
  }

  return normalized;
}

// Chunks tabular blocks preserving headers, handling single-line tables safely, and capping row batches
// returns: ProcessedChunk[]
function chunkTableBlock(
  block: SemanticBlock,
  startIndex: number,
  options: ChunkerOptions
): ProcessedChunk[] {
  const result: ProcessedChunk[] = [];
  const rawLines = block.content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length === 0) return result;

  const breadcrumb = formatHeadingBreadcrumb(block.metadata.headingPath, block.metadata.source);
  const childTarget = options.childChunkTargetTokens || DEFAULT_CHILD_TARGET_TOKENS;
  const maxHard = options.maxHardTokens || DEFAULT_MAX_HARD_TOKENS;
  const tableTarget = options.childChunkTargetTokens
    ? Math.min(maxHard, Math.max(childTarget * 2, 400))
    : Math.min(maxHard, 650);
  const totalTokens = estimateTokenCount(block.content);

  // Keep small and medium tables intact inside a single table chunk to avoid row loss on retrieval
  if (totalTokens <= tableTarget) {
    const enrichedContent =
      options.enrichWithHeadingContext !== false
        ? enrichContentWithContext(block.content, breadcrumb)
        : block.content;

    result.push({
      id: randomUUID(),
      parentChunkId: null,
      chunkIndex: startIndex,
      content: enrichedContent,
      tokenCount: estimateTokenCount(enrichedContent),
      pageNumber: block.metadata.page,
      sectionHeading: block.metadata.sectionHeading || null,
      headingPath: breadcrumb || null,
      chunkStrategy: 'table',
      metadata: block.metadata,
    });
    return result;
  }

  let currentIndex = startIndex;

  // Fallback for single-line giant tables with no newlines: split cleanly by token window
  if (rawLines.length === 1) {
    const slices = splitTextByExactTokens(rawLines[0], tableTarget, 20);
    for (const slice of slices) {
      const enriched =
        options.enrichWithHeadingContext !== false
          ? enrichContentWithContext(slice, breadcrumb)
          : slice;
      result.push({
        id: randomUUID(),
        parentChunkId: null,
        chunkIndex: currentIndex++,
        content: enriched,
        tokenCount: estimateTokenCount(enriched),
        pageNumber: block.metadata.page,
        sectionHeading: block.metadata.sectionHeading || null,
        headingPath: breadcrumb || null,
        chunkStrategy: 'table',
        metadata: block.metadata,
      });
    }
    return result;
  }

  // Multi-row table: preserve header + optional markdown divider on every batch slice
  const headerLines: string[] = [rawLines[0]];
  let startDataIdx = 1;
  if (rawLines.length > 1 && /^\|(?:\s*:?-{3,}:?\s*\|)+$/.test(rawLines[1])) {
    headerLines.push(rawLines[1]);
    startDataIdx = 2;
  }

  const headerBlock = headerLines.join('\n');
  const headerTokens = estimateTokenCount(headerBlock);
  const dataLines = rawLines.slice(startDataIdx);

  let batchRows: string[] = [];
  let batchTokens = headerTokens;

  const pushBatch = (): void => {
    const tableSlice = `${headerBlock}\n${batchRows.join('\n')}`;
    const enrichedSlice =
      options.enrichWithHeadingContext !== false
        ? enrichContentWithContext(tableSlice, breadcrumb)
        : tableSlice;

    result.push({
      id: randomUUID(),
      parentChunkId: null,
      chunkIndex: currentIndex++,
      content: enrichedSlice,
      tokenCount: estimateTokenCount(enrichedSlice),
      pageNumber: block.metadata.page,
      sectionHeading: block.metadata.sectionHeading || null,
      headingPath: breadcrumb || null,
      chunkStrategy: 'table',
      metadata: block.metadata,
    });
  };

  for (const row of dataLines) {
    const rowTokens = estimateTokenCount(row);
    // Split an extraordinarily wide single row if it alone exceeds maxHard tokens
    if (headerTokens + rowTokens > maxHard) {
      if (batchRows.length > 0) {
        pushBatch();
        batchRows = [];
        batchTokens = headerTokens;
      }
      const rowSlices = splitTextByExactTokens(row, tableTarget, 10);
      for (const rs of rowSlices) {
        batchRows = [rs];
        pushBatch();
      }
      batchRows = [];
      batchTokens = headerTokens;
      continue;
    }

    if (batchTokens + rowTokens > tableTarget && batchRows.length > 0) {
      pushBatch();
      batchRows = [];
      batchTokens = headerTokens;
    }

    batchRows.push(row);
    batchTokens += rowTokens;
  }

  if (batchRows.length > 0) {
    pushBatch();
  }

  return result;
}

// Resolves accurate page number for a child chunk offset across multi-page parent sections
function resolvePageForOffset(
  spans: Array<{ start: number; end: number; page: number }>,
  offset: number,
  fallbackPage: number
): number {
  for (const span of spans) {
    if (offset >= span.start && offset <= span.end) {
      return span.page;
    }
  }
  return fallbackPage;
}

// Core hierarchical chunker producing token-bounded parent macro chunks and page-accurate child chunks
// returns: ProcessedChunk[]
export function chunkDocument(
  parsedDoc: ParsedDocument,
  options: ChunkerOptions = {}
): ProcessedChunk[] {
  const enableParentChild = options.enableParentChild !== false;
  const enrichWithHeading = options.enrichWithHeadingContext !== false;
  const parentTarget = options.parentChunkTargetTokens ?? DEFAULT_PARENT_TARGET_TOKENS;
  const childTarget = options.childChunkTargetTokens ?? DEFAULT_CHILD_TARGET_TOKENS;
  const childOverlap = options.childChunkOverlapTokens ?? DEFAULT_CHILD_OVERLAP_TOKENS;
  const maxHardTokens = options.maxHardTokens ?? DEFAULT_MAX_HARD_TOKENS;

  const normalizedBlocks = splitOversizedBlocks(parsedDoc.blocks, Math.min(parentTarget, maxHardTokens));
  const finalChunks: ProcessedChunk[] = [];
  let chunkIndexCounter = 0;

  interface ParentAccumulator {
    blocks: SemanticBlock[];
    totalTokens: number;
    breadcrumb: string;
    sectionHeading: string | null;
    page: number;
  }

  const parentSections: ParentAccumulator[] = [];
  let currentParent: ParentAccumulator = {
    blocks: [],
    totalTokens: 0,
    breadcrumb: '',
    sectionHeading: null,
    page: 1,
  };

  for (const block of normalizedBlocks) {
    if (block.blockType === 'table') {
      if (currentParent.blocks.length > 0) {
        parentSections.push({ ...currentParent });
        currentParent = {
          blocks: [],
          totalTokens: 0,
          breadcrumb: '',
          sectionHeading: null,
          page: block.metadata.page,
        };
      }

      const tableChunks = chunkTableBlock(block, chunkIndexCounter, {
        ...options,
        maxHardTokens,
      });
      for (const tc of tableChunks) {
        finalChunks.push(tc);
        chunkIndexCounter++;
      }
      continue;
    }

    const blockTokens = estimateTokenCount(block.content);
    const blockBreadcrumb = formatHeadingBreadcrumb(block.metadata.headingPath, block.metadata.source);
    const isHeading = block.blockType === 'heading';
    const isExceedingCapacity = currentParent.totalTokens + blockTokens > parentTarget;

    if ((isHeading && currentParent.blocks.length > 0) || (isExceedingCapacity && currentParent.blocks.length > 0)) {
      parentSections.push({ ...currentParent });
      currentParent = {
        blocks: [block],
        totalTokens: blockTokens,
        breadcrumb: blockBreadcrumb,
        sectionHeading: block.metadata.sectionHeading || null,
        page: block.metadata.page,
      };
    } else {
      if (currentParent.blocks.length === 0) {
        currentParent.breadcrumb = blockBreadcrumb;
        currentParent.sectionHeading = block.metadata.sectionHeading || null;
        currentParent.page = block.metadata.page;
      }
      currentParent.blocks.push(block);
      currentParent.totalTokens += blockTokens;
    }
  }

  if (currentParent.blocks.length > 0) {
    parentSections.push(currentParent);
  }

  for (const section of parentSections) {
    if (section.blocks.length === 0) continue;

    // Track per-block character spans to map child chunks to their exact page numbers
    const blockSpans: Array<{ start: number; end: number; page: number }> = [];
    let combinedParts: string[] = [];
    let cursor = 0;

    for (let i = 0; i < section.blocks.length; i++) {
      const b = section.blocks[i];
      const partText = b.content;
      const start = cursor;
      const end = cursor + partText.length;
      blockSpans.push({ start, end, page: b.metadata.page });
      combinedParts.push(partText);
      cursor = end + 2; // +2 accounts for '\n\n' joiner
    }

    const combinedSectionText = combinedParts.join('\n\n');
    const parentId = randomUUID();
    const firstBlock = section.blocks[0];

    if (enableParentChild) {
      const parentEnriched = enrichWithHeading
        ? enrichContentWithContext(combinedSectionText, section.breadcrumb)
        : combinedSectionText;

      const parentChunk: ProcessedChunk = {
        id: parentId,
        parentChunkId: null,
        chunkIndex: chunkIndexCounter++,
        content: parentEnriched,
        tokenCount: estimateTokenCount(parentEnriched),
        pageNumber: section.page,
        sectionHeading: section.sectionHeading,
        headingPath: section.breadcrumb || null,
        chunkStrategy: 'parent',
        metadata: firstBlock.metadata,
      };

      finalChunks.push(parentChunk);

      const childWindows = splitTextIntoChildWindows(
        combinedSectionText,
        childTarget,
        childOverlap
      );

      let searchFrom = 0;
      for (const windowText of childWindows) {
        // Locate window midpoint inside combined text so brief overlap tails do not pull page numbers backward
        const probe = windowText.slice(0, Math.min(48, windowText.length));
        const matchOffset = combinedSectionText.indexOf(probe, Math.max(0, searchFrom - 120));
        const effectiveOffset = matchOffset >= 0 ? matchOffset : searchFrom;
        searchFrom = effectiveOffset + Math.floor(probe.length / 2);
        const midpointOffset = Math.min(
          Math.max(0, combinedSectionText.length - 1),
          effectiveOffset + Math.floor(windowText.length / 2)
        );
        const childPage = resolvePageForOffset(blockSpans, midpointOffset, section.page);

        const childEnriched = enrichWithHeading
          ? enrichContentWithContext(windowText, section.breadcrumb)
          : windowText;

        finalChunks.push({
          id: randomUUID(),
          parentChunkId: parentId,
          chunkIndex: chunkIndexCounter++,
          content: childEnriched,
          tokenCount: estimateTokenCount(childEnriched),
          pageNumber: childPage,
          sectionHeading: section.sectionHeading,
          headingPath: section.breadcrumb || null,
          chunkStrategy: 'child',
          metadata: { ...firstBlock.metadata, page: childPage },
        });
      }
    } else {
      const textWindows = splitTextIntoChildWindows(
        combinedSectionText,
        childTarget,
        childOverlap
      );

      let searchFrom = 0;
      for (const windowText of textWindows) {
        const probe = windowText.slice(0, Math.min(48, windowText.length));
        const matchOffset = combinedSectionText.indexOf(probe, Math.max(0, searchFrom - 120));
        const effectiveOffset = matchOffset >= 0 ? matchOffset : searchFrom;
        searchFrom = effectiveOffset + Math.floor(probe.length / 2);
        const childPage = resolvePageForOffset(blockSpans, effectiveOffset, section.page);

        const enriched = enrichWithHeading
          ? enrichContentWithContext(windowText, section.breadcrumb)
          : windowText;

        finalChunks.push({
          id: randomUUID(),
          parentChunkId: null,
          chunkIndex: chunkIndexCounter++,
          content: enriched,
          tokenCount: estimateTokenCount(enriched),
          pageNumber: childPage,
          sectionHeading: section.sectionHeading,
          headingPath: section.breadcrumb || null,
          chunkStrategy: 'semantic',
          metadata: { ...firstBlock.metadata, page: childPage },
        });
      }
    }
  }

  return finalChunks;
}
