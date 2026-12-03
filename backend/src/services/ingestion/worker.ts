// Drizzle SQL template operator and comparison functions
import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
// Main database client instance
import { db } from '../../db/index.js';
// Drizzle schemas for documents, versions, chunks, and jobs
import { chunks, documents, documentVersions, ingestionJobs } from '../../db/schema/index.js';
// Disk storage reader
import { readFile } from '../storage.service.js';
// Semantic parser
import { parseDocument } from './parsers.js';
// Hierarchical chunker
import { chunkDocument, ProcessedChunk, splitTextByExactTokens } from './chunker.js';
// Vector embedder returning truthful model & dimension metadata
import { batchGenerateEmbeddingsWithMetadata } from './embedder.js';
// Validated environment variables
import { env } from '../../config/env.js';

// Batch size for inserting chunk records into PostgreSQL
const CHUNK_INSERT_BATCH_SIZE = 25;
// Only searchable child/table/semantic chunks are embedded; parents never enter vector search
const SEARCHABLE_STRATEGIES = new Set(['child', 'table', 'semantic']);
// Hard BPE token ceiling per embedding API call
const MAX_EMBEDDING_INPUT_TOKENS = 1500;
// Recovery stale threshold (5 minutes) avoids clobbering active work on peer pods
const STALE_PROCESSING_THRESHOLD_MS = 5 * 60 * 1000;

export interface ProcessIngestionOptions {
  managedByBullMQ?: boolean;
  attemptNumber?: number;
  maxAttempts?: number;
}

// Describes the outcome of an ingestion worker job execution
export interface IngestionJobResult {
  jobId: string;
  documentId: string;
  totalChunks: number;
  status: 'COMPLETED' | 'FAILED';
  errorMessage?: string;
}

// Guarantees no searchable chunk submitted for embedding exceeds model token ceiling
function enforceEmbeddingTokenCap(inputChunks: ProcessedChunk[]): ProcessedChunk[] {
  const capped: ProcessedChunk[] = [];
  let idx = 0;

  for (const chunk of inputChunks) {
    if (!SEARCHABLE_STRATEGIES.has(chunk.chunkStrategy) || chunk.tokenCount <= MAX_EMBEDDING_INPUT_TOKENS) {
      capped.push({ ...chunk, chunkIndex: idx++ });
      continue;
    }

    const slices = splitTextByExactTokens(chunk.content, MAX_EMBEDDING_INPUT_TOKENS, 40);
    for (const s of slices) {
      capped.push({
        ...chunk,
        chunkIndex: idx++,
        content: s,
        tokenCount: Math.min(chunk.tokenCount, MAX_EMBEDDING_INPUT_TOKENS),
      });
    }
  }

  return capped;
}

