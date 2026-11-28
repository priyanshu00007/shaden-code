import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

type TestApp = Awaited<ReturnType<typeof createApp>>;

const env = parseEnv({ NODE_ENV: "test" });
let app: TestApp | undefined;

async function buildTestApp(): Promise<TestApp> {
  app = await createApp(env);
  await app.ready();
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("API bootstrap routes", () => {
  it("returns ok from /health", async () => {
    const testApp = await buildTestApp();
    const response = await testApp.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", service: "devmind-api" });
  });

  it("describes the API version at /api/v1", async () => {
    const testApp = await buildTestApp();
    const response = await testApp.inject({ method: "GET", url: "/api/v1" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: "DevMind AI API", status: "bootstrap" });
  });

  it("rejects an invalid task payload", async () => {
    const testApp = await buildTestApp();
    const response = await testApp.inject({
      method: "POST",
      url: "/api/v1/tasks",
      payload: { projectId: "not-a-uuid", prompt: "" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("accepts a valid task without executing it", async () => {
    const testApp = await buildTestApp();
    const response = await testApp.inject({
      method: "POST",
      url: "/api/v1/tasks",
      payload: {
        projectId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
        prompt: "Add a test",
      },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({
      status: "accepted",
      acceptedInput: { mode: "code" },
    });
  });
});
