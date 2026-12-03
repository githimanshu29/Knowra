// BullMQ distributed queue and worker interfaces
import { Queue, Worker, type Job } from 'bullmq';
// Redis connection client
import { Redis } from 'ioredis';
// Environment variables
import { env } from '../../config/env.js';
// Job processor function from worker
import { processIngestionJob, type IngestionJobResult } from './worker.js';

// Job payload interface
export interface IngestionQueuePayload {
  jobId: string;
  documentId?: string;
  tenantId?: string;
}

// Queue name constant
export const INGESTION_QUEUE_NAME = 'knowra-ingestion-queue';

const IN_MEMORY_MAX_CONCURRENCY = 3;

let redisClient: Redis | null = null;
let ingestionQueue: Queue<IngestionQueuePayload> | null = null;
let ingestionWorker: Worker<IngestionQueuePayload, IngestionJobResult> | null = null;
let isRedisAvailable = false;

// Bounded in-memory concurrency queue when Redis is offline
const inMemoryPending: Array<() => Promise<void>> = [];
let inMemoryActiveCount = 0;

function scheduleInMemoryJob(task: () => Promise<void>): void {
  const runNext = (): void => {
    while (inMemoryActiveCount < IN_MEMORY_MAX_CONCURRENCY && inMemoryPending.length > 0) {
      const nextTask = inMemoryPending.shift();
      if (!nextTask) break;
      inMemoryActiveCount++;
      nextTask()
        .catch(() => {})
        .finally(() => {
          inMemoryActiveCount--;
          runNext();
        });
    }
  };

  inMemoryPending.push(task);
  runNext();
}

function shouldSkipLocalRedisInProd(): boolean {
  return (
    env.NODE_ENV === 'production' &&
    (env.REDIS_URL.includes('localhost') || env.REDIS_URL.includes('127.0.0.1'))
  );
}

// Initializes or returns Redis connection instance
// returns: Redis | null
export function getRedisConnection(): Redis | null {
  if (shouldSkipLocalRedisInProd()) return null;
  if (redisClient) return redisClient;

  try {
    const client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
      connectTimeout: 3000,
      tls: env.REDIS_URL.startsWith('rediss://') ? {} : undefined,
      retryStrategy: (times) => {
        if (times > 3) {
          return null;
        }
        return Math.min(times * 400, 1500);
      },
    });

    client.on('error', () => {
      isRedisAvailable = false;
    });

    client.on('ready', () => {
      isRedisAvailable = true;
    });

    client.on('connect', () => {
      isRedisAvailable = true;
    });

    client.on('close', () => {
      isRedisAvailable = false;
    });

    redisClient = client;
    return client;
  } catch {
    isRedisAvailable = false;
    return null;
  }
}

// Returns singleton instance of BullMQ Ingestion Queue
// returns: Queue<IngestionQueuePayload> | null
export function getIngestionQueue(): Queue<IngestionQueuePayload> | null {
  if (ingestionQueue) return ingestionQueue;

  const connection = getRedisConnection();
  if (!connection) return null;

  try {
    ingestionQueue = new Queue<IngestionQueuePayload>(INGESTION_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 3000,
        },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
    return ingestionQueue;
  } catch {
    return null;
  }
}

// Initializes distributed BullMQ background worker with concurrency ceiling
// Single retry owner: throws to BullMQ when job fails so BullMQ handles exponential retries cleanly
// returns: Worker<IngestionQueuePayload, IngestionJobResult> | null
export function initIngestionWorker(concurrency = 3): Worker<IngestionQueuePayload, IngestionJobResult> | null {
  if (ingestionWorker) return ingestionWorker;

  const connection = getRedisConnection();
  if (!connection) return null;

  try {
    ingestionWorker = new Worker<IngestionQueuePayload, IngestionJobResult>(
      INGESTION_QUEUE_NAME,
      async (job: Job<IngestionQueuePayload>) => {
        const { jobId } = job.data;
        const maxAttempts = typeof job.opts.attempts === 'number' ? job.opts.attempts : 3;
        return await processIngestionJob(jobId, {
          managedByBullMQ: true,
          attemptNumber: job.attemptsMade + 1,
          maxAttempts,
        });
      },
      {
        connection,
        concurrency,
        limiter: {
          max: 10,
          duration: 1000,
        },
      }
    );

    ingestionWorker.on('failed', (job, err) => {
      console.warn(`Distributed BullMQ job ${job?.id} attempt failed: ${err.message}`);
    });

    return ingestionWorker;
  } catch {
    return null;
  }
}

