import { ProviderError } from "@devmind/contracts";

/** Yields complete lines from a byte stream, tolerating CRLF and split chunks. */
export async function* iterateLines(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      if (signal.aborted) {
        throw new ProviderError("aborted", "Provider stream aborted");
      }

      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).replace(/\r$/, "");
        buffer = buffer.slice(newlineIndex + 1);
        yield line;
        newlineIndex = buffer.indexOf("\n");
      }
    }

    const remainder = (buffer + decoder.decode()).replace(/\r$/, "");
    if (remainder.length > 0) {
      yield remainder;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 500);
  } catch {
    return "";
  }
}

export function mapHttpError(status: number, body: string): ProviderError {
  if (status === 401 || status === 403) {
    return new ProviderError("auth", `Provider rejected the credentials (${status})`, {
      status,
    });
  }
  if (status === 429) {
    return new ProviderError("rate_limit", "Provider rate limit reached", {
      retryable: true,
      status,
    });
  }
  if (status >= 500) {
    return new ProviderError("transport", `Provider returned ${status}`, {
      retryable: true,
      status,
    });
  }
  if (/context length|too many tokens|context_length/i.test(body)) {
    return new ProviderError("context_length", "Prompt exceeded the model context window", {
      status,
    });
  }
  return new ProviderError("transport", `Provider returned ${status}: ${body.slice(0, 200)}`, {
    status,
  });
}
