import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createAuthGuard, requireAuth } from "../auth/plugin.js";
import type { AuthService } from "../auth/service.js";
import { parseOrThrow } from "../http-errors.js";
import type { ProjectService } from "../services/project-service.js";
import { toProjectResponse } from "../serializers.js";

const projectParamsSchema = z.object({
  projectId: z.string().uuid(),
});

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2_000).nullable().optional(),
});

const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2_000).nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: "At least one field must be provided",
  });

export async function registerProjectRoutes(
  app: FastifyInstance,
  deps: { auth: AuthService; projects: ProjectService },
): Promise<void> {
  const guard = createAuthGuard(deps.auth);

  app.post("/api/v1/projects", { preHandler: guard }, async (request, reply) => {
    const auth = requireAuth(request);
    const body = parseOrThrow(createProjectSchema, request.body, "Invalid project payload");

    const project = await deps.projects.create(auth.userId, {
      name: body.name,
      description: body.description ?? null,
    });

    return reply.code(201).send({ project: toProjectResponse(project) });
  });

  app.get("/api/v1/projects", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const projects = await deps.projects.list(auth.userId);
    return { projects: projects.map(toProjectResponse) };
  });

  app.get("/api/v1/projects/:projectId", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const { projectId } = parseOrThrow(projectParamsSchema, request.params, "Invalid project id");

    const project = await deps.projects.get(auth.userId, projectId);
    return { project: toProjectResponse(project) };
  });

  app.patch("/api/v1/projects/:projectId", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const { projectId } = parseOrThrow(projectParamsSchema, request.params, "Invalid project id");
    const body = parseOrThrow(updateProjectSchema, request.body, "Invalid project payload");

    const command: { name?: string; description?: string | null } = {};
    if (body.name !== undefined) {
      command.name = body.name;
    }
    if (body.description !== undefined) {
      command.description = body.description;
    }

    const project = await deps.projects.update(auth.userId, projectId, command);
    return { project: toProjectResponse(project) };
  });

  app.delete("/api/v1/projects/:projectId", { preHandler: guard }, async (request, reply) => {
    const auth = requireAuth(request);
    const { projectId } = parseOrThrow(projectParamsSchema, request.params, "Invalid project id");

    await deps.projects.delete(auth.userId, projectId);
    return reply.code(204).send();
  });
}
