import { z } from "zod";
import { ProviderIdSchema } from "@devmind/contracts";

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://devmind:devmind_local_only@localhost:5432/devmind?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  WORKSPACE_ROOT: z.string().trim().min(1).default("./.workspaces"),
  TASK_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),

  AGENT_PROVIDER: ProviderIdSchema.default("openai"),
  AGENT_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),

  AGENT_MAX_ITERATIONS: z.coerce.number().int().min(1).max(20).default(6),
  AGENT_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(16).max(32_000).default(2_048),
  AGENT_MAX_TOTAL_TOKENS: z.coerce.number().int().min(100).max(1_000_000).default(40_000),
  AGENT_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(120_000),
  AGENT_MAX_PROMPT_CHARS: z.coerce.number().int().min(1_000).max(200_000).default(24_000),
  AGENT_PROVIDER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(8).default(3),
  AGENT_PROVIDER_RETRY_BASE_MS: z.coerce.number().int().min(0).max(30_000).default(500),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseWorkerEnv(input: NodeJS.ProcessEnv): WorkerEnv {
  return workerEnvSchema.parse(input);
}
