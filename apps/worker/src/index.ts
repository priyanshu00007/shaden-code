import "dotenv/config";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { pino } from "pino";
import { TASK_JOB_NAME, TASK_QUEUE_NAME, TaskJobDataSchema } from "@devmind/contracts";
import { createPrismaClient, PrismaStore } from "@devmind/database";
import { parseWorkerEnv } from "./env.js";
import { createRedisTaskEventPublisher } from "./events.js";
import { processTask } from "./processor.js";

const env = parseWorkerEnv(process.env);
const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  name: "devmind-worker",
});

const prisma = createPrismaClient(env.DATABASE_URL);
const store = new PrismaStore(prisma);

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (error) => logger.error({ err: error }, "worker redis error"));

const publisherRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
publisherRedis.on("error", (error) => logger.error({ err: error }, "worker publisher redis error"));

const publisher = createRedisTaskEventPublisher(publisherRedis);

const worker = new Worker(
  TASK_QUEUE_NAME,
  async (job) => {
    if (job.name !== TASK_JOB_NAME) {
      throw new Error(`Unknown job "${job.name}"`);
    }

    const data = TaskJobDataSchema.parse(job.data);
    logger.info({ taskId: data.taskId, jobId: job.id }, "processing task");

    const result = await processTask(data.taskId, {
      store,
      publisher,
      stepDelayMs: env.TASK_STEP_DELAY_MS,
    });

    logger.info(
      { taskId: data.taskId, status: result.status, processed: result.processed },
      "task job finished",
    );
    return result;
  },
  { connection, concurrency: env.TASK_CONCURRENCY },
);

worker.on("failed", (job, error) => {
  logger.error({ err: error, jobId: job?.id }, "task job failed");
});
worker.on("error", (error) => {
  logger.error({ err: error }, "worker error");
});

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "shutting down worker");
  await worker.close();
  await connection.quit();
  await publisherRedis.quit();
  await prisma.$disconnect();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

logger.info({ queue: TASK_QUEUE_NAME, concurrency: env.TASK_CONCURRENCY }, "worker ready");
