import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import { TASK_JOB_NAME, TASK_QUEUE_NAME, TaskJobDataSchema } from "@devmind/contracts";

export interface TaskQueue {
  enqueue(taskId: string): Promise<void>;
  remove(taskId: string): Promise<void>;
  close(): Promise<void>;
}

export function createTaskQueue(redisUrl: string, logger: Logger): TaskQueue {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  connection.on("error", (error) => logger.error({ err: error }, "task queue redis error"));

  const queue = new Queue(TASK_QUEUE_NAME, { connection });

  return {
    async enqueue(taskId: string) {
      const data = TaskJobDataSchema.parse({ taskId });
      await queue.add(TASK_JOB_NAME, data, {
        jobId: taskId,
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: 500,
        removeOnFail: 1_000,
      });
    },

    async remove(taskId: string) {
      try {
        await queue.remove(taskId);
      } catch (error) {
        // An active job cannot be removed; the worker checks for cancellation
        // before every step, and a missing job is harmless.
        logger.warn({ err: error, taskId }, "could not remove queued task job");
      }
    },

    async close() {
      await queue.close();
      await connection.quit();
    },
  };
}
