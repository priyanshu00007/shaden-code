import { describe, expect, it } from "vitest";
import { ProviderError, type ProviderStreamEvent } from "@devmind/contracts";
import { createOllamaProvider } from "./ollama.js";
import { createOpenAiProvider } from "./openai.js";

function streamResponse(body: string, init: ResponseInit = {}): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    }),
    { status: 200, ...init },
  );
}

function sse(events: unknown[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
}

async function collect(iterable: AsyncIterable<ProviderStreamEvent>) {
  const events: ProviderStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

const request = {
  model: "test-model",
  messages: [{ role: "user" as const, content: "hello" }],
  tools: [{ name: "echo", description: "echo", inputSchema: { type: "object" } }],
  maxOutputTokens: 128,
  signal: new AbortController().signal,
};

describe("OpenAI adapter", () => {
  it("streams text, usage and completion", async () => {
    const fetchImpl: typeof fetch = async () =>
      streamResponse(
        sse([
          { choices: [{ delta: { content: "Hel" } }] },
          { choices: [{ delta: { content: "lo" } }] },
          { choices: [{ delta: {}, finish_reason: "stop" }] },
          { choices: [], usage: { prompt_tokens: 9, completion_tokens: 4 } },
        ]),
      );

    const provider = createOpenAiProvider({
      apiKey: "test-key",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });
    const events = await collect(provider.streamChat(request));

    expect(events).toEqual([
      { type: "text_delta", text: "Hel" },
      { type: "text_delta", text: "lo" },
      { type: "usage", usage: { inputTokens: 9, outputTokens: 4 } },
      { type: "finished", finishReason: "completed" },
    ]);
  });

  it("accumulates streamed tool-call arguments", async () => {
    const fetchImpl: typeof fetch = async () =>
      streamResponse(
        sse([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: "call_1", function: { name: "echo", arguments: '{"mess' } },
                  ],
                },
              },
            ],
          },
          {
            choices: [
              {
                delta: { tool_calls: [{ index: 0, function: { arguments: 'age":"hi"}' } }] },
                finish_reason: "tool_calls",
              },
            ],
          },
        ]),
      );

    const provider = createOpenAiProvider({
      apiKey: "test-key",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });
    const events = await collect(provider.streamChat(request));
    const toolCall = events.find((event) => event.type === "tool_call");

    expect(toolCall).toEqual({
      type: "tool_call",
      toolCall: { id: "call_1", name: "echo", arguments: { message: "hi" } },
    });
  });

  it("maps authentication failures without leaking the key", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("invalid api key sk-secret-value", { status: 401 });

    const provider = createOpenAiProvider({
      apiKey: "sk-secret-value",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });

    await expect(collect(provider.streamChat(request))).rejects.toMatchObject({
      code: "auth",
    });

    try {
      await collect(provider.streamChat(request));
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as Error).message).not.toContain("sk-secret-value");
    }
  });

  it("maps rate limits as retryable", async () => {
    const fetchImpl: typeof fetch = async () => new Response("slow down", { status: 429 });

    const provider = createOpenAiProvider({
      apiKey: "test-key",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });

    await expect(collect(provider.streamChat(request))).rejects.toMatchObject({
      code: "rate_limit",
      retryable: true,
    });
  });

  it("rejects malformed tool arguments", async () => {
    const fetchImpl: typeof fetch = async () =>
      streamResponse(
        sse([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: "call_1", function: { name: "echo", arguments: "not-json" } },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          },
        ]),
      );

    const provider = createOpenAiProvider({
      apiKey: "test-key",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });

    await expect(collect(provider.streamChat(request))).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("reports an already-aborted request as aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl: typeof fetch = async () => {
      throw new DOMException("aborted", "AbortError");
    };

    const provider = createOpenAiProvider({
      apiKey: "test-key",
      baseUrl: "https://fake.local/v1",
      model: "test-model",
      fetchImpl,
    });

    await expect(
      collect(provider.streamChat({ ...request, signal: controller.signal })),
    ).rejects.toMatchObject({ code: "aborted" });
  });
});

describe("Ollama adapter", () => {
  it("streams text and final usage", async () => {
    const ndjson = [
      { message: { content: "Hi " }, done: false },
      { message: { content: "there" }, done: false },
      { message: { content: "" }, done: true, prompt_eval_count: 7, eval_count: 3 },
    ]
      .map((chunk) => `${JSON.stringify(chunk)}\n`)
      .join("");

    const fetchImpl: typeof fetch = async () => streamResponse(ndjson);
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "llama3.2",
      fetchImpl,
    });

    const events = await collect(provider.streamChat(request));

    expect(events).toEqual([
      { type: "text_delta", text: "Hi " },
      { type: "text_delta", text: "there" },
      { type: "usage", usage: { inputTokens: 7, outputTokens: 3 } },
      { type: "finished", finishReason: "completed" },
    ]);
  });

  it("normalizes tool calls", async () => {
    const ndjson = `${JSON.stringify({
      message: {
        content: "",
        tool_calls: [{ function: { name: "echo", arguments: { message: "hey" } } }],
      },
      done: true,
      prompt_eval_count: 5,
      eval_count: 2,
    })}\n`;

    const fetchImpl: typeof fetch = async () => streamResponse(ndjson);
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "llama3.2",
      fetchImpl,
    });

    const events = await collect(provider.streamChat(request));

    expect(events).toContainEqual({
      type: "tool_call",
      toolCall: { id: "ollama_call_1", name: "echo", arguments: { message: "hey" } },
    });
    expect(events.at(-1)).toEqual({ type: "finished", finishReason: "tool_calls" });
  });
});
