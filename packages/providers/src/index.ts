import { z } from "zod";
import { ProviderError, ProviderIdSchema, type ProviderAdapter } from "@devmind/contracts";
import { createFakeProvider } from "./fake.js";
import { createOllamaProvider } from "./ollama.js";
import { createOpenAiProvider } from "./openai.js";

export { createFakeProvider } from "./fake.js";
export type { FakeProviderOptions, FakeTurn } from "./fake.js";
export { createOllamaProvider } from "./ollama.js";
export type { OllamaProviderConfig } from "./ollama.js";
export { createOpenAiProvider } from "./openai.js";
export type { OpenAiProviderConfig } from "./openai.js";

export const providerConfigSchema = z.object({
  AGENT_PROVIDER: ProviderIdSchema.default("openai"),
  AGENT_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
});

export type ProviderConfig = z.infer<typeof providerConfigSchema>;

/**
 * Missing credentials are reported as a provider error at task time instead of
 * crashing the worker, so one misconfigured task cannot take the queue down.
 */
export function createProviderFromConfig(config: ProviderConfig): ProviderAdapter {
  switch (config.AGENT_PROVIDER) {
    case "openai": {
      if (!config.OPENAI_API_KEY) {
        throw new ProviderError(
          "not_configured",
          "OPENAI_API_KEY is not set; configure a provider or use AGENT_PROVIDER=ollama",
        );
      }
      return createOpenAiProvider({
        apiKey: config.OPENAI_API_KEY,
        baseUrl: config.OPENAI_BASE_URL,
        model: config.AGENT_MODEL,
      });
    }
    case "ollama":
      return createOllamaProvider({
        baseUrl: config.OLLAMA_BASE_URL,
        model: config.AGENT_MODEL,
      });
    case "fake":
      return createFakeProvider({ model: config.AGENT_MODEL });
  }
}
