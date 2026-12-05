import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { workspaceDir } from "../workspace.ts";

export const TODO_MAX_ITEMS = 200;
export const TODO_TEXT_MAX = 500;

/** One item of a bot's own task list, as GET /api/bots/:id/todos returns it. */
export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  due?: string;
  createdAt: string;
  doneAt?: string;
}

export class TodoError extends Error {}

export type TodoStore = ReturnType<typeof createTodoStore>;

function cleanText(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) throw new TodoError("A task needs some text.");
  if (clean.length > TODO_TEXT_MAX) throw new TodoError(`A task is at most ${TODO_TEXT_MAX} characters.`);
  return clean;
}

function isItem(value: unknown): value is TodoItem {
  const item = value as TodoItem;
  return typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.text === "string" && typeof item.done === "boolean";
}

export function createTodoStore(options: { fileOf?: (botId: string) => string; now?: () => Date } = {}) {
  const fileOf = options.fileOf ?? ((botId: string) => join(workspaceDir(botId), "todos.json"));
  const now = options.now ?? (() => new Date());

  const list = (botId: string): TodoItem[] => {
    try {
      const parsed: unknown = JSON.parse(readFileSync(fileOf(botId), "utf8"));
      return Array.isArray(parsed) ? parsed.filter(isItem).slice(0, TODO_MAX_ITEMS) : [];
    } catch {
      return [];
    }
  };
  const save = (botId: string, items: TodoItem[]): void => {
    const file = fileOf(botId);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, `${JSON.stringify(items, null, 2)}\n`, { mode: 0o600 });
  };
  const find = (items: TodoItem[], id: string): TodoItem => {
    const item = items.find((one) => one.id === id.trim());
    if (!item) throw new TodoError(`No task has id ${id}.`);
    return item;
  };

  return {
    list,
    add(botId: string, text: string, due?: string): TodoItem {
      const items = list(botId);
      if (items.length >= TODO_MAX_ITEMS) throw new TodoError(`The list holds at most ${TODO_MAX_ITEMS} tasks. Remove some or clear the done ones first.`);
      const item: TodoItem = { id: randomUUID().slice(0, 8), text: cleanText(text), done: false, createdAt: now().toISOString(), ...(due?.trim() ? { due: cleanText(due).slice(0, 100) } : {}) };
      save(botId, [...items, item]);
      return item;
    },
    update(botId: string, id: string, change: { text?: string; done?: boolean; due?: string }): TodoItem {
      const items = list(botId), item = find(items, id);
      if (change.text !== undefined) item.text = cleanText(change.text);
      if (change.due !== undefined) {
        if (change.due.trim()) item.due = cleanText(change.due).slice(0, 100);
        else delete item.due;
      }
      if (change.done !== undefined && change.done !== item.done) {
        item.done = change.done;
        if (change.done) item.doneAt = now().toISOString();
        else delete item.doneAt;
      }
      save(botId, items);
      return item;
    },
    remove(botId: string, id: string): TodoItem {
      const items = list(botId), item = find(items, id);
      save(botId, items.filter((one) => one !== item));
      return item;
    },
    clearDone(botId: string): number {
      const items = list(botId), open = items.filter((item) => !item.done);
      if (open.length !== items.length) save(botId, open);
      return items.length - open.length;
    },
  };
}

export function todoListText(items: readonly TodoItem[]): string {
  if (!items.length) return "Your task list is empty.";
  return items.map((item) => `- [${item.done ? "x" : " "}] ${item.id}: ${item.text}${item.due ? ` (due ${item.due})` : ""}`).join("\n");
}
