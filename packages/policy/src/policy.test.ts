import { describe, expect, it } from "vitest";
import { evaluatePolicy } from "./policy.js";

const readOnly = { scopes: ["workspace:read" as const], risk: "low" as const };
const write = { scopes: ["workspace:write" as const], risk: "medium" as const };
const danger = { scopes: ["shell:run" as const], risk: "high" as const };

describe("policy evaluation", () => {
  it("denies when a required scope is missing", () => {
    const decision = evaluatePolicy({
      policy: readOnly,
      grants: [],
      environment: "development",
    });

    expect(decision).toMatchObject({ allowed: false, code: "MISSING_SCOPE" });
  });

  it("allows low-risk work in development when granted", () => {
    const decision = evaluatePolicy({
      policy: readOnly,
      grants: ["workspace:read"],
      environment: "development",
    });

    expect(decision).toMatchObject({ allowed: true, code: "OK" });
  });

  it("allows medium-risk edits in a local workspace", () => {
    const decision = evaluatePolicy({
      policy: write,
      grants: ["workspace:read", "workspace:write"],
      environment: "test",
    });

    expect(decision).toMatchObject({ allowed: true, code: "OK" });
  });

  it("requires approval for high-risk tools even when granted", () => {
    const decision = evaluatePolicy({
      policy: danger,
      grants: ["shell:run"],
      environment: "development",
    });

    expect(decision).toMatchObject({
      allowed: false,
      requiresApproval: true,
      code: "APPROVAL_REQUIRED",
    });

    expect(
      evaluatePolicy({
        policy: danger,
        grants: ["shell:run"],
        environment: "development",
        approval: "approved",
      }).allowed,
    ).toBe(true);
  });

  it("blocks medium-risk tools in production until approved", () => {
    const decision = evaluatePolicy({
      policy: write,
      grants: ["workspace:write"],
      environment: "production",
    });

    expect(decision).toMatchObject({ allowed: false, requiresApproval: true });
  });

  it("never allows critical tools in production", () => {
    const decision = evaluatePolicy({
      policy: { scopes: [], risk: "critical" },
      grants: [],
      environment: "production",
      approval: "approved",
    });

    expect(decision).toMatchObject({ allowed: false, code: "PRODUCTION_RISK" });
  });
});
