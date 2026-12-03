// DOCX to HTML and structured text converter
import mammoth from 'mammoth';
// Proper RFC-4180 CSV parser handling quoted commas, multiline fields, and escaped quotes
import { parse as parseCsvSync } from 'csv-parse/sync';
// Fast HTML DOM parser for walking mammoth DOCX output without brittle regexes
import { HTMLElement, Node, NodeType, parse as parseHtml } from 'node-html-parser';
// PDF parser class from pdf-parse v2
import { PDFParse } from 'pdf-parse';

// TypeScript Concept: Union Type
// DocType restricts the string to only approved enterprise document formats
export type DocType = 'pdf' | 'docx' | 'txt' | 'csv' | 'markdown';
export type AccessLevel = 'public_tenant' | 'role_restricted' | 'user_restricted';

// Base metadata interface required for every ingested chunk and document
export interface DocumentChunkMetadata {
  source: string;
  page: number;
  timestamp: string;
  docType: DocType;
  accessLevel: AccessLevel;
  sectionHeading?: string;
  headingPath?: string[];
}

// Extracted structural block preserving semantics headings and tables
export interface SemanticBlock {
  content: string;
  metadata: DocumentChunkMetadata;
  blockType: 'heading' | 'paragraph' | 'table' | 'list';
}

// Full parsed document payload containing all semantic blocks
export interface ParsedDocument {
  source: string;
  docType: DocType;
  pageCount: number;
  totalBlocks: number;
  timestamp: string;
  accessLevel: AccessLevel;
  blocks: SemanticBlock[];
}

function buildMetadata(
  source: string,
  page: number,
  timestamp: string,
  docType: DocType,
  accessLevel: AccessLevel,
  headingPath: string[]
): DocumentChunkMetadata {
  return {
    source,
    page,
    timestamp,
    docType,
    accessLevel,
    sectionHeading: headingPath[headingPath.length - 1],
    headingPath: [...headingPath],
  };
}

// Detects Markdown table line (starts and contains pipe columns)
function isMarkdownTableLine(trimmedLine: string): boolean {
  return trimmedLine.startsWith('|') && trimmedLine.includes('|', 1);
}

// Detects Markdown bullet or ordered list item
function isMarkdownListLine(trimmedLine: string): boolean {
  return /^(?:[-*+]\s+|\d+[.)]\s+)/.test(trimmedLine);
}

