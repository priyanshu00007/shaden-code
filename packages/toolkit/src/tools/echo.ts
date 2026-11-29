import { z } from "zod";
import { defineTool } from "../tool.js";

const echoInputSchema = z.object({
  message: z.string().trim().min(1).max(2_000),
});

/**
 * Mock capability for Milestone 2. It exists only so the agent loop can be
 * proven to request, validate and execute a tool; it has no side effects and
 * no access to the host.
 */
export const echoTool = defineTool<z.infer<typeof echoInputSchema>>({
  name: "echo",
  description: "Return the supplied message unchanged. Mock tool with no side effects.",
  inputSchema: echoInputSchema,
  jsonSchema: {
    type: "object",
    additionalProperties: false,
    required: ["message"],
    properties: {
      message: { type: "string", minLength: 1, maxLength: 2000 },
    },
  },
  timeoutMs: 2_000,
  async run(input) {
    return { echo: input.message };
  },
});
