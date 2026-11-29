import {
  canTransitionTask,
  isTerminalTaskStatus,
  type TaskEventType,
  type TaskStatus,
} from "@devmind/contracts";
import type { DataStore, TaskEventRecord, TaskRecord, TaskStatusPatch } from "@devmind/database";
import type { TaskEventPublisher } from "./events.js";

export interface ProcessTaskDeps {
  store: DataStore;
  publisher: TaskEventPublisher;
  stepDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ProcessTaskResult {
  status: TaskStatus;
  processed: boolean;
}

interface PipelineStep {
  status: TaskStatus;
  eventType: TaskEventType;
  note: string;
}

/**
 * Milestone 1 has no agent runtime yet. These stages exercise the real task
 * lifecycle, persistence and streaming path with an explicit placeholder note,
 * so the plumbing is verifiable before model calls are added.
 */
const PIPELINE: readonly PipelineStep[] = [
  {
    status: "planning",
    eventType: "task.status_changed",
    note: "Task loaded. Planning is a placeholder until the agent runtime lands.",
  },
  {
    status: "running",
    eventType: "task.status_changed",
    note: "Placeholder run: no model calls or tools are executed in Milestone 1.",
  },
  {
    status: "verifying",
    eventType: "task.status_changed",
    note: "Placeholder verification: no commands are executed in Milestone 1.",
  },
];

export const PLACEHOLDER_SUMMARY =
  "Milestone 1 placeholder run finished. No agent, tool or verification work was executed.";

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function transition(
  deps: ProcessTaskDeps,
  task: TaskRecord,
  to: TaskStatus,
  type: TaskEventType,
  payload: Record<string, unknown>,
  patch?: TaskStatusPatch,
): Promise<TaskRecord | null> {
  if (!canTransitionTask(task.status, to)) {
    throw new Error(`Cannot move task ${task.id} from ${task.status} to ${to}`);
  }

  const updated = await deps.store.updateTaskStatus({
    taskId: task.id,
    expectedStatuses: [task.status],
    status: to,
    ...(patch ? { patch } : {}),
  });

  if (!updated) {
    return null;
  }

  const event: TaskEventRecord = await deps.store.appendTaskEvent({
    taskId: task.id,
    type,
    payload,
  });
  await deps.publisher.publish(task.id, event);

  return updated;
}

export async function processTask(
  taskId: string,
  deps: ProcessTaskDeps,
): Promise<ProcessTaskResult> {
  const sleep = deps.sleep ?? defaultSleep;
  const delay = deps.stepDelayMs ?? 0;

  const task = await deps.store.findTaskById(taskId);
  if (!task) {
    throw new Error(`Task ${taskId} not found`);
  }
  if (isTerminalTaskStatus(task.status)) {
    return { status: task.status, processed: false };
  }

  for (const step of PIPELINE) {
    const latest = await deps.store.findTaskById(taskId);
    if (!latest) {
      throw new Error(`Task ${taskId} disappeared while processing`);
    }
    if (isTerminalTaskStatus(latest.status)) {
      return { status: latest.status, processed: false };
    }

    const next = await transition(
      deps,
      latest,
      step.status,
      step.eventType,
      { status: step.status, note: step.note },
      step.status === "planning" ? { startedAt: new Date() } : undefined,
    );

    if (!next) {
      const current = await deps.store.findTaskById(taskId);
      return { status: current?.status ?? "failed", processed: false };
    }

    if (delay > 0) {
      await sleep(delay);
    }
  }

  const latest = await deps.store.findTaskById(taskId);
  if (!latest) {
    throw new Error(`Task ${taskId} disappeared while processing`);
  }
  if (isTerminalTaskStatus(latest.status)) {
    return { status: latest.status, processed: false };
  }

  const completed = await transition(
    deps,
    latest,
    "completed",
    "task.completed",
    { status: "completed", summary: PLACEHOLDER_SUMMARY, placeholder: true },
    { completedAt: new Date(), summary: PLACEHOLDER_SUMMARY },
  );

  if (!completed) {
    const current = await deps.store.findTaskById(taskId);
    return { status: current?.status ?? "failed", processed: false };
  }

  return { status: "completed", processed: true };
}
