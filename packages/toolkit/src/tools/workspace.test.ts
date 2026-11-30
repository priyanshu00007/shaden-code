import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryAuditLog, createPolicyGuard, denyAllApprovals } from "@devmind/policy";
import { LocalWorkspace } from "@devmind/workspace";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToolRegistry } from "../registry.js";
import { createWorkspaceTools } from "./workspace.js";

let baseDir: string;
let audit: InMemoryAuditLog;
const context = {
  taskId: "33333333-3333-4333-8333-333333333333",
  projectId: "44444444-4444-4444-8444-444444444444",
  workspaceId: "workspace",
  signal: new AbortController().signal,
};

function registryFor(grants: ("workspace:read" | "workspace:write")[], workspace: LocalWorkspace) {
  return new ToolRegistry(
    createWorkspaceTools(workspace),
    createPolicyGuard({
      grants,
      environment: "test",
      audit,
      approvals: denyAllApprovals,
    }),
  );
}

beforeEach(async () => {
  baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "devmind-tools-"));
  audit = new InMemoryAuditLog();
});

afterEach(async () => {
  await fs.rm(baseDir, { recursive: true, force: true });
});

describe("workspace tools", () => {
  it("writes and patches a file when the scope is granted", async () => {
    const workspace = await LocalWorkspace.create(baseDir);
    const registry = registryFor(["workspace:read", "workspace:write"], workspace);

    const written = await registry.execute(
      "write_file",
      { path: "src/app.ts", content: "const x = 1;\n" },
      context,
    );
    expect(written.ok).toBe(true);

    const patched = await registry.execute(
      "apply_patch",
      { path: "src/app.ts", find: "x = 1", replace: "x = 2" },
      context,
    );
    expect(patched.ok).toBe(true);
    expect(await fs.readFile(path.join(baseDir, "src", "app.ts"), "utf8")).toBe("const x = 2;\n");
    expect(audit.list(context.taskId)).toHaveLength(2);
  });

  it("denies writes without the scope and audits the denial", async () => {
    const workspace = await LocalWorkspace.create(baseDir);
    const registry = registryFor(["workspace:read"], workspace);

    const result = await registry.execute(
      "write_file",
      { path: "blocked.ts", content: "x" },
      context,
    );

    expect(result).toMatchObject({ ok: false, error: { code: "MISSING_SCOPE" } });
    await expect(fs.stat(path.join(baseDir, "blocked.ts"))).rejects.toThrow();
    expect(audit.list(context.taskId)).toMatchObject([{ ok: false, tool: "write_file" }]);
  });

  it("rejects path traversal from a model tool call", async () => {
    const workspace = await LocalWorkspace.create(baseDir);
    const registry = registryFor(["workspace:read", "workspace:write"], workspace);

    const result = await registry.execute("read_file", { path: "../secret.txt" }, context);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("TOOL_FAILED");
  });
});