// Executes the complete idempotent ingestion pipeline for a queued job
// returns: Promise<IngestionJobResult>
export async function processIngestionJob(
  jobId: string,
  options: ProcessIngestionOptions = {}
): Promise<IngestionJobResult> {
  const jobRecord = await db.query.ingestionJobs.findFirst({
    where: eq(ingestionJobs.id, jobId),
  });

  if (!jobRecord) {
    throw new Error(`Ingestion job not found for id: ${jobId}`);
  }

  try {
    // 1. Mark job PROCESSING (10%)
    await db
      .update(ingestionJobs)
      .set({ status: 'PROCESSING', progressPercent: 10, updatedAt: new Date() })
      .where(eq(ingestionJobs.id, jobId));

    const docRecord = await db.query.documents.findFirst({
      where: eq(documents.id, jobRecord.documentId),
    });

    if (!docRecord) {
      throw new Error(`Document not found for id: ${jobRecord.documentId}`);
    }

    const versionRecord = await db.query.documentVersions.findFirst({
      where: eq(documentVersions.documentId, docRecord.id),
      orderBy: [desc(documentVersions.versionNumber)],
    });

    if (!versionRecord) {
      throw new Error(`Document version not found for document id: ${docRecord.id}`);
    }

    await db
      .update(documents)
      .set({ status: 'PROCESSING', updatedAt: new Date() })
      .where(eq(documents.id, docRecord.id));

    // 2. Read file binary buffer from storage
    let fileBuffer: Buffer;
    try {
      fileBuffer = await readFile(docRecord.storagePath);
    } catch (readErr) {
      const code = (readErr as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        throw new Error(
          `Uploaded file not found on disk (${docRecord.filename}); if container restarted mid-queue, please re-upload.`
        );
      }
      throw readErr;
    }

    // 3. Parse file into semantic blocks (30%)
    await db
      .update(ingestionJobs)
      .set({ progressPercent: 30, updatedAt: new Date() })
      .where(eq(ingestionJobs.id, jobId));

    const parsedDoc = await parseDocument({
      fileBuffer,
      fileName: docRecord.filename,
      mimeType: docRecord.mimeType,
      accessLevel: docRecord.isPublicWithinTenant ? 'public_tenant' : 'role_restricted',
    });

    if (parsedDoc.blocks.length === 0) {
      const pdfHint =
        docRecord.mimeType === 'application/pdf'
          ? ' (scanned or image-only PDF with no selectable text; OCR required)'
          : '';
      throw new Error(`Document parsing produced 0 semantic blocks for ${docRecord.filename}${pdfHint}`);
    }

    // 4. Hierarchical parent-child chunking (50%)
    await db
      .update(ingestionJobs)
      .set({ progressPercent: 50, updatedAt: new Date() })
      .where(eq(ingestionJobs.id, jobId));

    const rawChunks = chunkDocument(parsedDoc, {
      enableParentChild: true,
      enrichWithHeadingContext: true,
    });
    const processedChunks = enforceEmbeddingTokenCap(rawChunks);

    if (processedChunks.length === 0) {
      throw new Error(`Chunking produced 0 chunks for file: ${docRecord.filename}`);
    }

    if (processedChunks.length > env.MAX_CHUNKS_PER_DOCUMENT) {
      throw new Error(
        `Document generated ${processedChunks.length} chunks, exceeding safety ceiling MAX_CHUNKS_PER_DOCUMENT (${env.MAX_CHUNKS_PER_DOCUMENT})`
      );
    }

    // 5. Embed ONLY searchable chunks (child, table, semantic); skip parent blocks (70%)
    await db
      .update(ingestionJobs)
      .set({ progressPercent: 70, updatedAt: new Date() })
      .where(eq(ingestionJobs.id, jobId));

    const searchableChunkIndices: number[] = [];
    const searchableTexts: string[] = [];
    for (let i = 0; i < processedChunks.length; i++) {
      if (SEARCHABLE_STRATEGIES.has(processedChunks[i].chunkStrategy)) {
        searchableChunkIndices.push(i);
        searchableTexts.push(processedChunks[i].content);
      }
    }

    const embedOutput = await batchGenerateEmbeddingsWithMetadata(searchableTexts, 64);
    const embeddingByChunkPos = new Map<number, number[]>();
    for (let sIdx = 0; sIdx < searchableChunkIndices.length; sIdx++) {
      embeddingByChunkPos.set(searchableChunkIndices[sIdx], embedOutput.embeddings[sIdx]);
    }

    // 6. Idempotent transactional swap: delete prior chunks for document before inserting new version chunks (85%)
    await db
      .update(ingestionJobs)
      .set({ progressPercent: 85, updatedAt: new Date() })
      .where(eq(ingestionJobs.id, jobId));

    const summarySnippet = parsedDoc.blocks
      .slice(0, 3)
      .map((b) => b.content)
      .join(' ')
      .slice(0, 500);

    await db.transaction(async (tx) => {
      // Remove any stale or partial retry chunks for this document atomically
      await tx.delete(chunks).where(eq(chunks.documentId, docRecord.id));

      for (let i = 0; i < processedChunks.length; i += CHUNK_INSERT_BATCH_SIZE) {
        const chunkBatch = processedChunks.slice(i, i + CHUNK_INSERT_BATCH_SIZE);

        const rowsToInsert = chunkBatch.map((chunk, sliceIdx) => {
          const globalIdx = i + sliceIdx;
          const isSearchable = SEARCHABLE_STRATEGIES.has(chunk.chunkStrategy);
          return {
            id: chunk.id,
            tenantId: docRecord.tenantId,
            documentId: docRecord.id,
            versionId: versionRecord.id,
            parentChunkId: chunk.parentChunkId,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            tokenCount: chunk.tokenCount,
            pageNumber: chunk.pageNumber,
            sectionHeading: chunk.sectionHeading,
            headingPath: chunk.headingPath,
            chunkStrategy: chunk.chunkStrategy,
            embedding: isSearchable ? embeddingByChunkPos.get(globalIdx) || null : null,
            embeddingModel: isSearchable ? embedOutput.model : 'none',
            embeddingDimension: isSearchable ? embedOutput.dimension : 0,
            searchVector: isSearchable ? sql`to_tsvector('english', ${chunk.content})` : null,
          };
        });

        await tx.insert(chunks).values(rowsToInsert);
      }

      await tx
        .update(documentVersions)
        .set({ summary: summarySnippet, updatedAt: new Date() })
        .where(eq(documentVersions.id, versionRecord.id));

      await tx
        .update(documents)
        .set({ status: 'READY', errorMessage: null, updatedAt: new Date() })
        .where(eq(documents.id, docRecord.id));

      await tx
        .update(ingestionJobs)
        .set({
          status: 'COMPLETED',
          progressPercent: 100,
          errorMessage: null,
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, jobId));
    });

    return {
      jobId,
      documentId: docRecord.id,
      totalChunks: processedChunks.length,
      status: 'COMPLETED',
    };
  } catch (error) {
    const errorMsg = (error as Error).message;
    console.error(`Ingestion processing error for job ${jobId}:`, errorMsg);

    const maxRetries = options.maxAttempts ?? jobRecord.maxRetries ?? 3;
    const currentAttempt = options.attemptNumber ?? (jobRecord.retryCount ?? 0) + 1;

    // When managed by BullMQ, update attempt metadata cleanly and RE-THROW so BullMQ owns retry scheduling
    if (options.managedByBullMQ) {
      const hasMoreAttempts = currentAttempt < maxRetries;
      await db
        .update(ingestionJobs)
        .set({
          status: hasMoreAttempts ? 'QUEUED' : 'FAILED',
          retryCount: Math.min(currentAttempt, maxRetries),
          errorMessage: hasMoreAttempts
            ? `Attempt ${currentAttempt}/${maxRetries} failed: ${errorMsg}. Waiting for BullMQ retry...`
            : `Exceeded max retries (${maxRetries}): ${errorMsg}`,
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, jobId));

      await db
        .update(documents)
        .set({
          status: hasMoreAttempts ? 'QUEUED' : 'ERROR',
          errorMessage: hasMoreAttempts
            ? `Retry ${currentAttempt}/${maxRetries} scheduled`
            : `Exceeded max retries (${maxRetries}): ${errorMsg}`,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, jobRecord.documentId));

      throw error;
    }

    // Standalone in-memory fallback path (Redis offline): bounded exponential backoff retry
    const currentRetry = jobRecord.retryCount ?? 0;
    if (currentRetry < maxRetries) {
      const nextRetry = currentRetry + 1;
      const delayMs = Math.min(30000, Math.pow(2, nextRetry) * 1000);

      await db
        .update(ingestionJobs)
        .set({
          status: 'QUEUED',
          retryCount: nextRetry,
          errorMessage: `Attempt ${currentRetry + 1} failed: ${errorMsg}. Retrying...`,
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, jobId));

      await db
        .update(documents)
        .set({
          status: 'QUEUED',
          errorMessage: `Ingestion retry ${nextRetry}/${maxRetries} queued`,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, jobRecord.documentId));

      setTimeout(() => {
        import('./queue.js')
          .then(({ enqueueIngestionJob }) => enqueueIngestionJob(jobId))
          .catch(() => processIngestionJob(jobId));
      }, delayMs);

      return {
        jobId,
        documentId: jobRecord.documentId,
        totalChunks: 0,
        status: 'FAILED',
        errorMessage: `Queued for retry ${nextRetry}/${maxRetries}: ${errorMsg}`,
      };
    }

    await db
      .update(ingestionJobs)
      .set({
        status: 'FAILED',
        errorMessage: `Exceeded max retries (${maxRetries}): ${errorMsg}`,
        updatedAt: new Date(),
      })
      .where(eq(ingestionJobs.id, jobId));

    await db
      .update(documents)
      .set({
        status: 'ERROR',
        errorMessage: `Exceeded max retries (${maxRetries}): ${errorMsg}`,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, jobRecord.documentId));

    return {
      jobId,
      documentId: jobRecord.documentId,
      totalChunks: 0,
      status: 'FAILED',
      errorMessage: errorMsg,
    };
  }
}

