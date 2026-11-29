import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DataStore } from "@devmind/database";
import { createAuthGuard, requireAuth } from "../auth/plugin.js";
import type { AuthService } from "../auth/service.js";
import { HttpError, parseOrThrow } from "../http-errors.js";
import { toOrganizationResponse, toUserResponse } from "../serializers.js";

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const passwordSchema = z.string().min(12).max(200);

const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  organizationName: z.string().trim().min(2).max(80),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

const authRateLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; auth: AuthService },
): Promise<void> {
  const guard = createAuthGuard(deps.auth);

  app.post("/api/v1/auth/register", { config: authRateLimit }, async (request, reply) => {
    const body = parseOrThrow(registerSchema, request.body, "Invalid registration payload");
    const result = await deps.auth.register(body);

    return reply.code(201).send({
      token: result.session.token,
      expiresAt: result.session.expiresAt.toISOString(),
      user: toUserResponse(result.user),
      organization: toOrganizationResponse(result.organization),
    });
  });

  app.post("/api/v1/auth/login", { config: authRateLimit }, async (request, reply) => {
    const body = parseOrThrow(loginSchema, request.body, "Invalid login payload");
    const result = await deps.auth.login(body);

    return reply.code(200).send({
      token: result.session.token,
      expiresAt: result.session.expiresAt.toISOString(),
      user: toUserResponse(result.user),
      organization: toOrganizationResponse(result.organization),
    });
  });

  app.post("/api/v1/auth/logout", { preHandler: guard }, async (request, reply) => {
    const auth = requireAuth(request);
    await deps.auth.logout(auth.sessionId);
    return reply.code(204).send();
  });

  app.get("/api/v1/auth/me", { preHandler: guard }, async (request) => {
    const auth = requireAuth(request);
    const user = await deps.store.findUserById(auth.userId);
    if (!user) {
      throw new HttpError(401, "UNAUTHORIZED", "Session user no longer exists");
    }

    const organizations = await deps.store.listOrganizationsForUser(auth.userId);
    return {
      user: toUserResponse(user),
      organizations: organizations.map(toOrganizationResponse),
    };
  });
}
