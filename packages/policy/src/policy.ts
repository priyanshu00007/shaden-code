import { z } from "zod";

export const EnvironmentSchema = z.enum(["development", "test", "production"]);
export type Environment = z.infer<typeof EnvironmentSchema>;

export const PermissionScopeSchema = z.enum([
  "workspace:read",
  "workspace:write",
  "git:read",
  "git:write",
  "test:run",
  "shell:run",
  "network:restricted",
  "secrets:use",
  "deployment:preview",
  "deployment:production",
]);
export type PermissionScope = z.infer<typeof PermissionScopeSchema>;

export const RiskClassSchema = z.enum(["low", "medium", "high", "critical"]);
export type RiskClass = z.infer<typeof RiskClassSchema>;

export interface ToolPolicy {
  scopes: readonly PermissionScope[];
  risk: RiskClass;
  approvalRequired?: boolean;
}

export type ApprovalState = "none" | "approved" | "denied";

export type PolicyCode =
  "OK" | "MISSING_SCOPE" | "APPROVAL_REQUIRED" | "APPROVAL_DENIED" | "PRODUCTION_RISK";

export interface PolicyDecision {
  allowed: boolean;
  requiresApproval: boolean;
  code: PolicyCode;
  reason: string;
}

export const DEFAULT_TOOL_POLICY: ToolPolicy = { scopes: [], risk: "low" };

/**
 * Deny by default. A model instruction can never add a scope or skip approval;
 * only the caller-supplied grants and approval state can do that.
 */
export function evaluatePolicy(input: {
  policy: ToolPolicy;
  grants: readonly PermissionScope[];
  environment: Environment;
  approval?: ApprovalState;
}): PolicyDecision {
  for (const scope of input.policy.scopes) {
    if (!input.grants.includes(scope)) {
      return {
        allowed: false,
        requiresApproval: false,
        code: "MISSING_SCOPE",
        reason: `Missing required scope: ${scope}`,
      };
    }
  }

  const requiresApproval =
    input.policy.approvalRequired === true ||
    input.policy.risk === "high" ||
    input.policy.risk === "critical" ||
    (input.environment === "production" && input.policy.risk !== "low");

  if (requiresApproval) {
    if (input.approval === "denied") {
      return {
        allowed: false,
        requiresApproval: true,
        code: "APPROVAL_DENIED",
        reason: "A human denied this tool call",
      };
    }
    if (input.approval !== "approved") {
      return {
        allowed: false,
        requiresApproval: true,
        code: "APPROVAL_REQUIRED",
        reason: "This tool call requires human approval",
      };
    }
  }

  if (input.environment === "production" && input.policy.risk === "critical") {
    return {
      allowed: false,
      requiresApproval: true,
      code: "PRODUCTION_RISK",
      reason: "Critical tools are not allowed in production",
    };
  }

  return { allowed: true, requiresApproval: false, code: "OK", reason: "Allowed" };
}
