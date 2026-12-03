// Multer middleware for handling multipart form data file uploads
import multer, { FileFilterCallback } from 'multer';
// Node path utility for canonical extension detection
import path from 'path';
// Express request type
import { Request } from 'express';

// Permitted MIME types for enterprise knowledge documents
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/csv',
];

// Canonical mapping from file extension to expected enterprise MIME type
// Handles browser quirks on Windows/macOS (e.g. Chrome reporting .csv as application/vnd.ms-excel or .md as application/octet-stream)
const EXTENSION_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
};

const BROWSER_TEXT_ALIAS_MIMES = new Set([
  'application/vnd.ms-excel',
  'application/csv',
  'text/x-csv',
  'text/x-markdown',
  'application/octet-stream',
  '',
]);

// Maximum allowed upload file size: 50 Megabytes
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;

// Resolves canonical MIME type accounting for browser-reported CSV/Markdown quirks
// returns: string
export function resolveCanonicalMimeType(originalName: string, reportedMime: string): string {
  const normalizedMime = (reportedMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_MIME_TYPES.includes(normalizedMime)) {
    return normalizedMime;
  }

  const ext = path.extname(originalName || '').toLowerCase();
  const extMime = EXTENSION_TO_MIME[ext];
  if (extMime && (BROWSER_TEXT_ALIAS_MIMES.has(normalizedMime) || normalizedMime === extMime)) {
    return extMime;
  }

  return normalizedMime;
}

// TypeScript Concept: MemoryStorage
// Keeps uploaded file in memory as req.file.buffer for hash verification and magic byte checks
const storage = multer.memoryStorage();

// Validates claimed MIME type against enterprise whitelist
// returns: void
function fileFilter(req: Request, file: Express.Multer.File, cb: FileFilterCallback): void {
  const canonicalMime = resolveCanonicalMimeType(file.originalname, file.mimetype);
  if (ALLOWED_MIME_TYPES.includes(canonicalMime)) {
    file.mimetype = canonicalMime;
    cb(null, true);
  } else {
    cb(new Error(`Unsupported file type: ${file.mimetype}. Allowed: PDF, DOCX, TXT, MD, CSV.`));
  }
}

// Verifies binary magic bytes match the claimed file type to prevent extension spoofing
// returns: boolean true if magic bytes match file specification
export function validateFileMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) {
    // Allow small valid UTF-8 text/csv/markdown snippets (>= 1 byte) as long as they contain no null bytes
    if (
      buffer &&
      buffer.length > 0 &&
      (mimeType === 'text/plain' || mimeType === 'text/markdown' || mimeType === 'text/csv')
    ) {
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] === 0x00) return false;
      }
      return true;
    }
    return false;
  }

  // PDF signature: %PDF (0x25 0x50 0x44 0x46)
  if (mimeType === 'application/pdf') {
    return buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46;
  }

  // DOCX signature: PK\x03\x04 ZIP header AND OOXML content check when full archive buffer is present
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const hasZipMagic =
      buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    if (!hasZipMagic) return false;
    // Reject obvious ZIP archives that lack OOXML markers when buffer exceeds header probe
    if (buffer.length > 128) {
      const asciiPreview = buffer.toString('latin1');
      return asciiPreview.includes('word/') || asciiPreview.includes('[Content_Types].xml');
    }
    return true;
  }

  // Text, Markdown, CSV: check for absence of null bytes in header to detect masquerading binary
  if (mimeType === 'text/plain' || mimeType === 'text/markdown' || mimeType === 'text/csv') {
    const checkLength = Math.min(buffer.length, 2048);
    for (let i = 0; i < checkLength; i++) {
      if (buffer[i] === 0x00) {
        return false;
      }
    }
    return true;
  }

  return false;
}

// Configured multer instance for single document upload
export const uploadSingleDocument = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
  fileFilter,
}).single('file');
