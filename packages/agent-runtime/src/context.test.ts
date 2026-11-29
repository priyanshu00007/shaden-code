import { describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_PROMPT, buildMessages } from "./context.js";

describe("context builder", () => {
  it("puts policy first and the prompt last", () => {
    const messages = buildMessages({ prompt: "Fix the bug", mode: "debug" });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain(DEFAULT_SYSTEM_PROMPT);
    expect(messages[0]?.content).toContain("Task mode: debug");
    expect(messages[1]).toEqual({ role: "user", content: "Fix the bug" });
  });

  it("keeps the newest history that fits the budget", () => {
    const history = Array.from({ length: 20 }, (_, index) => ({
      role: "assistant" as const,
      content: `message ${index} ${"x".repeat(50)}`,
    }));

    const messages = buildMessages({
      prompt: "Continue",
      mode: "code",
      history,
      maxPromptChars: 1_200,
    });

    const kept = messages.filter((message) => message.role === "assistant");
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.at(-1)?.content).toContain("message 19");

    const total = messages.reduce((sum, message) => sum + message.content.length, 0);
    expect(total).toBeLessThanOrEqual(1_400);
  });

  it("truncates an oversized prompt from the front", () => {
    const messages = buildMessages({
      prompt: `${"a".repeat(500)}END`,
      mode: "code",
      maxPromptChars: 100,
    });

    const prompt = messages.at(-1)?.content ?? "";
    expect(prompt.length).toBeLessThan(500);
    expect(prompt.endsWith("END")).toBe(true);
    expect(prompt).toContain("[...truncated...]");
  });

  it("supports a custom system prompt", () => {
    const messages = buildMessages({
      prompt: "hi",
      mode: "explain",
      systemPrompt: "Custom policy",
    });

    expect(messages[0]?.content).toContain("Custom policy");
  });
});
