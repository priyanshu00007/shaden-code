import type { FastifyRequest } from "fastify";
import { HttpError } from "../http-errors.js";
import type { AuthContext, AuthService } from "./service.js";

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function readBearerToken(header: string | undefined): string | null {
  if (!header) {
    return null;
  }
  const [scheme, value] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !value) {
    return null;
  }
  return value;
}

export function createAuthGuard(auth: AuthService) {
  return async (request: FastifyRequest): Promise<void> => {
    request.auth = null;

    const token = readBearerToken(request.headers.authorization);
    if (!token) {
      throw new HttpError(401, "UNAUTHORIZED", "A bearer token is required");
    }

    const context = await auth.authenticate(token);
    if (!context) {
      throw new HttpError(401, "UNAUTHORIZED", "Session is invalid or expired");
    }

    request.auth = context;
  };
}

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) {
    throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  }
  return request.auth;
}
