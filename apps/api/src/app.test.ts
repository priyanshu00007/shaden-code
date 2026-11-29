import { afterEach, describe, expect, it } from "vitest";
import { createMemoryStore, type MemoryStore } from "@devmind/database/testing";
import { createApp } from "./app.js";
import type { AppDependencies } from "./deps.js";
import { parseEnv } from "./env.js";

type TestApp = Awaited<ReturnType<typeof createApp>>;

interface TestContext {
  app: TestApp;
  store: MemoryStore;
  enqueued: string[];
}

const env = parseEnv({ NODE_ENV: "test" });
const PASSWORD = "correct horse battery staple";
let current: TestApp | undefined;

async function buildTestApp(): Promise<TestContext> {
  const store = createMemoryStore();
  const enqueued: string[] = [];

  const dependencies: AppDependencies = {
    store,
    taskQueue: {
      enqueue: async (taskId) => {
        enqueued.push(taskId);
      },
      remove: async () => {},
      close: async () => {},
    },
    eventPublisher: { publish: async () => {} },
    createEventSubscriber: () => ({
      ready: Promise.resolve(),
      onEvent: () => {},
      close: async () => {},
    }),
    close: async () => {},
  };

  const app = await createApp(env, { dependencies });
  await app.ready();
  current = app;
  return { app, store, enqueued };
}

afterEach(async () => {
  await current?.close();
  current = undefined;
});

async function register(
  app: TestApp,
  email: string,
  organizationName = "Test Workspace",
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email, password: PASSWORD, organizationName },
  });

  expect(response.statusCode).toBe(201);
  return (response.json() as { token: string }).token;
}

async function createProject(app: TestApp, token: string, name = "Demo Project"): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    headers: { authorization: `Bearer ${token}` },
    payload: { name, description: "Project used by tests" },
  });

  expect(response.statusCode).toBe(201);
  return (response.json() as { project: { id: string } }).project.id;
}

describe("API bootstrap routes", () => {
  it("returns ok from /health", async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", service: "devmind-api" });
  });

  it("describes the API version at /api/v1", async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: "GET", url: "/api/v1" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: "DevMind AI API", status: "milestone-1" });
  });
});

describe("authentication", () => {
  it("rejects unauthenticated project access", async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: "GET", url: "/api/v1/projects" });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: "UNAUTHORIZED" });
  });

  it("registers, logs in and resolves the current user", async () => {
    const { app } = await buildTestApp();
    const token = await register(app, "owner@example.com");

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      user: { email: "owner@example.com" },
      organizations: [{ role: "owner" }],
    });

    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "owner@example.com", password: PASSWORD },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json()).toHaveProperty("token");
  });

  it("rejects a wrong password and a duplicate email", async () => {
    const { app } = await buildTestApp();
    await register(app, "owner@example.com");

    const wrongPassword = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "owner@example.com", password: "not the right password" },
    });
    expect(wrongPassword.statusCode).toBe(401);

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "owner@example.com",
        password: PASSWORD,
        organizationName: "Another Workspace",
      },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: "EMAIL_TAKEN" });
  });

  it("rejects a weak password", async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "owner@example.com",
        password: "short",
        organizationName: "Test Workspace",
      },
    });

    expect(response.statusCode).toBe(400);
  });

  it("invalidates the session on logout", async () => {
    const { app } = await buildTestApp();
    const token = await register(app, "owner@example.com");

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(204);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(401);
  });
});

