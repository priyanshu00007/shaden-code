import "dotenv/config";
import path from "node:path";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { pino, type Logger } from "pino";
import {
  ProviderError,
  TASK_JOB_NAME,
  TASK_QUEUE_NAME,
  TaskJobDataSchema,
  type ProviderAdapter,
} from "@devmind/contracts";
import { withProviderRetry } from "@devmind/agent-runtime";
import { createProviderFromConfig } from "@devmind/providers";
import { ToolRegistry, createWorkspaceTools, echoTool } from "@devmind/toolkit";
import { InMemoryAuditLog, createPolicyGuard, denyAllApprovals } from "@devmind/policy";
import { LocalWorkspace } from "@devmind/workspace";
import { createPrismaClient, PrismaStore } from "@devmind/database";
import { parseWorkerEnv, type WorkerEnv } from "./env.js";
import { createRedisTaskEventPublisher } from "./events.js";
import { processTask } from "./processor.js";

const env = parseWorkerEnv(process.env);
const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  name: "devmind-worker",
});

/**
 * A misconfigured provider should fail individual tasks, not the whole worker.
 * The key itself is never logged.
 */
function resolveProvider(config: WorkerEnv, log: Logger): ProviderAdapter {
  if (config.AGENT_PROVIDER === "fake" && config.NODE_ENV === "production") {
    throw new Error("AGENT_PROVIDER=fake is not allowed in production");
  }

  try {
    return createProviderFromConfig({
      AGENT_PROVIDER: config.AGENT_PROVIDER,
      AGENT_MODEL: config.AGENT_MODEL,
      OPENAI_BASE_URL: config.OPENAI_BASE_URL,
      OLLAMA_BASE_URL: config.OLLAMA_BASE_URL,
      ...(config.OPENAI_API_KEY ? { OPENAI_API_KEY: config.OPENAI_API_KEY } : {}),
    });
  } catch (error) {
    if (error instanceof ProviderError && error.code === "not_configured") {
      log.warn({ provider: config.AGENT_PROVIDER }, "provider is not configured");
      return {
        id: config.AGENT_PROVIDER,
        model: config.AGENT_MODEL,
        async *streamChat() {
          throw error;
          yield { type: "finished", finishReason: "completed" };
        },
      };
    }
    throw error;
  }
}

const provider = withProviderRetry(resolveProvider(env, logger), {
  maxAttempts: env.AGENT_PROVIDER_MAX_ATTEMPTS,
  baseDelayMs: env.AGENT_PROVIDER_RETRY_BASE_MS,
});
const auditLog = new InMemoryAuditLog();

const prisma = createPrismaClient(env.DATABASE_URL);
const store = new PrismaStore(prisma);

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (error) => logger.error({ err: error }, "worker redis error"));

const publisherRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
publisherRedis.on("error", (error) => logger.error({ err: error }, "worker publisher redis error"));

const publisher = createRedisTaskEventPublisher(publisherRedis);

const worker = new Worker(
  TASK_QUEUE_NAME,
  async (job) => {
    if (job.name !== TASK_JOB_NAME) {
      throw new Error(`Unknown job "${job.name}"`);
    }

    const data = TaskJobDataSchema.parse(job.data);
    logger.info({ taskId: data.taskId, jobId: job.id }, "processing task");

    const workspace = await LocalWorkspace.create(path.resolve(env.WORKSPACE_ROOT, data.taskId));
    const guard = createPolicyGuard({
      grants: ["workspace:read", "workspace:write"],
      environment: env.NODE_ENV,
      audit: auditLog,
      approvals: denyAllApprovals,
    });
    const tools = new ToolRegistry([echoTool, ...createWorkspaceTools(workspace)], guard);

    const result = await processTask(data.taskId, {
      store,
      publisher,
      provider,
      tools,
      budgets: {
        maxIterations: env.AGENT_MAX_ITERATIONS,
        maxTotalTokens: env.AGENT_MAX_TOTAL_TOKENS,
        timeoutMs: env.AGENT_TIMEOUT_MS,
        maxOutputTokens: env.AGENT_MAX_OUTPUT_TOKENS,
        maxPromptChars: env.AGENT_MAX_PROMPT_CHARS,
      },
    });

    logger.info(
      { taskId: data.taskId, status: result.status, processed: result.processed },
      "task job finished",
    );
    return result;
  },
  { connection, concurrency: env.TASK_CONCURRENCY },
);

worker.on("failed", (job, error) => {
  logger.error({ err: error, jobId: job?.id }, "task job failed");
});
worker.on("error", (error) => {
  logger.error({ err: error }, "worker error");
});

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "shutting down worker");
  await worker.close();
  await connection.quit();
  await publisherRedis.quit();
  await prisma.$disconnect();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

logger.info(
  {
    queue: TASK_QUEUE_NAME,
    concurrency: env.TASK_CONCURRENCY,
    provider: provider.id,
    model: provider.model,
  },
  "worker ready",
);
