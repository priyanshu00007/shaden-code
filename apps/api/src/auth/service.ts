import { createHash, randomBytes } from "node:crypto";
import type { DataStore, OrganizationSummary, PublicUser } from "@devmind/database";
import { HttpError, isUniqueConstraintError } from "../http-errors.js";
import { uniqueSlug } from "../lib/identifiers.js";
import { hashPassword, verifyPassword } from "./password.js";

export interface AuthContext {
  userId: string;
  sessionId: string;
}

export interface SessionToken {
  token: string;
  expiresAt: Date;
}

export interface AuthResult {
  user: PublicUser;
  organization: OrganizationSummary;
  session: SessionToken;
}

/** A well-formed but unusable hash so login timing does not reveal unknown emails. */
const DUMMY_HASH = [
  "scrypt",
  16_384,
  8,
  1,
  Buffer.alloc(16).toString("base64"),
  Buffer.alloc(64).toString("base64"),
].join("$");

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class AuthService {
  constructor(
    private readonly store: DataStore,
    private readonly sessionTtlHours: number,
  ) {}

  async register(input: {
    email: string;
    password: string;
    organizationName: string;
  }): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);

    try {
      const { user, organization } = await this.store.createAccount({
        email,
        passwordHash,
        organizationName: input.organizationName,
        organizationSlug: uniqueSlug(input.organizationName),
      });
      const session = await this.issueSession(user.id);
      return { user, organization, session };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists");
      }
      throw error;
    }
  }

  async login(input: { email: string; password: string }): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const user = await this.store.findUserByEmail(email);
    const passwordMatches = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !passwordMatches) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const organization = await this.store.findPrimaryOrganization(user.id);
    if (!organization) {
      throw new HttpError(403, "NO_ORGANIZATION", "Account is not attached to an organization");
    }

    const session = await this.issueSession(user.id);
    return {
      user: { id: user.id, email: user.email, createdAt: user.createdAt },
      organization,
      session,
    };
  }

  async authenticate(token: string): Promise<AuthContext | null> {
    const session = await this.store.findSessionByTokenHash(hashSessionToken(token));
    if (!session) {
      return null;
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.store.deleteSession(session.id);
      return null;
    }

    const user = await this.store.findUserById(session.userId);
    if (!user) {
      await this.store.deleteSession(session.id);
      return null;
    }

    return { userId: user.id, sessionId: session.id };
  }

  async logout(sessionId: string): Promise<void> {
    await this.store.deleteSession(sessionId);
  }

  private async issueSession(userId: string): Promise<SessionToken> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + this.sessionTtlHours * 60 * 60 * 1000);

    await this.store.createSession({
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt,
    });

    return { token, expiresAt };
  }
}