// Actively probes Redis connectivity and starts BullMQ worker if Redis is reachable
// returns: Promise<{ redisConnected: boolean; workerStarted: boolean }>
export async function initQueueSystem(
  concurrency = 3
): Promise<{ redisConnected: boolean; workerStarted: boolean }> {
  const client = getRedisConnection();
  if (!client) {
    return { redisConnected: false, workerStarted: false };
  }

  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    if (pong === 'PONG') {
      isRedisAvailable = true;
      getIngestionQueue();
      const worker = initIngestionWorker(concurrency);
      return { redisConnected: true, workerStarted: Boolean(worker) };
    }
  } catch {
    isRedisAvailable = false;
    client.disconnect();
    redisClient = null;
  }

  return { redisConnected: false, workerStarted: false };
}

// Gracefully closes active BullMQ worker, queue, and Redis socket
// returns: Promise<void>
export async function closeQueueSystem(): Promise<void> {
  if (ingestionWorker) {
    await ingestionWorker.close().catch(() => {});
    ingestionWorker = null;
  }
  if (ingestionQueue) {
    await ingestionQueue.close().catch(() => {});
    ingestionQueue = null;
  }
  if (redisClient) {
    await redisClient.quit().catch(() => {
      redisClient?.disconnect();
    });
    redisClient = null;
    isRedisAvailable = false;
  }
}

// Reports whether Redis & BullMQ worker are currently active
// returns: boolean
export function isDistributedWorkerActive(): boolean {
  return Boolean(isRedisAvailable && ingestionWorker);
}

// Enqueues an ingestion job to distributed queue or executes via bounded in-memory semaphore
// returns: Promise<{ enqueued: boolean; queueMode: 'distributed' | 'in-memory'; jobId: string }>
export async function enqueueIngestionJob(
  jobId: string,
  metadata?: { documentId?: string; tenantId?: string }
): Promise<{ enqueued: boolean; queueMode: 'distributed' | 'in-memory'; jobId: string }> {
  const queue = getIngestionQueue();

  // Only push to BullMQ when Redis is connected AND an active worker exists to consume it
  if (queue && isRedisAvailable && ingestionWorker) {
    try {
      await queue.add('process-document', {
        jobId,
        documentId: metadata?.documentId,
        tenantId: metadata?.tenantId,
      });

      return {
        enqueued: true,
        queueMode: 'distributed',
        jobId,
      };
    } catch {
      // Fall through to bounded in-memory worker pool
    }
  }

  scheduleInMemoryJob(async () => {
    try {
      await processIngestionJob(jobId, { managedByBullMQ: false });
    } catch (err) {
      console.error(`In-memory ingestion job ${jobId} failed:`, (err as Error).message);
    }
  });

  return {
    enqueued: true,
    queueMode: 'in-memory',
    jobId,
  };
}

// Returns real-time health metrics of the ingestion queue
// returns: Promise<{ isRedisAvailable: boolean; waiting: number; active: number; completed: number; failed: number }>
export async function getQueueMetrics(): Promise<{
  isRedisAvailable: boolean;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
}> {
  const queue = getIngestionQueue();

  if (!queue || !isRedisAvailable) {
    return {
      isRedisAvailable: false,
      waiting: inMemoryPending.length,
      active: inMemoryActiveCount,
      completed: 0,
      failed: 0,
    };
  }

  try {
    const [waiting, active, completed, failed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
    ]);

    return {
      isRedisAvailable: true,
      waiting,
      active,
      completed,
      failed,
    };
  } catch {
    return {
      isRedisAvailable: false,
      waiting: inMemoryPending.length,
      active: inMemoryActiveCount,
      completed: 0,
      failed: 0,
    };
  }
}
