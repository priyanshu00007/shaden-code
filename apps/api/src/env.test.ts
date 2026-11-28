import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

describe("parseEnv", () => {
  it("applies safe defaults when no variables are set", () => {
    expect(parseEnv({})).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3001,
    });
  });

  it("coerces a numeric PORT string", () => {
    expect(parseEnv({ PORT: "4100" }).PORT).toBe(4100);
  });

  it("rejects an unsupported NODE_ENV", () => {
    expect(() => parseEnv({ NODE_ENV: "staging" })).toThrow();
  });

  it("rejects an out-of-range PORT", () => {
    expect(() => parseEnv({ PORT: "70000" })).toThrow();
  });
});
