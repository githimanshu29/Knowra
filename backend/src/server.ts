// Node http server type for typed server instance
import { Server } from 'http';
// Express framework application factory
import express, { Request, Response } from 'express';
// Security headers middleware
import helmet from 'helmet';
// Cross origin resource sharing middleware
import cors from 'cors';
// Rate limiting middleware to prevent brute force and cost abuse
import rateLimit from 'express-rate-limit';
// Environment configuration
import { env } from './config/env.js';
// Graceful database pool shutdown helper
import { closeDatabaseConnection } from './db/index.js';
// Health check routes
import { healthRouter } from './routes/health.routes.js';
// Authentication and multi-tenant user routes
import { authRouter } from './routes/auth.routes.js';
// Document management and file upload routes
import { documentRouter } from './routes/document.routes.js';
// Chat intelligence and streaming SSE routes
import chatRouter from './routes/chat.routes.js';
// Centralized error handler middleware
import { errorHandler } from './middleware/errorHandler.js';
// Background stuck job recovery on startup and distributed queue bootstrap
import { recoverStuckIngestionJobs } from './services/ingestion/worker.js';
import { closeQueueSystem, initQueueSystem } from './services/ingestion/queue.js';

export const app = express();

// Trust reverse proxy headers for rate limiting and IP resolution
app.set('trust proxy', 1);

// Security HTTP headers
app.use(helmet());

// Origin-restricted CORS configuration (combines CORS_ORIGIN and optional CLIENT_URL; strips trailing slashes)
const rawOrigins = [env.CORS_ORIGIN, env.CLIENT_URL || ''].join(',');
const allowedOrigins = Array.from(
  new Set(
    rawOrigins
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  )
);
app.use(
  cors({
    origin: (origin, callback) => {
      const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : undefined;
      if (!normalizedOrigin || allowedOrigins.includes(normalizedOrigin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS blocked for origin: ${origin}`));
      }
    },
    credentials: true,
  })
);

// Standard payload parsing limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// General application rate limiter (200 requests per 15 minutes)
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too Many Requests', message: 'API request limit exceeded. Try again later.' },
});

// Authentication rate limiter to prevent password brute force (20 attempts per 15 minutes)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too Many Requests', message: 'Too many authentication attempts. Try again later.' },
});

// Chat rate limiter to protect external LLM budget from abuse (60 queries per minute)
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too Many Requests', message: 'Chat rate limit reached. Please wait before querying again.' },
});

// Root route
// returns: void responds with 200 json metadata
app.get('/', (req: Request, res: Response): void => {
  res.json({
    name: 'Knowra Enterprise RAG API',
    version: '1.0.0',
    docs: '/api/v1',
    health: '/health',
  });
});

// Route Mounts with targeted rate limiters
app.use('/health', healthRouter);
app.use('/api/v1/auth', authLimiter, authRouter);
app.use('/api/v1/documents', generalLimiter, documentRouter);
app.use('/api/v1/chat', chatLimiter, chatRouter);

// Unmatched route JSON fallback before centralized error handler
app.use((req: Request, res: Response): void => {
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.method} ${req.originalUrl} does not exist.`,
  });
});

// Centralized error handler
app.use(errorHandler);

// Starts the express http listener
// returns: http.Server instance
export function startServer(): Server {
  const server = app.listen(env.PORT, async () => {
    console.log(`Server listening on port ${env.PORT} in ${env.NODE_ENV} mode (/health active)`);

    // Initialize distributed BullMQ queue + worker if Redis is reachable
    try {
      const queueStatus = await initQueueSystem(3);
      if (queueStatus.redisConnected) {
        console.log(`BullMQ distributed worker active: ${queueStatus.workerStarted}`);
      } else {
        console.log('Redis unreachable at startup; bounded in-memory ingestion fallback active.');
      }
    } catch (err) {
      console.warn('Queue initialization warning:', (err as Error).message);
    }

    // Recover any stale ingestion jobs left interrupted across restarts
    try {
      const recoveredCount = await recoverStuckIngestionJobs();
      if (recoveredCount > 0) {
        console.log(`Recovered ${recoveredCount} stale ingestion jobs.`);
      }
    } catch (err) {
      console.warn('Failed to recover stale ingestion jobs:', (err as Error).message);
    }
  });

  // Graceful shutdown handler closing HTTP/SSE connections, BullMQ worker/Redis, and PostgreSQL pool
  const handleShutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('Graceful shutdown timed out after 10s; exiting.');
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    server.close(async () => {
      clearTimeout(forceTimer);
      console.log('HTTP server closed');
      await closeQueueSystem();
      await closeDatabaseConnection();
      process.exit(0);
    });
    server.closeAllConnections?.();
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));

  return server;
}

// Auto-start server when run directly outside of test runners
if (!process.argv[1]?.includes('test') && !process.argv[1]?.includes('vitest')) {
  startServer();
}
