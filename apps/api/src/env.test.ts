import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

describe("parseEnv", () => {
  it("applies safe defaults when no variables are set", () => {
    expect(parseEnv({})).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3001,
      DATABASE_URL: "postgresql://devmind:devmind_local_only@localhost:5432/devmind?schema=public",
      REDIS_URL: "redis://localhost:6379",
      SESSION_TTL_HOURS: 168,
    });
  });

  it("coerces a numeric PORT string", () => {
    expect(parseEnv({ PORT: "4100" }).PORT).toBe(4100);
  });

  it("coerces the session TTL and rejects a non-positive value", () => {
    expect(parseEnv({ SESSION_TTL_HOURS: "24" }).SESSION_TTL_HOURS).toBe(24);
    expect(() => parseEnv({ SESSION_TTL_HOURS: "0" })).toThrow();
  });

  it("rejects an unsupported NODE_ENV", () => {
    expect(() => parseEnv({ NODE_ENV: "staging" })).toThrow();
  });

  it("rejects an out-of-range PORT", () => {
    expect(() => parseEnv({ PORT: "70000" })).toThrow();
  });
});