describe("projects and tasks", () => {
  it("creates a project and a queued task", async () => {
    const { app, store, enqueued } = await buildTestApp();
    const token = await register(app, "owner@example.com");
    const projectId = await createProject(app, token);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId, prompt: "Add a test for the health route" },
    });

    expect(response.statusCode).toBe(202);
    const body = response.json() as {
      task: { id: string; status: string; mode: string };
      replayed: boolean;
    };
    expect(body.task).toMatchObject({ status: "queued", mode: "code" });
    expect(body.replayed).toBe(false);
    expect(enqueued).toEqual([body.task.id]);

    const events = await store.listTaskEvents(body.task.id, 0, 10);
    expect(events.map((event) => event.type)).toEqual(["task.created", "task.queued"]);

    const fetched = await app.inject({
      method: "GET",
      url: `/api/v1/tasks/${body.task.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ task: { id: body.task.id, status: "queued" } });
  });

  it("rejects an invalid task payload", async () => {
    const { app } = await buildTestApp();
    const token = await register(app, "owner@example.com");

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId: "not-a-uuid", prompt: "" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "REQUEST_ERROR" });
  });

  it("does not leak another tenant's project or task", async () => {
    const { app } = await buildTestApp();
    const ownerToken = await register(app, "owner@example.com", "Owner Workspace");
    const otherToken = await register(app, "other@example.com", "Other Workspace");
    const projectId = await createProject(app, ownerToken);

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { projectId, prompt: "Tenant private task" },
    });
    const taskId = (created.json() as { task: { id: string } }).task.id;

    const foreignTask = await app.inject({
      method: "GET",
      url: `/api/v1/tasks/${taskId}`,
      headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(foreignTask.statusCode).toBe(404);

    const foreignProject = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
      headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(foreignProject.statusCode).toBe(404);

    const foreignCreate = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${otherToken}` },
      payload: { projectId, prompt: "Cross-tenant task" },
    });
    expect(foreignCreate.statusCode).toBe(404);
  });

  it("replays an idempotent task creation", async () => {
    const { app, enqueued } = await buildTestApp();
    const token = await register(app, "owner@example.com");
    const projectId = await createProject(app, token);

    const payload = { projectId, prompt: "Idempotent task" };
    const headers = {
      authorization: `Bearer ${token}`,
      "idempotency-key": "request-123",
    };

    const first = await app.inject({ method: "POST", url: "/api/v1/tasks", headers, payload });
    const second = await app.inject({ method: "POST", url: "/api/v1/tasks", headers, payload });

    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(200);
    expect((second.json() as { replayed: boolean }).replayed).toBe(true);
    expect((second.json() as { task: { id: string } }).task.id).toBe(
      (first.json() as { task: { id: string } }).task.id,
    );
    expect(enqueued).toHaveLength(1);
  });

  it("cancels a queued task once and records the event", async () => {
    const { app, store } = await buildTestApp();
    const token = await register(app, "owner@example.com");
    const projectId = await createProject(app, token);

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId, prompt: "Cancel me" },
    });
    const taskId = (created.json() as { task: { id: string } }).task.id;

    const cancelled = await app.inject({
      method: "POST",
      url: `/api/v1/tasks/${taskId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ task: { status: "cancelled" } });

    const again = await app.inject({
      method: "POST",
      url: `/api/v1/tasks/${taskId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(again.statusCode).toBe(409);

    const events = await store.listTaskEvents(taskId, 0, 10);
    expect(events.map((event) => event.type)).toContain("task.cancelled");
  });

  it("returns an empty message list for a new task and hides foreign tasks", async () => {
    const { app } = await buildTestApp();
    const token = await register(app, "owner@example.com");
    const otherToken = await register(app, "other@example.com", "Other Workspace");
    const projectId = await createProject(app, token);

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId, prompt: "Message list check" },
    });
    const taskId = (created.json() as { task: { id: string } }).task.id;

    const messages = await app.inject({
      method: "GET",
      url: `/api/v1/tasks/${taskId}/messages`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(messages.statusCode).toBe(200);
    expect(messages.json()).toEqual({ messages: [] });

    const foreign = await app.inject({
      method: "GET",
      url: `/api/v1/tasks/${taskId}/messages`,
      headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(foreign.statusCode).toBe(404);

    const anonymous = await app.inject({
      method: "GET",
      url: `/api/v1/tasks/${taskId}/messages`,
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it("lists tasks with a project and status filter", async () => {
    const { app } = await buildTestApp();
    const token = await register(app, "owner@example.com");
    const projectId = await createProject(app, token);

    await app.inject({
      method: "POST",
      url: "/api/v1/tasks",
      headers: { authorization: `Bearer ${token}` },
      payload: { projectId, prompt: "First task" },
    });

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/tasks?projectId=${projectId}&status=queued`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(list.statusCode).toBe(200);
    expect((list.json() as { tasks: unknown[] }).tasks).toHaveLength(1);
  });
});
