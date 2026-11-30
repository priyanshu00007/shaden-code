import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalWorkspace, WorkspacePathError } from "./local-workspace.js";

let baseDir: string;
let workspace: LocalWorkspace;

beforeEach(async () => {
  baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "devmind-workspace-"));
  workspace = await LocalWorkspace.create(baseDir);
});

afterEach(async () => {
  await fs.rm(baseDir, { recursive: true, force: true });
});

describe("local workspace", () => {
  it("writes, reads, lists and patches files inside the root", async () => {
    await workspace.writeFile("src/hello.ts", "const value = 1;\n");

    expect(await workspace.readFile("src/hello.ts")).toBe("const value = 1;\n");
    expect((await workspace.listFiles("src")).map((entry) => entry.path)).toEqual(["src/hello.ts"]);

    await workspace.applyPatch("src/hello.ts", { find: "value = 1", replace: "value = 2" });
    expect(await workspace.readFile("src/hello.ts")).toBe("const value = 2;\n");
  });

  it("searches file contents with bounded results", async () => {
    await workspace.writeFile("a.txt", "needle one\nother\nneedle two\n");
    await workspace.writeFile("b.txt", "needle three\n");

    const hits = await workspace.searchFiles("needle", { maxResults: 2 });

    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ path: "a.txt", line: 1 });
  });

  it("rejects traversal and absolute paths", async () => {
    await expect(workspace.readFile("../secret.txt")).rejects.toBeInstanceOf(WorkspacePathError);
    await expect(workspace.readFile(path.join(baseDir, "secret.txt"))).rejects.toBeInstanceOf(
      WorkspacePathError,
    );
    await expect(workspace.writeFile("a/../../escape.txt", "x")).rejects.toBeInstanceOf(
      WorkspacePathError,
    );
  });

  it("rejects symlinks that escape the root", async () => {
    const outside = path.join(path.dirname(baseDir), `${path.basename(baseDir)}-outside`);
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(outside, "secret.txt"), "secret");
    await fs.symlink(outside, path.join(baseDir, "link"));

    try {
      await expect(workspace.readFile("link/secret.txt")).rejects.toBeInstanceOf(
        WorkspacePathError,
      );
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it("enforces read and write size limits", async () => {
    await workspace.writeFile("big.txt", "x".repeat(100));

    await expect(workspace.readFile("big.txt", 10)).rejects.toBeInstanceOf(WorkspacePathError);
    await expect(workspace.writeFile("small.txt", "x".repeat(100), 10)).rejects.toBeInstanceOf(
      WorkspacePathError,
    );
  });

  it("refuses ambiguous patches", async () => {
    await workspace.writeFile("dup.txt", "same\nsame\n");

    await expect(
      workspace.applyPatch("dup.txt", { find: "same", replace: "other" }),
    ).rejects.toBeInstanceOf(WorkspacePathError);
  });
});
