import {
  ProviderError,
  type ProviderAdapter,
  type ProviderMessage,
  type ProviderUsage,
  type TaskEventType,
  type TaskMode,
  type ToolCall,
} from "@devmind/contracts";
import type { ToolRegistry } from "@devmind/toolkit";
import { buildMessages } from "./context.js";

export interface AgentBudgets {
  maxIterations: number;
  maxTotalTokens: number;
  timeoutMs: number;
  maxOutputTokens: number;
  maxPromptChars?: number;
  /** How often to check for cancellation while streaming. 0 disables polling. */
  cancelPollMs?: number;
}

export interface RuntimeMessageInput {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls: ToolCall[] | null;
  toolCallId: string | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

/** Persistence and observability ports owned by the caller (the worker). */
export interface AgentSink {
  appendMessage(message: RuntimeMessageInput): Promise<void>;
  recordUsage(usage: ProviderUsage, meta: { provider: string; model: string }): Promise<void>;
  emit(type: TaskEventType, payload: Record<string, unknown>): Promise<void>;
  isCancelled(): Promise<boolean>;
}

export interface AgentRunInput {
  taskId: string;
  projectId: string;
  prompt: string;
  mode: TaskMode;
  provider: ProviderAdapter;
  tools: ToolRegistry;
  sink: AgentSink;
  budgets: AgentBudgets;
  signal: AbortSignal;
  history?: ProviderMessage[];
}

export type AgentRunStatus = "completed" | "cancelled" | "budget_exceeded" | "failed";

export interface AgentRunResult {
  status: AgentRunStatus;
  summary: string;
  iterations: number;
  totalTokens: number;
  errorCode: string | null;
  errorMessage: string | null;
}

const SUMMARY_LIMIT = 2_000;

function summarize(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return "The agent finished without producing a summary.";
  }
  return trimmed.length > SUMMARY_LIMIT ? `${trimmed.slice(0, SUMMARY_LIMIT)}…` : trimmed;
}

function providerFailureCode(error: ProviderError): string {
  switch (error.code) {
    case "auth":
    case "not_configured":
      return "PROVIDER_NOT_CONFIGURED";
    case "rate_limit":
      return "PROVIDER_RATE_LIMITED";
    case "context_length":
      return "PROVIDER_CONTEXT_LENGTH";
    case "invalid_response":
      return "PROVIDER_INVALID_RESPONSE";
    case "transport":
      return "PROVIDER_UNAVAILABLE";
    case "aborted":
      return "TASK_CANCELLED";
  }
}

export async function runAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const controller = new AbortController();
  const abort = (): void => {
    controller.abort();
  };
  if (input.signal.aborted) {
    controller.abort();
  }
  input.signal.addEventListener("abort", abort, { once: true });

  const pollMs = input.budgets.cancelPollMs ?? 250;
  let watcher: ReturnType<typeof setInterval> | undefined;
  if (pollMs > 0) {
    watcher = setInterval(() => {
      if (controller.signal.aborted) {
        return;
      }
      void input.sink
        .isCancelled()
        .then((cancelled) => {
          if (cancelled) {
            controller.abort();
          }
        })
        .catch(() => {
          // Cancellation is best-effort; a failed check must not abort the run.
        });
    }, pollMs);
    watcher.unref();
  }

  try {
    return await runAgentLoop(input, controller.signal);
  } finally {
    if (watcher) {
      clearInterval(watcher);
    }
    input.signal.removeEventListener("abort", abort);
  }
}

