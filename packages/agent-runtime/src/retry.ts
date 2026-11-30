import {
  ProviderError,
  type ProviderAdapter,
  type ProviderChatRequest,
  type ProviderStreamEvent,
} from "@devmind/contracts";

export interface ProviderRetryOptions {
  /** Total attempts, including the first one. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Injectable jitter source in [0, 1]; 1 means no jitter reduction. */
  random?: () => number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function backoffDelay(
  attempt: number,
  options: {
    baseDelayMs: number;
    maxDelayMs: number;
    random: () => number;
  },
): number {
  const exponential = options.baseDelayMs * 2 ** (attempt - 1);
  const capped = Math.min(options.maxDelayMs, exponential);
  const jitter = 0.5 + options.random() / 2;
  return Math.round(capped * jitter);
}

/**
 * Retries transient provider failures with exponential backoff. A stream is
 * only retried before it has produced output: re-running after partial text
 * would duplicate content, so those errors are surfaced instead.
 */
export function withProviderRetry(
  provider: ProviderAdapter,
  options: ProviderRetryOptions,
): ProviderAdapter {
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const maxDelayMs = options.maxDelayMs ?? 8_000;
  const maxAttempts = Math.max(1, options.maxAttempts);

  async function* retryingStream(
    request: ProviderChatRequest,
  ): AsyncGenerator<ProviderStreamEvent> {
    let attempt = 0;

    while (true) {
      attempt += 1;
      let emitted = false;

      try {
        for await (const event of provider.streamChat(request)) {
          emitted = true;
          yield event;
        }
        return;
      } catch (error) {
        const retryable =
          error instanceof ProviderError &&
          error.retryable &&
          error.code !== "aborted" &&
          !request.signal.aborted;

        if (!retryable || emitted || attempt >= maxAttempts) {
          throw error;
        }

        await sleep(
          backoffDelay(attempt, { baseDelayMs: options.baseDelayMs, maxDelayMs, random }),
        );
      }
    }
  }

  return {
    id: provider.id,
    model: provider.model,
    streamChat: (request) => retryingStream(request),
  };
}
