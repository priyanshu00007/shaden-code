import { Redis } from "ioredis";
import type { Logger } from "pino";
import { TaskEventSchema, taskEventChannel, type TaskEvent } from "@devmind/contracts";
import type { TaskEventRecord } from "@devmind/database";

export interface TaskEventPublisher {
  publish(taskId: string, event: TaskEventRecord): Promise<void>;
}

export interface TaskEventSubscriber {
  ready: Promise<void>;
  onEvent(handler: (event: TaskEvent) => void): void;
  close(): Promise<void>;
}

export function serializeTaskEvent(event: TaskEventRecord): string {
  return JSON.stringify({
    id: event.id,
    taskId: event.taskId,
    seq: event.seq,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt.toISOString(),
  });
}

export function createRedisEventPublisher(redis: Redis): TaskEventPublisher {
  return {
    async publish(taskId, event) {
      await redis.publish(taskEventChannel(taskId), serializeTaskEvent(event));
    },
  };
}

export function createRedisEventSubscriber(
  redisUrl: string,
  taskId: string,
  logger: Logger,
): TaskEventSubscriber {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const channel = taskEventChannel(taskId);
  const handlers: Array<(event: TaskEvent) => void> = [];

  redis.on("error", (error) => logger.error({ err: error }, "task event subscriber error"));
  redis.on("message", (receivedChannel, message) => {
    if (receivedChannel !== channel) {
      return;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      logger.warn({ taskId }, "discarding malformed task event");
      return;
    }

    const parsed = TaskEventSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn({ taskId, issues: parsed.error.issues }, "discarding invalid task event");
      return;
    }

    for (const handler of handlers) {
      handler(parsed.data);
    }
  });

  return {
    ready: redis.subscribe(channel).then(() => undefined),
    onEvent(handler) {
      handlers.push(handler);
    },
    async close() {
      try {
        await redis.quit();
      } catch {
        redis.disconnect();
      }
    },
  };
}
