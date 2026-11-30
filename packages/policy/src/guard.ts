import { InMemoryAuditLog, type AuditSink } from "./audit.js";
import {
  DEFAULT_TOOL_POLICY,
  evaluatePolicy,
  type ApprovalState,
  type Environment,
  type PermissionScope,
  type PolicyDecision,
  type ToolPolicy,
} from "./policy.js";

export type ApprovalResolver = (key: string) => Promise<ApprovalState>;

/** No approval UI exists yet: high and critical tools stay blocked. */
export const denyAllApprovals: ApprovalResolver = async () => "denied";

export interface GuardContext {
  taskId: string;
  projectId: string;
  workspaceId: string;
  signal: AbortSignal;
}

export interface GuardOptions {
  grants: readonly PermissionScope[];
  environment: Environment;
  audit: AuditSink;
  approvals: ApprovalResolver;
}

export interface GuardTool {
  name: string;
  policy?: ToolPolicy;
}

export interface GuardOutcome {
  tool: GuardTool;
  context: GuardContext;
  decision: PolicyDecision;
  ok: boolean;
  errorCode?: string;
}

export function createPolicyGuard(options: GuardOptions) {
  const policyOf = (tool: GuardTool): ToolPolicy => tool.policy ?? DEFAULT_TOOL_POLICY;

  const record = async (outcome: GuardOutcome): Promise<void> => {
    const policy = policyOf(outcome.tool);
    await options.audit.append(
      InMemoryAuditLog.createRecord({
        taskId: outcome.context.taskId,
        projectId: outcome.context.projectId,
        tool: outcome.tool.name,
        scopes: policy.scopes,
        risk: policy.risk,
        decision: outcome.decision.code,
        ok: outcome.ok,
        ...(outcome.errorCode === undefined ? {} : { errorCode: outcome.errorCode }),
      }),
    );
  };

  return {
    async authorize(tool: GuardTool, context: GuardContext): Promise<PolicyDecision> {
      const policy = policyOf(tool);
      const key = `${context.taskId}:${context.workspaceId}:${tool.name}`;
      const approval = await options.approvals(key);
      return evaluatePolicy({
        policy,
        grants: options.grants,
        environment: options.environment,
        approval,
      });
    },
    async recordApprovalDenial(
      tool: GuardTool,
      context: GuardContext,
      decision: PolicyDecision,
    ): Promise<void> {
      await record({ tool, context, decision, ok: false, errorCode: decision.code });
    },
    async recordExecution(outcome: GuardOutcome): Promise<void> {
      await record(outcome);
    },
  };
}

export type PolicyGuard = ReturnType<typeof createPolicyGuard>;
