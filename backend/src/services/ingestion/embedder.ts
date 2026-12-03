// OpenAI official client for invoking embedding models
import OpenAI from 'openai';
// Validated environment variables
import { env } from '../../config/env.js';

// Structure describing resolved embedding provider configuration
interface EmbeddingConfig {
  client: OpenAI;
  model: string;
  provider: 'gemini' | 'openai';
  targetDimension: number;
}

export interface BatchEmbeddingOutput {
  embeddings: number[][];
  model: string;
  dimension: number;
  provider: 'gemini' | 'openai';
}

// Client instance factory resolving pinned embedding configuration (never silently mixes incompatible models)
// returns: EmbeddingConfig | null
export function getEmbeddingConfig(): EmbeddingConfig | null {
  const hasGemini = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0);
  const hasOpenai = Boolean(
    env.OPENAI_API_KEY &&
      env.OPENAI_API_KEY.trim().length > 0 &&
      !env.OPENAI_API_KEY.includes('YOUR_OPENAI_API_KEY')
  );

  const preferGemini =
    env.EMBEDDING_PROVIDER === 'gemini' ||
    (env.EMBEDDING_PROVIDER === 'auto' && (env.LLM_PROVIDER === 'gemini' || !hasOpenai));

  if (preferGemini && hasGemini) {
    return {
      client: new OpenAI({
        apiKey: env.GEMINI_API_KEY!.trim(),
        baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      }),
      model: env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
      provider: 'gemini',
      targetDimension: env.EMBEDDING_DIMENSION,
    };
  }

  if (hasOpenai) {
    return {
      client: new OpenAI({ apiKey: env.OPENAI_API_KEY!.trim() }),
      model: env.EMBEDDING_MODEL || 'text-embedding-3-small',
      provider: 'openai',
      targetDimension: env.EMBEDDING_DIMENSION,
    };
  }

  if (hasGemini) {
    return {
      client: new OpenAI({
        apiKey: env.GEMINI_API_KEY!.trim(),
        baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      }),
      model: env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
      provider: 'gemini',
      targetDimension: env.EMBEDDING_DIMENSION,
    };
  }

  return null;
}

// Computes L2 Euclidean norm and normalizes a float vector to unit length
// returns: number[]
export function normalizeVector(vector: number[]): number[] {
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i++) {
    sumSquares += vector[i] * vector[i];
  }

  const magnitude = Math.sqrt(sumSquares);
  if (magnitude === 0) return vector;

  const normalized: number[] = new Array(vector.length);
  for (let i = 0; i < vector.length; i++) {
    normalized[i] = vector[i] / magnitude;
  }

  return normalized;
}

// Adapts vector dimension to target pgvector column dimension (1536) preserving unit cosine norm
// Rejects mismatched smaller dimensions instead of zero-padding incompatible vector spaces
// returns: number[]
export function adaptVectorDimension(vector: number[], targetDim: number = 1536): number[] {
  if (vector.length === targetDim) {
    return normalizeVector(vector);
  }

  // Matryoshka models like gemini-embedding-001 (3072 dims) support leading-slice truncation + L2 renormalization
  if (vector.length > targetDim) {
    return normalizeVector(vector.slice(0, targetDim));
  }

  throw new Error(
    `Embedding vector dimension mismatch: received ${vector.length} dims, expected >= ${targetDim} dims for schema compatibility.`
  );
}

// Test utility: Generates a deterministic normalized pseudo-embedding explicitly for offline unit tests
// returns: number[] 1536-dimensional unit float vector
export function generateTestMockEmbedding(text: string, dimensions: number = 1536): number[] {
  const vector: number[] = new Array(dimensions);

  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }

  for (let i = 0; i < dimensions; i++) {
    const x = Math.sin(hash + i * 0.12345);
    vector[i] = x;
  }

  return normalizeVector(vector);
}

// Retries transient rate-limit/network errors on the SINGLE pinned embedding model (no silent model mixing)
async function requestPinnedEmbedding(
  config: EmbeddingConfig,
  input: string | string[],
  maxAttempts: number = 3
): Promise<OpenAI.Embeddings.CreateEmbeddingResponse> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    attempt++;
    try {
      return await config.client.embeddings.create({
        model: config.model,
        input,
        dimensions: config.targetDimension,
      });
    } catch (err) {
      const msg = (err as Error).message || '';
      // If provider endpoint rejects optional `dimensions` parameter, retry once without `dimensions`
      if (attempt === 1 && /dimensions/i.test(msg)) {
        return await config.client.embeddings.create({
          model: config.model,
          input,
        });
      }

      lastError = err;
      const isTransient = /429|rate|quota|timeout|502|503|504|ECONNRESET/i.test(msg);
      if (!isTransient || attempt >= maxAttempts) {
        break;
      }

      const backoffMs = Math.min(15000, attempt * 4000);
      console.warn(`Transient embedding error on ${config.model} (attempt ${attempt}/${maxAttempts}): ${msg}. Retrying in ${backoffMs}ms...`);
      await new Promise((res) => setTimeout(res, backoffMs));
    }
  }

  throw lastError;
}

// Generates a single vector embedding preserving newlines and structured table layout
// returns: Promise<number[]> 1536-dimensional float vector
export async function generateEmbedding(text: string): Promise<number[]> {
  const config = getEmbeddingConfig();

  if (!config) {
    throw new Error('Vector embedding generation failed: Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured');
  }

  try {
    const response = await requestPinnedEmbedding(config, text);
    const rawVector = response.data[0].embedding;
    return adaptVectorDimension(rawVector, 1536);
  } catch (error) {
    throw new Error(`Embedding request failed (${config.model}): ${(error as Error).message}`);
  }
}

// Generates batch embeddings along with truthful resolved provider/model metadata
// returns: Promise<BatchEmbeddingOutput>
export async function batchGenerateEmbeddingsWithMetadata(
  texts: string[],
  batchSize: number = 32
): Promise<BatchEmbeddingOutput> {
  const config = getEmbeddingConfig();

  if (!config) {
    throw new Error('Batch vector embedding generation failed: Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured');
  }

  if (texts.length === 0) {
    return {
      embeddings: [],
      model: config.model,
      dimension: 1536,
      provider: config.provider,
    };
  }

  const allEmbeddings: number[][] = [];
  const effectiveBatchSize = config.provider === 'gemini' ? Math.min(batchSize, 16) : batchSize;

  for (let i = 0; i < texts.length; i += effectiveBatchSize) {
    const batchTexts = texts.slice(i, i + effectiveBatchSize);
    const response = await requestPinnedEmbedding(config, batchTexts, 4);

    if (!response || !response.data) {
      throw new Error(`Batch embedding returned empty response on slice ${i}..${i + effectiveBatchSize}`);
    }

    const sortedItems = [...response.data].sort((a, b) => a.index - b.index);
    for (const item of sortedItems) {
      allEmbeddings.push(adaptVectorDimension(item.embedding, 1536));
    }

    if (config.provider === 'gemini' && i + effectiveBatchSize < texts.length) {
      await new Promise((res) => setTimeout(res, 600));
    }
  }

  return {
    embeddings: allEmbeddings,
    model: config.model,
    dimension: 1536,
    provider: config.provider,
  };
}

// Backward-compatible wrapper returning raw float vectors
// returns: Promise<number[][]>
export async function batchGenerateEmbeddings(
  texts: string[],
  batchSize: number = 32
): Promise<number[][]> {
  const result = await batchGenerateEmbeddingsWithMetadata(texts, batchSize);
  return result.embeddings;
}
