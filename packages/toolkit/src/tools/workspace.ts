import { z } from "zod";
import type { Workspace } from "@devmind/workspace";
import { defineTool } from "../tool.js";
import type { Tool } from "../tool.js";

const pathSchema = z.string().trim().min(1).max(500);
const contentSchema = z.string().max(32_000);

const listInput = z.object({ path: pathSchema.default(".") });
const readInput = z.object({ path: pathSchema });
const searchInput = z.object({
  query: z.string().trim().min(1).max(200),
  path: pathSchema.optional(),
});
const writeInput = z.object({ path: pathSchema, content: contentSchema });
const patchInput = z.object({
  path: pathSchema,
  find: z.string().min(1).max(32_000),
  replace: contentSchema,
});

const readPolicy = { scopes: ["workspace:read" as const], risk: "low" as const };
const writePolicy = { scopes: ["workspace:write" as const], risk: "medium" as const };

/** File tools only. No shell, network, git-write or secret capability exists here. */
export function createWorkspaceTools(workspace: Workspace): Tool[] {
  return [
    defineTool<z.infer<typeof listInput>>({
      name: "list_files",
      description: "List files and directories inside the task workspace.",
      inputSchema: listInput,
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        properties: { path: { type: "string", maxLength: 500 } },
      },
      timeoutMs: 5_000,
      policy: readPolicy,
      async run(input) {
        return { entries: await workspace.listFiles(input.path) };
      },
    }),

    defineTool<z.infer<typeof readInput>>({
      name: "read_file",
      description: "Read a bounded UTF-8 file from the task workspace.",
      inputSchema: readInput,
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["path"],
        properties: { path: { type: "string", minLength: 1, maxLength: 500 } },
      },
      timeoutMs: 5_000,
      policy: readPolicy,
      async run(input) {
        return { content: await workspace.readFile(input.path) };
      },
    }),

    defineTool<z.infer<typeof searchInput>>({
      name: "search_files",
      description: "Search file contents in the workspace with bounded results.",
      inputSchema: searchInput,
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200 },
          path: { type: "string", maxLength: 500 },
        },
      },
      timeoutMs: 5_000,
      policy: readPolicy,
      async run(input) {
        return {
          hits: await workspace.searchFiles(
            input.query,
            input.path === undefined ? {} : { path: input.path },
          ),
        };
      },
    }),

    defineTool<z.infer<typeof writeInput>>({
      name: "write_file",
      description: "Write a bounded UTF-8 file inside the task workspace.",
      inputSchema: writeInput,
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["path", "content"],
        properties: {
          path: { type: "string", minLength: 1, maxLength: 500 },
          content: { type: "string", maxLength: 32000 },
        },
      },
      timeoutMs: 5_000,
      policy: writePolicy,
      async run(input) {
        await workspace.writeFile(input.path, input.content);
        return { path: input.path, bytes: input.content.length };
      },
    }),

    defineTool<z.infer<typeof patchInput>>({
      name: "apply_patch",
      description: "Replace one exact, unique block of text in a workspace file.",
      inputSchema: patchInput,
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["path", "find", "replace"],
        properties: {
          path: { type: "string", minLength: 1, maxLength: 500 },
          find: { type: "string", minLength: 1, maxLength: 32000 },
          replace: { type: "string", maxLength: 32000 },
        },
      },
      timeoutMs: 5_000,
      policy: writePolicy,
      async run(input) {
        await workspace.applyPatch(input.path, { find: input.find, replace: input.replace });
        return { path: input.path, applied: true };
      },
    }),
  ];
}
