import { z } from "zod";

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://devmind:devmind_local_only@localhost:5432/devmind?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  TASK_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  TASK_STEP_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(400),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseWorkerEnv(input: NodeJS.ProcessEnv): WorkerEnv {
  return workerEnvSchema.parse(input);
}
