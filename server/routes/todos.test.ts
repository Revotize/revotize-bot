import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createTodoStore } from "../todos/store.ts";
import { callRoute } from "./call-route.ts";
import { createTodoReadRoutes, createTodoToolRoutes, parseTodoToolBody } from "./todos.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const auth = {} as RequestAuth;

function routes() {
  const dir = mkdtempSync(join(tmpdir(), "omb-todo-routes-"));
  dirs.push(dir);
  const todos = createTodoStore({ fileOf: (botId) => join(dir, botId, "todos.json") });
  let body: unknown;
  const tool = createTodoToolRoutes({ requireActive: () => {}, botId: () => "echo", readBody: async () => body, todos });
  const call = (next: unknown) => { body = next; return callRoute(tool, { method: "POST", path: "/api/internal/todos", auth }); };
  return { todos, call, read: createTodoReadRoutes(todos) };
}

describe("todo tool arguments", () => {
  it("accepts each action's own fields only", () => {
    expect(parseTodoToolBody({ action: "list" })).toEqual({ action: "list" });
    expect(parseTodoToolBody({ action: "add", text: "a", due: "Fri" })).toBeTruthy();
    expect(parseTodoToolBody({ action: "update", id: "x", done: true })).toBeTruthy();
    expect(parseTodoToolBody({ action: "add" })).toBeNull();
    expect(parseTodoToolBody({ action: "remove" })).toBeNull();
    expect(parseTodoToolBody({ action: "list", id: "x" })).toBeNull();
    expect(parseTodoToolBody({ action: "drop" })).toBeNull();
    expect(parseTodoToolBody({ action: "update", id: "x", done: "yes" })).toBeNull();
  });
});

describe("todo routes", () => {
  it("runs the tool on the calling bot's list and serves it to the app", async () => {
    const { call, read } = routes();
    expect((await call({ action: "list" })).body.text).toBe("Your task list is empty.");
    const added = await call({ action: "add", text: "draft the plan" });
    expect(added.status).toBe(200);
    const id = String(added.body.text).match(/^Added (\w+)/)![1]!;
    expect((await call({ action: "update", id, done: true })).body.text).toContain(`[x] ${id}: draft the plan`);
    const got = await callRoute(read, { method: "GET", path: "/api/bots/echo/todos", auth });
    expect(got.body.todos).toMatchObject([{ id, text: "draft the plan", done: true }]);
    expect((await callRoute(read, { method: "GET", path: "/api/bots/quill/todos", auth })).body.todos).toEqual([]);
    expect((await call({ action: "clear_done" })).body.text).toContain("Cleared 1 done.");
  });

  it("answers bad calls with a 400 the model can read", async () => {
    const { call, read } = routes();
    expect((await call({ action: "remove" })).status).toBe(400);
    expect((await call({ action: "remove", id: "missing" })).body.error).toBe("No task has id missing.");
    expect((await call({ action: "add", text: "x".repeat(501) })).status).toBe(400);
    expect((await callRoute(read, { method: "POST", path: "/api/bots/echo/todos", auth })).status).toBe(405);
  });
});