async function runAgentLoop(input: AgentRunInput, signal: AbortSignal): Promise<AgentRunResult> {
  const { budgets, sink, provider, tools } = input;
  const startedAt = Date.now();
  const messages = buildMessages({
    prompt: input.prompt,
    mode: input.mode,
    ...(input.history ? { history: input.history } : {}),
    ...(budgets.maxPromptChars === undefined ? {} : { maxPromptChars: budgets.maxPromptChars }),
  });

  await sink.appendMessage({
    role: "user",
    content: input.prompt,
    toolCalls: null,
    toolCallId: null,
    provider: null,
    model: null,
    inputTokens: null,
    outputTokens: null,
  });
  await sink.emit("agent.started", {
    provider: provider.id,
    model: provider.model,
    mode: input.mode,
    maxIterations: budgets.maxIterations,
    maxTotalTokens: budgets.maxTotalTokens,
  });

  let iterations = 0;
  let totalTokens = 0;

  const finish = (
    status: AgentRunStatus,
    summary: string,
    errorCode: string | null = null,
    errorMessage: string | null = null,
  ): AgentRunResult => ({
    status,
    summary,
    iterations,
    totalTokens,
    errorCode,
    errorMessage,
  });

  while (true) {
    if (iterations >= budgets.maxIterations) {
      return finish(
        "budget_exceeded",
        "The agent reached its iteration budget before finishing.",
        "ITERATION_BUDGET",
        `Stopped after ${iterations} model calls`,
      );
    }
    if (signal.aborted || (await sink.isCancelled())) {
      return finish("cancelled", "The task was cancelled.", "TASK_CANCELLED", null);
    }
    if (Date.now() - startedAt > budgets.timeoutMs) {
      return finish(
        "budget_exceeded",
        "The agent reached its time budget before finishing.",
        "TASK_TIMEOUT",
        `Stopped after ${Date.now() - startedAt}ms`,
      );
    }

    iterations += 1;

    let text = "";
    const toolCalls: ToolCall[] = [];
    let usage: ProviderUsage | null = null;

    try {
      for await (const event of provider.streamChat({
        model: provider.model,
        messages,
        tools: tools.list(),
        maxOutputTokens: budgets.maxOutputTokens,
        signal,
      })) {
        switch (event.type) {
          case "text_delta":
            text += event.text;
            break;
          case "tool_call":
            toolCalls.push(event.toolCall);
            break;
          case "usage":
            usage = event.usage;
            break;
          case "finished":
            break;
        }
      }
    } catch (error) {
      if (signal.aborted) {
        return finish("cancelled", "The task was cancelled.", "TASK_CANCELLED", null);
      }
      if (error instanceof ProviderError && error.code === "aborted") {
        return finish("cancelled", "The task was cancelled.", "TASK_CANCELLED", null);
      }
      if (error instanceof ProviderError) {
        return finish(
          "failed",
          "The model provider call failed.",
          providerFailureCode(error),
          error.message,
        );
      }
      const message = error instanceof Error ? error.message : "Unknown provider failure";
      return finish("failed", "The model provider call failed.", "PROVIDER_ERROR", message);
    }

    if (signal.aborted) {
      return finish("cancelled", "The task was cancelled.", "TASK_CANCELLED", null);
    }

    if (usage) {
      totalTokens += usage.inputTokens + usage.outputTokens;
      await sink.recordUsage(usage, { provider: provider.id, model: provider.model });
      await sink.emit("agent.usage", {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens,
        iteration: iterations,
      });
    }

    const assistantContent = text.trim();
    await sink.appendMessage({
      role: "assistant",
      content: assistantContent,
      toolCalls: toolCalls.length > 0 ? toolCalls : null,
      toolCallId: null,
      provider: provider.id,
      model: provider.model,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
    });
    messages.push({
      role: "assistant",
      content: assistantContent,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    });
    await sink.emit("agent.message", {
      iteration: iterations,
      content: assistantContent,
      toolCalls: toolCalls.map((call) => ({ id: call.id, name: call.name })),
    });

    if (totalTokens > budgets.maxTotalTokens) {
      return finish(
        "budget_exceeded",
        summarize(assistantContent),
        "TOKEN_BUDGET",
        `Used ${totalTokens} tokens, limit ${budgets.maxTotalTokens}`,
      );
    }

    if (toolCalls.length === 0) {
      return finish("completed", summarize(assistantContent));
    }

    for (const call of toolCalls) {
      if (signal.aborted || (await sink.isCancelled())) {
        return finish("cancelled", "The task was cancelled.", "TASK_CANCELLED", null);
      }

      await sink.emit("tool.requested", {
        toolCallId: call.id,
        name: call.name,
        arguments: call.arguments,
      });

      const result = await tools.execute(call.name, call.arguments, {
        taskId: input.taskId,
        projectId: input.projectId,
        // Workspaces arrive in Milestone 3; the task id scopes this run.
        workspaceId: input.taskId,
        signal,
      });

      const content = JSON.stringify(
        result.ok
          ? { ok: true, output: result.output ?? null }
          : { ok: false, error: result.error ?? { code: "TOOL_FAILED", message: "Tool failed" } },
      );

      await sink.appendMessage({
        role: "tool",
        content,
        toolCalls: null,
        toolCallId: call.id,
        provider: null,
        model: null,
        inputTokens: null,
        outputTokens: null,
      });
      messages.push({ role: "tool", content, toolCallId: call.id });
      await sink.emit("tool.completed", {
        toolCallId: call.id,
        name: call.name,
        ok: result.ok,
        output: result.ok ? (result.output ?? null) : null,
        error: result.ok ? null : (result.error ?? null),
      });
    }
  }
}