// Parses plain text or markdown buffer preserving blank-line paragraphs, fenced code, lists, and pipe tables
// returns: Array of SemanticBlock objects
function parseTextAndMarkdown(
  text: string,
  source: string,
  docType: DocType,
  timestamp: string,
  accessLevel: AccessLevel
): SemanticBlock[] {
  const blocks: SemanticBlock[] = [];
  const lines = text.split(/\r?\n/);

  let currentHeadingPath: string[] = [];
  let paragraphLines: string[] = [];
  let listLines: string[] = [];
  let tableLines: string[] = [];
  let codeLines: string[] = [];
  let inCodeFence = false;
  let codeFenceMarker = '';

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return;
    const content = paragraphLines.join(' ').trim();
    paragraphLines = [];
    if (!content) return;
    blocks.push({
      content,
      blockType: 'paragraph',
      metadata: buildMetadata(source, 1, timestamp, docType, accessLevel, currentHeadingPath),
    });
  };

  const flushList = (): void => {
    if (listLines.length === 0) return;
    const content = listLines.join('\n').trim();
    listLines = [];
    if (!content) return;
    blocks.push({
      content,
      blockType: 'list',
      metadata: buildMetadata(source, 1, timestamp, docType, accessLevel, currentHeadingPath),
    });
  };

  const flushTable = (): void => {
    if (tableLines.length === 0) return;
    const content = tableLines.join('\n').trim();
    tableLines = [];
    if (!content) return;
    blocks.push({
      content,
      blockType: 'table',
      metadata: buildMetadata(source, 1, timestamp, docType, accessLevel, currentHeadingPath),
    });
  };

  const flushCode = (): void => {
    if (codeLines.length === 0) return;
    const content = codeLines.join('\n').trim();
    codeLines = [];
    if (!content) return;
    blocks.push({
      content,
      blockType: 'paragraph',
      metadata: buildMetadata(source, 1, timestamp, docType, accessLevel, currentHeadingPath),
    });
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    // Handle fenced code blocks so '#' comments inside code never corrupt heading hierarchy
    const fenceMatch = /^(```|~~~)/.exec(trimmed);
    if (fenceMatch) {
      if (!inCodeFence) {
        flushParagraph();
        flushList();
        flushTable();
        inCodeFence = true;
        codeFenceMarker = fenceMatch[1];
        codeLines.push(rawLine);
      } else if (trimmed.startsWith(codeFenceMarker)) {
        codeLines.push(rawLine);
        inCodeFence = false;
        codeFenceMarker = '';
        flushCode();
      } else {
        codeLines.push(rawLine);
      }
      continue;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      continue;
    }

    // Blank line ends active paragraph, list, or table block cleanly
    if (!trimmed) {
      flushParagraph();
      flushList();
      flushTable();
      continue;
    }

    // Markdown headings outside code fences
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      flushList();
      flushTable();

      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      currentHeadingPath = currentHeadingPath.slice(0, level - 1);
      currentHeadingPath.push(headingText);

      blocks.push({
        content: headingText,
        blockType: 'heading',
        metadata: buildMetadata(source, 1, timestamp, docType, accessLevel, currentHeadingPath),
      });
      continue;
    }

    // Markdown pipe tables
    if (isMarkdownTableLine(trimmed)) {
      flushParagraph();
      flushList();
      tableLines.push(trimmed);
      continue;
    } else if (tableLines.length > 0) {
      flushTable();
    }

    // Bullet or numbered lists
    if (isMarkdownListLine(trimmed)) {
      flushParagraph();
      listLines.push(trimmed);
      continue;
    } else if (listLines.length > 0) {
      flushList();
    }

    paragraphLines.push(trimmed);
  }

  flushCode();
  flushParagraph();
  flushList();
  flushTable();

  return blocks;
}

// Strips repetitive page headers or footers appearing across majority of PDF pages
// returns: Array<{ num: number; lines: string[] }>
function cleanRepeatingPdfChrome(
  pages: Array<{ num: number; text: string }>
): Array<{ num: number; cleanedText: string }> {
  if (pages.length < 3) {
    return pages.map((p) => ({ num: p.num, cleanedText: p.text || '' }));
  }

  const firstLineCounts = new Map<string, number>();
  const lastLineCounts = new Map<string, number>();

  const pageLinesList = pages.map((p) =>
    (p.text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
  );

  for (const lines of pageLinesList) {
    if (lines.length === 0) continue;
    const firstNorm = lines[0].replace(/\d+/g, '#');
    const lastNorm = lines[lines.length - 1].replace(/\d+/g, '#');
    firstLineCounts.set(firstNorm, (firstLineCounts.get(firstNorm) || 0) + 1);
    lastLineCounts.set(lastNorm, (lastLineCounts.get(lastNorm) || 0) + 1);
  }

  const threshold = Math.ceil(pages.length * 0.6);

  return pages.map((p, idx) => {
    const lines = [...pageLinesList[idx]];
    if (lines.length > 2) {
      const firstNorm = lines[0].replace(/\d+/g, '#');
      if ((firstLineCounts.get(firstNorm) || 0) >= threshold) {
        lines.shift();
      }
    }
    if (lines.length > 2) {
      const lastNorm = lines[lines.length - 1].replace(/\d+/g, '#');
      if ((lastLineCounts.get(lastNorm) || 0) >= threshold) {
        lines.pop();
      }
    }
    return { num: p.num, cleanedText: lines.join('\n') };
  });
}

// Parses PDF binary buffer with page-by-page extraction and running header/footer filtering
// returns: Promise<ParsedDocument>
async function parsePdf(
  buffer: Buffer,
  source: string,
  timestamp: string,
  accessLevel: AccessLevel
): Promise<ParsedDocument> {
  const parser = new PDFParse({ data: buffer });
  let textResult;

  try {
    textResult = await parser.getText();
  } finally {
    await parser.destroy();
  }

  const blocks: SemanticBlock[] = [];
  const rawPages = textResult.pages || [];
  const cleanedPages = cleanRepeatingPdfChrome(rawPages);

  for (const pageItem of cleanedPages) {
    if (!pageItem.cleanedText.trim()) continue;
    const paragraphs = pageItem.cleanedText.split(/(?:\r?\n){2,}/);

    for (const paragraph of paragraphs) {
      const cleanContent = paragraph.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
      if (!cleanContent) continue;

      blocks.push({
        content: cleanContent,
        blockType: 'paragraph',
        metadata: {
          source,
          page: pageItem.num,
          timestamp,
          docType: 'pdf',
          accessLevel,
        },
      });
    }
  }

  return {
    source,
    docType: 'pdf',
    pageCount: rawPages.length || 1,
    totalBlocks: blocks.length,
    timestamp,
    accessLevel,
    blocks,
  };
}

// Extracts readable whitespace-normalized cell text from an HTML table cell node
function extractCellText(cell: HTMLElement): string {
  return cell.text
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

// Converts an HTML table element into Markdown pipe rows with explicit newline separators per row
function convertHtmlTableToMarkdown(tableEl: HTMLElement): string {
  const rowElements = tableEl.querySelectorAll('tr');
  if (rowElements.length === 0) return '';

  const rows: string[] = [];
  let columnCount = 0;

  for (let rIdx = 0; rIdx < rowElements.length; rIdx++) {
    const tr = rowElements[rIdx];
    const cells = tr.querySelectorAll('th, td');
    if (cells.length === 0) continue;
    const cellTexts = cells.map(extractCellText);
    if (cellTexts.every((c) => c.length === 0)) continue;

    columnCount = Math.max(columnCount, cellTexts.length);
    rows.push(`| ${cellTexts.join(' | ')} |`);

    if (rIdx === 0) {
      const sep = new Array(columnCount).fill('---').join(' | ');
      rows.push(`| ${sep} |`);
    }
  }

  return rows.join('\n').trim();
}

// Recursively traverses mammoth HTML DOM nodes preserving heading hierarchy, paragraphs, lists, and tables
function walkDocxNodes(
  node: Node,
  blocks: SemanticBlock[],
  headingState: { path: string[] },
  source: string,
  timestamp: string,
  accessLevel: AccessLevel
): void {
  if (node.nodeType !== NodeType.ELEMENT_NODE) {
    return;
  }

  const el = node as HTMLElement;
  const tag = (el.tagName || '').toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    const headingText = el.text.replace(/\s+/g, ' ').trim();
    if (!headingText) return;
    const level = parseInt(tag.charAt(1), 10);
    headingState.path = headingState.path.slice(0, level - 1);
    headingState.path.push(headingText);

    blocks.push({
      content: headingText,
      blockType: 'heading',
      metadata: buildMetadata(source, 1, timestamp, 'docx', accessLevel, headingState.path),
    });
    return;
  }

  if (tag === 'table') {
    const tableMarkdown = convertHtmlTableToMarkdown(el);
    if (tableMarkdown) {
      blocks.push({
        content: tableMarkdown,
        blockType: 'table',
        metadata: buildMetadata(source, 1, timestamp, 'docx', accessLevel, headingState.path),
      });
    }
    return;
  }

  if (tag === 'ul' || tag === 'ol') {
    const liNodes = el.childNodes.filter(
      (child) => child.nodeType === NodeType.ELEMENT_NODE && (child as HTMLElement).tagName?.toLowerCase() === 'li'
    ) as HTMLElement[];
    const listLines = liNodes
      .map((li, idx) => {
        const text = li.text.replace(/\s+/g, ' ').trim();
        if (!text) return '';
        return tag === 'ol' ? `${idx + 1}. ${text}` : `- ${text}`;
      })
      .filter((line) => line.length > 0);

    if (listLines.length > 0) {
      blocks.push({
        content: listLines.join('\n'),
        blockType: 'list',
        metadata: buildMetadata(source, 1, timestamp, 'docx', accessLevel, headingState.path),
      });
    }
    return;
  }

  if (tag === 'p' || tag === 'li' || tag === 'blockquote' || tag === 'pre') {
    const text = el.text.replace(/\s+/g, ' ').trim();
    if (!text) return;
    blocks.push({
      content: text,
      blockType: tag === 'li' ? 'list' : 'paragraph',
      metadata: buildMetadata(source, 1, timestamp, 'docx', accessLevel, headingState.path),
    });
    return;
  }

  for (const child of el.childNodes) {
    walkDocxNodes(child, blocks, headingState, source, timestamp, accessLevel);
  }
}

// Parses Word DOCX binary buffer with proper DOM traversal preserving headings, lists, and tables
// returns: Promise<ParsedDocument>
async function parseDocx(
  buffer: Buffer,
  source: string,
  timestamp: string,
  accessLevel: AccessLevel
): Promise<ParsedDocument> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const root = parseHtml(htmlResult.value || '');
  const blocks: SemanticBlock[] = [];
  const headingState = { path: [] as string[] };

  for (const child of root.childNodes) {
    walkDocxNodes(child, blocks, headingState, source, timestamp, accessLevel);
  }

  return {
    source,
    docType: 'docx',
    pageCount: 1,
    totalBlocks: blocks.length,
    timestamp,
    accessLevel,
    blocks,
  };
}

// Parses RFC-4180 CSV buffer preserving quoted commas, escaped quotes, and uneven column rows
// returns: ParsedDocument
function parseCsv(
  buffer: Buffer,
  source: string,
  timestamp: string,
  accessLevel: AccessLevel
): ParsedDocument {
  const rawText = buffer.toString('utf-8').replace(/^\uFEFF/, '');
  if (!rawText.trim()) {
    return {
      source,
      docType: 'csv',
      pageCount: 1,
      totalBlocks: 0,
      timestamp,
      accessLevel,
      blocks: [],
    };
  }

  const records = parseCsvSync(rawText, {
    columns: false,
    skip_empty_lines: true,
    relax_column_count: true,
    relax_quotes: true,
    trim: true,
  }) as string[][];

  if (records.length === 0) {
    return {
      source,
      docType: 'csv',
      pageCount: 1,
      totalBlocks: 0,
      timestamp,
      accessLevel,
      blocks: [],
    };
  }

  const headers = records[0].map((h, idx) => (h ? h.trim() : `Column_${idx + 1}`));
  const blocks: SemanticBlock[] = [];

  for (let i = 1; i < records.length; i++) {
    const row = records[i];
    if (!row || row.every((cell) => !cell || cell.trim().length === 0)) continue;

    const pairs: string[] = [];
    const maxCols = Math.max(headers.length, row.length);
    for (let colIdx = 0; colIdx < maxCols; colIdx++) {
      const colName = headers[colIdx] || `Extra_${colIdx + 1}`;
      const cellVal = (row[colIdx] ?? '').trim();
      pairs.push(`${colName}: ${cellVal}`);
    }

    blocks.push({
      content: pairs.join(' | '),
      blockType: 'table',
      metadata: {
        source,
        page: 1,
        timestamp,
        docType: 'csv',
        accessLevel,
        sectionHeading: `Row ${i}`,
      },
    });
  }

  return {
    source,
    docType: 'csv',
    pageCount: 1,
    totalBlocks: blocks.length,
    timestamp,
    accessLevel,
    blocks,
  };
}

// TypeScript Concept: Interface Polymorphism
// Allows callers to pass either positional arguments or a structured options object
export interface ParseDocumentOptions {
  buffer?: Buffer;
  fileBuffer?: Buffer;
  filename?: string;
  fileName?: string;
  mimeType: string;
  accessLevel?: AccessLevel;
}

// Central entry point for parsing any supported document format
// returns: Promise<ParsedDocument> with validated metadata
export async function parseDocument(
  bufferOrOptions: Buffer | ParseDocumentOptions,
  rawFilename?: string,
  rawMimeType?: string,
  rawAccessLevel: AccessLevel = 'public_tenant'
): Promise<ParsedDocument> {
  let buffer: Buffer;
  let filename: string;
  let mimeType: string;
  let accessLevel: AccessLevel;

  if (Buffer.isBuffer(bufferOrOptions)) {
    buffer = bufferOrOptions;
    filename = rawFilename || 'unknown-document';
    mimeType = rawMimeType || 'text/plain';
    accessLevel = rawAccessLevel;
  } else {
    buffer = bufferOrOptions.buffer || bufferOrOptions.fileBuffer || Buffer.from('');
    filename = bufferOrOptions.filename || bufferOrOptions.fileName || 'unknown-document';
    mimeType = bufferOrOptions.mimeType || 'text/plain';
    accessLevel = bufferOrOptions.accessLevel || 'public_tenant';
  }

  const timestamp = new Date().toISOString();
  const lowerName = filename.toLowerCase();

  if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return await parsePdf(buffer, filename, timestamp, accessLevel);
  }

  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    return await parseDocx(buffer, filename, timestamp, accessLevel);
  }

  if (mimeType === 'text/csv' || lowerName.endsWith('.csv')) {
    return parseCsv(buffer, filename, timestamp, accessLevel);
  }

  // Plain text and markdown files
  const docType: DocType =
    mimeType === 'text/markdown' || lowerName.endsWith('.md') || lowerName.endsWith('.markdown')
      ? 'markdown'
      : 'txt';
  const textContent = buffer.toString('utf-8').replace(/^\uFEFF/, '');
  const blocks = parseTextAndMarkdown(textContent, filename, docType, timestamp, accessLevel);

  return {
    source: filename,
    docType,
    pageCount: 1,
    totalBlocks: blocks.length,
    timestamp,
    accessLevel,
    blocks,
  };
}