// Triggers the ingestion job via distributed BullMQ queue with bounded in-memory fallback
// returns: void
export function triggerIngestionWorker(jobId: string): void {
  import('./queue.js')
    .then(({ enqueueIngestionJob }) => {
      enqueueIngestionJob(jobId).catch((err) => {
        console.error(`Ingestion job enqueue ${jobId} failed:`, err);
      });
    })
    .catch(() => {
      processIngestionJob(jobId).catch((err) => {
        console.error(`Background ingestion job ${jobId} failed:`, err);
      });
    });
}

// Recovers only stale interrupted jobs (>5 min old) across server restarts without colliding with rolling deploys
// returns: Promise<number>
export async function recoverStuckIngestionJobs(staleMs: number = STALE_PROCESSING_THRESHOLD_MS): Promise<number> {
  const staleCutoff = new Date(Date.now() - staleMs);

  const stuckJobs = await db.query.ingestionJobs.findMany({
    where: and(
      or(eq(ingestionJobs.status, 'PROCESSING'), eq(ingestionJobs.status, 'QUEUED')),
      lt(ingestionJobs.updatedAt, staleCutoff)
    ),
  });

  if (stuckJobs.length === 0) return 0;

  for (const job of stuckJobs) {
    const currentRetry = job.retryCount ?? 0;
    const maxRetries = job.maxRetries ?? 3;

    if (currentRetry < maxRetries) {
      const nextRetry = currentRetry + 1;
      await db
        .update(ingestionJobs)
        .set({
          status: 'QUEUED',
          retryCount: nextRetry,
          errorMessage: 'Recovered stale job after worker interruption',
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, job.id));

      await db
        .update(documents)
        .set({
          status: 'QUEUED',
          errorMessage: 'Recovered stale job after worker interruption',
          updatedAt: new Date(),
        })
        .where(eq(documents.id, job.documentId));

      triggerIngestionWorker(job.id);
    } else {
      await db
        .update(ingestionJobs)
        .set({
          status: 'FAILED',
          errorMessage: 'Job interrupted repeatedly and exceeded max retries',
          updatedAt: new Date(),
        })
        .where(eq(ingestionJobs.id, job.id));

      await db
        .update(documents)
        .set({
          status: 'ERROR',
          errorMessage: 'Ingestion interrupted repeatedly and exceeded max retries',
          updatedAt: new Date(),
        })
        .where(eq(documents.id, job.documentId));
    }
  }

  return stuckJobs.length;
}
