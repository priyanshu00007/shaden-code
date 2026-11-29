import {
  canTransitionTask,
  isTerminalTaskStatus,
  type ProviderAdapter,
  type TaskEventType,
  type TaskStatus,
} from "@devmind/contracts";
import type { DataStore, TaskEventRecord, TaskRecord, TaskStatusPatch } from "@devmind/database";
import { runAgent, type AgentBudgets, type AgentSink } from "@devmind/agent-runtime";
import type { ToolRegistry } from "@devmind/toolkit";
import type { TaskEventPublisher } from "./events.js";

export interface ProcessTaskDeps {
  store: DataStore;
  publisher: TaskEventPublisher;
  provider: ProviderAdapter;
  tools: ToolRegistry;
  budgets: AgentBudgets;
}

export interface ProcessTaskResult {
  status: TaskStatus;
  processed: boolean;
}

export const VERIFICATION_NOTE =
  "Verification runs in Milestone 4; no commands, tests or sandboxes were executed.";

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

function createSink(deps: ProcessTaskDeps, taskId: string): AgentSink {
  return {
    async appendMessage(message) {
      await deps.store.appendMessage({ taskId, ...message });
    },
    async recordUsage(usage) {
      await deps.store.recordTaskUsage({
        taskId,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        modelCalls: 1,
      });
    },
    async emit(type, payload) {
      const event = await deps.store.appendTaskEvent({ taskId, type, payload });
      await deps.publisher.publish(taskId, event);
    },
    async isCancelled() {
      const latest = await deps.store.findTaskById(taskId);
      return latest === null || latest.status === "cancelled";
    },
  };
}

async function currentStatus(
  deps: ProcessTaskDeps,
  taskId: string,
  fallback: TaskStatus,
): Promise<TaskStatus> {
  const latest = await deps.store.findTaskById(taskId);
  return latest?.status ?? fallback;
}

export async function processTask(
  taskId: string,
  deps: ProcessTaskDeps,
): Promise<ProcessTaskResult> {
  const task = await deps.store.findTaskById(taskId);
  if (!task) {
    throw new Error(`Task ${taskId} not found`);
  }
  if (isTerminalTaskStatus(task.status)) {
    return { status: task.status, processed: false };
  }

  const planning = await transition(
    deps,
    task,
    "planning",
    "task.status_changed",
    { status: "planning" },
    { startedAt: new Date() },
  );
  if (!planning) {
    return { status: await currentStatus(deps, taskId, task.status), processed: false };
  }

  const running = await transition(deps, planning, "running", "task.status_changed", {
    status: "running",
  });
  if (!running) {
    return { status: await currentStatus(deps, taskId, planning.status), processed: false };
  }

  const controller = new AbortController();
  const result = await runAgent({
    taskId,
    projectId: task.projectId,
    prompt: task.prompt,
    mode: task.mode,
    provider: deps.provider,
    tools: deps.tools,
    sink: createSink(deps, taskId),
    budgets: deps.budgets,
    signal: controller.signal,
  });

  if (result.status === "cancelled") {
    return { status: await currentStatus(deps, taskId, "cancelled"), processed: false };
  }

  if (result.status === "failed" || result.status === "budget_exceeded") {
    const errorCode = result.errorCode ?? "AGENT_FAILED";
    const target: TaskStatus = result.status === "failed" ? "failed" : "budget_exceeded";
    const failed = await transition(
      deps,
      running,
      target,
      "task.failed",
      { status: target, code: errorCode, message: result.errorMessage },
      {
        completedAt: new Date(),
        summary: result.summary,
        errorCode,
        errorMessage: result.errorMessage,
      },
    );
    if (!failed) {
      return { status: await currentStatus(deps, taskId, target), processed: false };
    }
    return { status: target, processed: true };
  }

  const verifying = await transition(deps, running, "verifying", "verification.started", {
    status: "verifying",
    note: VERIFICATION_NOTE,
  });
  if (!verifying) {
    return { status: await currentStatus(deps, taskId, running.status), processed: true };
  }

  const completed = await transition(
    deps,
    verifying,
    "completed",
    "task.completed",
    {
      status: "completed",
      summary: result.summary,
      iterations: result.iterations,
      totalTokens: result.totalTokens,
      verification: "not_executed",
    },
    { completedAt: new Date(), summary: result.summary },
  );
  if (!completed) {
    return { status: await currentStatus(deps, taskId, verifying.status), processed: true };
  }

  return { status: "completed", processed: true };
}
