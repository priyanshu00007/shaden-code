import type { TaskMode, TaskStatus } from "@devmind/contracts";
import { isTerminalTaskStatus } from "@devmind/contracts";
import type { DataStore, TaskListPage, TaskRecord } from "@devmind/database";
import type { TaskEventPublisher } from "../events/task-events.js";
import { HttpError, isUniqueConstraintError } from "../http-errors.js";
import type { TaskQueue } from "../queues/task-queue.js";

export interface CreateTaskCommand {
  projectId: string;
  prompt: string;
  mode: TaskMode;
  idempotencyKey: string | null;
}

export interface CreateTaskResult {
  task: TaskRecord;
  replayed: boolean;
}

export interface ListTasksCommand {
  projectId: string | null;
  status: TaskStatus | null;
  limit: number;
  cursor: string | null;
}

export class TaskService {
  constructor(
    private readonly store: DataStore,
    private readonly queue: TaskQueue,
    private readonly publisher: TaskEventPublisher,
  ) {}

  async create(userId: string, command: CreateTaskCommand): Promise<CreateTaskResult> {
    const project = await this.store.findProjectForUser(command.projectId, userId);
    if (!project) {
      // Same response as a missing project: do not reveal other tenants' ids.
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found");
    }

    if (command.idempotencyKey !== null) {
      const existing = await this.store.findTaskByIdempotencyKey(
        project.id,
        command.idempotencyKey,
      );
      if (existing) {
        return { task: existing, replayed: true };
      }
    }

    let created: { task: TaskRecord };
    try {
      created = await this.store.createTask({
        organizationId: project.organizationId,
        projectId: project.id,
        createdById: userId,
        prompt: command.prompt,
        mode: command.mode,
        idempotencyKey: command.idempotencyKey,
      });
    } catch (error) {
      if (command.idempotencyKey !== null && isUniqueConstraintError(error)) {
        const existing = await this.store.findTaskByIdempotencyKey(
          project.id,
          command.idempotencyKey,
        );
        if (existing) {
          return { task: existing, replayed: true };
        }
      }
      throw error;
    }

    const task = created.task;

    try {
      await this.queue.enqueue(task.id);
    } catch {
      await this.recordFailure(task, "QUEUE_UNAVAILABLE", "The task queue is unavailable");
      throw new HttpError(
        503,
        "QUEUE_UNAVAILABLE",
        "The task queue is unavailable; the task was not processed",
      );
    }

    const queuedEvent = await this.store.appendTaskEvent({
      taskId: task.id,
      type: "task.queued",
      payload: { status: "queued" },
    });
    await this.publisher.publish(task.id, queuedEvent);

    return { task, replayed: false };
  }

  async get(userId: string, taskId: string): Promise<TaskRecord> {
    const task = await this.store.findTaskForUser(taskId, userId);
    if (!task) {
      throw new HttpError(404, "TASK_NOT_FOUND", "Task not found");
    }
    return task;
  }

  async list(userId: string, command: ListTasksCommand): Promise<TaskListPage> {
    if (command.projectId !== null) {
      const project = await this.store.findProjectForUser(command.projectId, userId);
      if (!project) {
        throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found");
      }
    }

    return this.store.listTasksForUser(userId, {
      projectId: command.projectId,
      status: command.status,
      limit: command.limit,
      cursor: command.cursor,
    });
  }

  async cancel(userId: string, taskId: string): Promise<TaskRecord> {
    const task = await this.get(userId, taskId);

    if (isTerminalTaskStatus(task.status)) {
      throw new HttpError(
        409,
        "TASK_NOT_CANCELLABLE",
        `Task is already ${task.status} and cannot be cancelled`,
      );
    }

    const cancelled = await this.store.updateTaskStatus({
      taskId,
      expectedStatuses: [task.status],
      status: "cancelled",
      patch: { completedAt: new Date() },
    });

    if (!cancelled) {
      throw new HttpError(409, "TASK_STATE_CHANGED", "Task state changed; retry the request");
    }

    const event = await this.store.appendTaskEvent({
      taskId,
      type: "task.cancelled",
      payload: { status: "cancelled", reason: "user_requested" },
    });
    await this.publisher.publish(taskId, event);
    await this.queue.remove(taskId);

    return cancelled;
  }

  private async recordFailure(task: TaskRecord, code: string, message: string): Promise<void> {
    await this.store.updateTaskStatus({
      taskId: task.id,
      expectedStatuses: [task.status],
      status: "failed",
      patch: { completedAt: new Date(), errorCode: code, errorMessage: message },
    });

    const event = await this.store.appendTaskEvent({
      taskId: task.id,
      type: "task.failed",
      payload: { status: "failed", errorCode: code },
    });
    await this.publisher.publish(task.id, event);
  }
}
