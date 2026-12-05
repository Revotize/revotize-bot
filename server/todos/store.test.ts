import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createTodoStore, TODO_MAX_ITEMS, TODO_TEXT_MAX, TodoError } from "./store.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function store() {
  const dir = mkdtempSync(join(tmpdir(), "omb-todos-"));
  dirs.push(dir);
  return { dir, todos: createTodoStore({ fileOf: (botId) => join(dir, botId, "todos.json"), now: () => new Date("2026-12-05T10:00:00Z") }) };
}

describe("todo store", () => {
  it("adds, updates, removes and clears done items per bot", () => {
    const { todos } = store();
    const a = todos.add("echo", "  write   the brief ", "Friday");
    const b = todos.add("echo", "send it");
    expect(a).toMatchObject({ text: "write the brief", due: "Friday", done: false });
    expect(todos.list("quill")).toEqual([]);
    expect(todos.update("echo", a.id, { done: true })).toMatchObject({ done: true, doneAt: "2026-12-05T10:00:00.000Z" });
    expect(todos.update("echo", b.id, { text: "send it to Theo", due: "" }).text).toBe("send it to Theo");
    expect(todos.clearDone("echo")).toBe(1);
    expect(todos.list("echo").map((item) => item.id)).toEqual([b.id]);
    todos.remove("echo", b.id);
    expect(todos.list("echo")).toEqual([]);
  });

  it("refuses unknown ids, empty and overlong text", () => {
    const { todos } = store();
    expect(() => todos.update("echo", "nope", { done: true })).toThrow(TodoError);
    expect(() => todos.remove("echo", "nope")).toThrow(TodoError);
    expect(() => todos.add("echo", "   ")).toThrow(TodoError);
    expect(() => todos.add("echo", "x".repeat(TODO_TEXT_MAX + 1))).toThrow(TodoError);
    expect(todos.add("echo", "x".repeat(TODO_TEXT_MAX)).text).toHaveLength(TODO_TEXT_MAX);
  });

  it("caps the list", () => {
    const { todos } = store();
    for (let i = 0; i < TODO_MAX_ITEMS; i++) todos.add("echo", `task ${i}`);
    expect(() => todos.add("echo", "one more")).toThrow(/at most 200/);
    expect(todos.list("echo")).toHaveLength(TODO_MAX_ITEMS);
  });

  it("reads a broken file as empty", () => {
    const { dir, todos } = store();
    todos.add("echo", "x");
    writeFileSync(join(dir, "echo", "todos.json"), "{not json");
    expect(todos.list("echo")).toEqual([]);
  });
});
