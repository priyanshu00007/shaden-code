import { Redis } from "ioredis";
import { pino, type Logger } from "pino";
import { createPrismaClient, PrismaStore, type DataStore } from "@devmind/database";
import type { Env } from "./env.js";
import {
  createRedisEventPublisher,
  createRedisEventSubscriber,
  type TaskEventPublisher,
  type TaskEventSubscriber,
} from "./events/task-events.js";
import { createTaskQueue, type TaskQueue } from "./queues/task-queue.js";

export interface AppDependencies {
  store: DataStore;
  taskQueue: TaskQueue;
  eventPublisher: TaskEventPublisher;
  createEventSubscriber: (taskId: string) => TaskEventSubscriber;
  close: () => Promise<void>;
}

export function createDefaultDependencies(
  env: Env,
  logger: Logger = pino({ level: env.NODE_ENV === "production" ? "info" : "debug" }),
): AppDependencies {
  const prisma = createPrismaClient(env.DATABASE_URL);
  const publisherRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  publisherRedis.on("error", (error) => logger.error({ err: error }, "redis publisher error"));

  const store = new PrismaStore(prisma);
  const taskQueue = createTaskQueue(env.REDIS_URL, logger);

  return {
    store,
    taskQueue,
    eventPublisher: createRedisEventPublisher(publisherRedis),
    createEventSubscriber: (taskId) => createRedisEventSubscriber(env.REDIS_URL, taskId, logger),
    async close() {
      await taskQueue.close();
      await publisherRedis.quit();
      await prisma.$disconnect();
    },
  };
}
