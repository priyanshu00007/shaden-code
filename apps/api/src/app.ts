import Fastify from "fastify";
import cors from "@fastify/cors";
import sensible from "@fastify/sensible";
import { z } from "zod";
import type { Env } from "./env.js";

const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().min(1).max(20_000),
  mode: z.enum(["code", "review", "explain", "debug"]).default("code"),
});

const ClientErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(499),
});

export async function createApp(env: Env) {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      redact: ["req.headers.authorization", "*.apiKey", "*.secret"],
    },
    requestIdHeader: "x-request-id",
  });

  await app.register(cors, { origin: false });
  await app.register(sensible);

  app.get("/health", async () => ({
    status: "ok",
    service: "devmind-api",
    timestamp: new Date().toISOString(),
  }));

  app.get("/api/v1", async () => ({
    name: "DevMind AI API",
    version: "0.1.0",
    status: "bootstrap",
  }));

  app.post("/api/v1/tasks", async (request, reply) => {
    const parsed = createTaskSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "REQUEST_ERROR",
        message: "Invalid task payload",
        issues: parsed.error.issues,
      });
    }

    // TODO: authenticate user, authorize project access, persist task,
    // enqueue task and return its durable ID. Never run the agent inline here.
    return reply.code(202).send({
      status: "accepted",
      message: "Task API scaffold is ready; persistence and queue are not implemented.",
      acceptedInput: parsed.data,
    });
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, "request failed");

    const clientError = ClientErrorSchema.safeParse(error);
    const statusCode = clientError.success ? clientError.data.statusCode : 500;

    return reply.code(statusCode).send({
      error: statusCode === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
      message:
        statusCode === 500
          ? "An unexpected error occurred"
          : error instanceof Error
            ? error.message
            : "Request failed",
      requestId: request.id,
    });
  });

  return app;
}
