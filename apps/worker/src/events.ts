import { Redis } from "ioredis";
import { taskEventChannel } from "@devmind/contracts";
import type { TaskEventRecord } from "@devmind/database";

export interface TaskEventPublisher {
  publish(taskId: string, event: TaskEventRecord): Promise<void>;
}

export function createRedisTaskEventPublisher(redis: Redis): TaskEventPublisher {
  return {
    async publish(taskId, event) {
      await redis.publish(
        taskEventChannel(taskId),
        JSON.stringify({
          id: event.id,
          taskId: event.taskId,
          seq: event.seq,
          type: event.type,
          payload: event.payload,
          createdAt: event.createdAt.toISOString(),
        }),
      );
    },
  };
}
