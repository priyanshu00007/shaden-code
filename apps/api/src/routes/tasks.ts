import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { TaskModeSchema, TaskStatusSchema, type TaskEvent } from "@devmind/contracts";
import type { DataStore } from "@devmind/database";
import { createAuthGuard, requireAuth } from "../auth/plugin.js";
import type { AuthService } from "../auth/service.js";
import type { TaskEventSubscriber } from "../events/task-events.js";
import { HttpError, parseOrThrow } from "../http-errors.js";
import type { TaskService } from "../services/task-service.js";
import { toMessageResponse, toTaskEvent, toTaskResponse } from "../serializers.js";

const taskParamsSchema = z.object({
  taskId: z.string().uuid(),
});

const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(20_000),
  mode: TaskModeSchema.default("code"),
});

const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/, "Invalid idempotency key");

const listTasksSchema = z.object({
  projectId: z.string().uuid().optional(),
  status: TaskStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().uuid().optional(),
});

function parseLastEventId(header: string | undefined): number {
  if (!header) {
    return 0;
  }
  const value = Number(header);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function formatSseEvent(event: TaskEvent): string {
  return `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function registerTaskRoutes(
  app: FastifyInstance,
  deps: {
    auth: AuthService;
    store: DataStore;
    tasks: TaskService;
    createEventSubscriber: (taskId: string) => TaskEventSubscriber;
  },
): Promise<void> {
  const guard = createAuthGuard(deps.auth);

  app.post("/api/v1/tasks", { preHandler: guard }, async (request, reply) => {
    const auth = requireAuth(request);
    const body = parseOrThrow(createTaskSchema, request.body, "Invalid task payload");

    const rawKey = request.headers["idempotency-key"];
    const idempotencyKey =
      rawKey === undefined
        ? null
        : parseOrThrow(
            idempotencyKeySchema,
            Array.isArray(rawKey) ? rawKey[0] : rawKey,
            "Invalid idempotency key",
          );

    const result = await deps.tasks.create(auth.userId, {
      projectId: body.projectId,
      prompt: body.prompt,
      mode: body.mode ?? "code",
      idempotencyKey,
    });

    return reply.code(result.replayed ? 200 : 202).send({
      task: toTaskResponse(result.task),
      replayed: result.replayed,
    });
  });

  app.get("/api/v1/tasks", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const query = parseOrThrow(listTasksSchema, request.query, "Invalid task query");

    const page = await deps.tasks.list(auth.userId, {
      projectId: query.projectId ?? null,
      status: query.status ?? null,
      limit: query.limit ?? 20,
      cursor: query.cursor ?? null,
    });

    return {
      tasks: page.tasks.map((task) => toTaskResponse(task)),
      nextCursor: page.nextCursor,
    };
  });

  app.get("/api/v1/tasks/:taskId", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const { taskId } = parseOrThrow(taskParamsSchema, request.params, "Invalid task id");
    const task = await deps.tasks.get(auth.userId, taskId);
    const usage = await deps.store.findTaskUsage(task.id);
    return { task: toTaskResponse(task, usage) };
  });

  app.get("/api/v1/tasks/:taskId/messages", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const { taskId } = parseOrThrow(taskParamsSchema, request.params, "Invalid task id");

    const task = await deps.store.findTaskForUser(taskId, auth.userId);
    if (!task) {
      throw new HttpError(404, "TASK_NOT_FOUND", "Task not found");
    }

    const messages = await deps.store.listMessages(task.id, 0, 200);
    return { messages: messages.map(toMessageResponse) };
  });

  app.post("/api/v1/tasks/:taskId/cancel", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const { taskId } = parseOrThrow(taskParamsSchema, request.params, "Invalid task id");
    const task = await deps.tasks.cancel(auth.userId, taskId);
    return { task: toTaskResponse(task) };
  });

  app.get("/api/v1/tasks/:taskId/events", { preHandler: guard }, async (request, reply) => {
    const auth = requireAuth(request);
    const { taskId } = parseOrThrow(taskParamsSchema, request.params, "Invalid task id");

    const task = await deps.store.findTaskForUser(taskId, auth.userId);
    if (!task) {
      throw new HttpError(404, "TASK_NOT_FOUND", "Task not found");
    }

    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });

    const lastEventIdHeader = request.headers["last-event-id"];
    let lastSeq = parseLastEventId(
      Array.isArray(lastEventIdHeader) ? lastEventIdHeader[0] : lastEventIdHeader,
    );
    let replaying = true;
    const pending: TaskEvent[] = [];

    const writeEvent = (event: TaskEvent): void => {
      if (event.seq <= lastSeq) {
        return;
      }
      lastSeq = event.seq;
      response.write(formatSseEvent(event));
    };

    const subscriber = deps.createEventSubscriber(taskId);
    subscriber.onEvent((event) => {
      if (replaying) {
        pending.push(event);
      } else {
        writeEvent(event);
      }
    });

    response.write("retry: 2000\n\n");

    try {
      await subscriber.ready;
      const replay = await deps.store.listTaskEvents(taskId, lastSeq, 1_000);
      for (const record of replay) {
        writeEvent(toTaskEvent(record));
      }
    } catch (error) {
      request.log.error({ err: error, taskId }, "task event stream setup failed");
      response.end();
      await subscriber.close();
      return reply;
    }

    replaying = false;
    for (const event of pending) {
      writeEvent(event);
    }
    pending.length = 0;

    const heartbeat = setInterval(() => response.write(": keep-alive\n\n"), 15_000);
    heartbeat.unref();

    response.on("close", () => {
      clearInterval(heartbeat);
      void subscriber.close();
    });

    return reply;
  });
}
