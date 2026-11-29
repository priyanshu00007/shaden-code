import { z } from "zod";

export const TaskModeSchema = z.enum(["code", "review", "explain", "debug"]);
export type TaskMode = z.infer<typeof TaskModeSchema>;

export const TaskStatusSchema = z.enum([
  "queued",
  "planning",
  "running",
  "waiting_approval",
  "verifying",
  "completed",
  "failed",
  "cancelled",
  "timed_out",
  "budget_exceeded",
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = [
  "completed",
  "failed",
  "cancelled",
  "timed_out",
  "budget_exceeded",
];

/**
 * Allowed task lifecycle transitions. Anything not listed is rejected so a
 * cancelled or failed task can never silently resume.
 */
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  queued: ["planning", "failed", "cancelled"],
  planning: [
    "running",
    "waiting_approval",
    "verifying",
    "failed",
    "cancelled",
    "timed_out",
    "budget_exceeded",
  ],
  running: [
    "waiting_approval",
    "verifying",
    "completed",
    "failed",
    "cancelled",
    "timed_out",
    "budget_exceeded",
  ],
  waiting_approval: ["running", "failed", "cancelled", "timed_out"],
  verifying: ["completed", "failed", "cancelled", "timed_out", "budget_exceeded"],
  completed: [],
  failed: [],
  cancelled: [],
  timed_out: [],
  budget_exceeded: [],
};

export function isTerminalTaskStatus(status: TaskStatus): boolean {
  return TERMINAL_TASK_STATUSES.includes(status);
}

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

export class TaskTransitionError extends Error {
  readonly from: TaskStatus;
  readonly to: TaskStatus;

  constructor(from: TaskStatus, to: TaskStatus) {
    super(`Invalid task status transition: ${from} -> ${to}`);
    this.name = "TaskTransitionError";
    this.from = from;
    this.to = to;
  }
}

export function assertTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransitionTask(from, to)) {
    throw new TaskTransitionError(from, to);
  }
}

export const TaskEventTypeSchema = z.enum([
  "task.created",
  "task.queued",
  "task.status_changed",
  "agent.started",
  "agent.message",
  "agent.usage",
  "plan.created",
  "tool.requested",
  "approval.required",
  "tool.started",
  "tool.completed",
  "file.changed",
  "verification.started",
  "verification.failed",
  "verification.passed",
  "review.completed",
  "task.completed",
  "task.failed",
  "task.cancelled",
]);
export type TaskEventType = z.infer<typeof TaskEventTypeSchema>;

export const TaskEventSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().uuid(),
  seq: z.number().int().positive(),
  type: TaskEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime(),
});
export type TaskEvent = z.infer<typeof TaskEventSchema>;

export const TASK_QUEUE_NAME = "devmind-tasks";
export const TASK_JOB_NAME = "task.run";

export const TaskJobDataSchema = z.object({
  taskId: z.string().uuid(),
});
export type TaskJobData = z.infer<typeof TaskJobDataSchema>;

/** Redis pub/sub channel carrying live task events for one task. */
export function taskEventChannel(taskId: string): string {
  return `devmind:task-events:${taskId}`;
}
