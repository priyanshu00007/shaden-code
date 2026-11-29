import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import { z } from "zod";
import type { Env } from "./env.js";
import { AuthService } from "./auth/service.js";
import { createDefaultDependencies, type AppDependencies } from "./deps.js";
import { HttpError } from "./http-errors.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerTaskRoutes } from "./routes/tasks.js";
import { ProjectService } from "./services/project-service.js";
import { TaskService } from "./services/task-service.js";

const ClientErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(499),
});

export interface CreateAppOptions {
  dependencies?: AppDependencies;
}

export async function createApp(env: Env, options: CreateAppOptions = {}) {
  const dependencies = options.dependencies ?? createDefaultDependencies(env);

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      redact: ["req.headers.authorization", "*.apiKey", "*.secret"],
    },
    requestIdHeader: "x-request-id",
    disableRequestLogging: env.NODE_ENV === "test",
  });

  await app.register(cors, { origin: false });
  await app.register(sensible);
  await app.register(rateLimit, { global: false });

  const auth = new AuthService(dependencies.store, env.SESSION_TTL_HOURS);
  const projects = new ProjectService(dependencies.store);
  const tasks = new TaskService(
    dependencies.store,
    dependencies.taskQueue,
    dependencies.eventPublisher,
  );

  app.get("/health", async () => ({
    status: "ok",
    service: "devmind-api",
    timestamp: new Date().toISOString(),
  }));

  app.get("/api/v1", async () => ({
    name: "DevMind AI API",
    version: "0.2.0",
    status: "milestone-1",
  }));

  await registerAuthRoutes(app, { store: dependencies.store, auth });
  await registerProjectRoutes(app, { auth, projects });
  await registerTaskRoutes(app, {
    auth,
    store: dependencies.store,
    tasks,
    createEventSubscriber: dependencies.createEventSubscriber,
  });

  app.addHook("onClose", async () => {
    await dependencies.close();
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      error: "NOT_FOUND",
      message: "Route not found",
      requestId: request.id,
    }),
  );

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
        requestId: request.id,
      });
    }

    const clientError = ClientErrorSchema.safeParse(error);
    const statusCode = clientError.success ? clientError.data.statusCode : 500;

    if (statusCode === 500) {
      request.log.error({ err: error }, "request failed");
    }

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
