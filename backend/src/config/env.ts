// Environment variables loader from filesystem
import dotenv from 'dotenv';
// Zod runtime schema validation library
import { z } from 'zod';

// Load dot env configuration immediately on module evaluation
dotenv.config();

// Strict boolean parser that treats only literal "true" or "1" as true
const envBoolean = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined) return defaultValue;
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
      if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') return false;
      return defaultValue;
    });

// TypeScript Concept: Zod Runtime Schema Validation
// Enforces strict typing and fail-fast crash semantics on application boot
export const envSchema = z
  .object({
    // Server and Environment
    PORT: z.coerce.number().int().positive().default(5000),
    NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    CORS_ORIGIN: z.string().default('http://localhost:3000,http://localhost:5173'),
    CLIENT_URL: z.string().optional(),

    // PostgreSQL Database Connection (required in every environment; no insecure fallback)
    DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
    DB_SSL_ALLOW_SELF_SIGNED: envBoolean(false),

    // JWT Authentication and Security (required in every environment; no forgeable default)
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),
    JWT_EXPIRES_IN: z.string().default('15m'),

    // Redis Cache Configuration (treats empty string from PaaS UI as unset default)
    REDIS_URL: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().url().default('redis://localhost:6379')
    ),
    REDIS_CACHE_TTL_SECONDS: z.coerce.number().int().nonnegative().default(3600),

    // Vector Embeddings
    EMBEDDING_PROVIDER: z.enum(['auto', 'gemini', 'openai']).default('auto'),
    EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
    EMBEDDING_DIMENSION: z.coerce.number().int().positive().default(1536),

    // External Providers and Observability
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_CHAT_MODEL: z.string().default('gpt-4o-mini'),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
    GEMINI_FALLBACK_MODEL: z.string().default('gemini-2.5-flash-lite'),
    GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
    LLM_PROVIDER: z.enum(['gemini', 'openai']).default('gemini'),
    ALLOW_CROSS_VENDOR_FALLBACK: envBoolean(false),
    COHERE_API_KEY: z.string().optional(),
    ENABLE_CONTEXTUAL_CHUNKS: envBoolean(false),
    LANGCHAIN_TRACING_V2: envBoolean(false),
    LANGCHAIN_ENDPOINT: z.string().url().default('https://api.smith.langchain.com'),
    LANGCHAIN_API_KEY: z.string().optional(),
    LANGCHAIN_PROJECT: z.string().default('enterprise-rag-intelligence'),

    // Hybrid Retrieval & Verification Tuning Parameters
    LEXICAL_CANDIDATE_K: z.coerce.number().int().positive().default(20),
    VECTOR_CANDIDATE_K: z.coerce.number().int().positive().default(20),
    RRF_K_CONSTANT: z.coerce.number().int().positive().default(60),
    RERANKER_TOP_K: z.coerce.number().int().positive().default(8),
    FINAL_EVIDENCE_K: z.coerce.number().int().positive().default(5),
    RELEVANCE_SCORE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.15),
    MAX_CONTEXT_TOKENS: z.coerce.number().int().positive().default(4000),
    MAX_CHUNKS_PER_DOCUMENT: z.coerce.number().int().positive().default(15000),
  })
  .refine(
    (data) => {
      if (data.NODE_ENV === 'production' || data.NODE_ENV === 'staging') {
        const lowerSecret = data.JWT_SECRET.toLowerCase();
        if (
          lowerSecret.includes('replace_with') ||
          lowerSecret.includes('change_this') ||
          lowerSecret.includes('default_secret') ||
          lowerSecret.includes('example')
        ) {
          return false;
        }
      }
      return true;
    },
    {
      message: 'JWT_SECRET must be replaced with a cryptographically random secret key in production and staging',
      path: ['JWT_SECRET'],
    }
  )
  .refine(
    (data) => {
      if (data.NODE_ENV === 'production') {
        if (data.DATABASE_URL.includes('localhost') || data.DATABASE_URL.includes('127.0.0.1')) {
          return false;
        }
      }
      return true;
    },
    {
      message: 'DATABASE_URL cannot point to localhost in production environments',
      path: ['DATABASE_URL'],
    }
  );

// Validates process.env against envSchema
// returns: z.infer<typeof envSchema>
function validateEnv(): z.infer<typeof envSchema> {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('Invalid Environment Variables Configuration:');
    console.error(JSON.stringify(result.error.format(), null, 2));
    process.exit(1);
  }

  return result.data;
}

// Global immutable validated configuration object
export const env: z.infer<typeof envSchema> = validateEnv();
export type Env = z.infer<typeof envSchema>;
