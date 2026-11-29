import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().max(65_535).default(3001),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://devmind:devmind_local_only@localhost:5432/devmind?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(2160).default(168),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(input: NodeJS.ProcessEnv): Env {
  return envSchema.parse(input);
}
