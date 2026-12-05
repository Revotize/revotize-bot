import { z } from "zod";

import { createTodoStore, TODO_TEXT_MAX, TodoError, todoListText, type TodoStore } from "../todos/store.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const toolBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z.object({ action: z.literal("add"), text: z.string().max(TODO_TEXT_MAX * 2), due: z.string().max(200).optional() }).strict(),
  z.object({ action: z.literal("update"), id: z.string().min(1).max(64), text: z.string().max(TODO_TEXT_MAX * 2).optional(), done: z.boolean().optional(), due: z.string().max(200).optional() }).strict(),
  z.object({ action: z.literal("remove"), id: z.string().min(1).max(64) }).strict(),
  z.object({ action: z.literal("clear_done") }).strict(),
]);

export type TodoToolBody = z.infer<typeof toolBody>;

export function parseTodoToolBody(body: unknown): TodoToolBody | null {
  const parsed = toolBody.safeParse(body);
  return parsed.success ? parsed.data : null;
}

export function runTodoAction(todos: TodoStore, botId: string, body: TodoToolBody): string {
  switch (body.action) {
    case "list":
      return todoListText(todos.list(botId));
    case "add":
      return `Added ${todos.add(botId, body.text, body.due).id}.\n${todoListText(todos.list(botId))}`;
    case "update":
      return `Updated ${todos.update(botId, body.id, body).id}.\n${todoListText(todos.list(botId))}`;
    case "remove":
      return `Removed ${todos.remove(botId, body.id).id}.\n${todoListText(todos.list(botId))}`;
    case "clear_done":
      return `Cleared ${todos.clearDone(botId)} done.\n${todoListText(todos.list(botId))}`;
  }
}

/** GET /api/bots/:id/todos: the bot's task list. The auth gate has already checked the caller may see this bot. */
export function createTodoReadRoutes(todos: TodoStore = createTodoStore()): RouteHandler {
  return async ({ res, path, method, json }) => {
    const m = path.match(/^\/api\/bots\/([\w-]+)\/todos$/);
    if (!m) return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    return json(res, 200, { todos: todos.list(m[1]!) });
  };
}

export interface TodoToolRouteDeps {
  requireActive(): void;
  botId(): string;
  readBody(): Promise<unknown>;
  todos?: TodoStore;
}

/** POST /api/internal/todos: the todo tool, always on the calling bot's own list. */
export function createTodoToolRoutes(deps: TodoToolRouteDeps): RouteHandler {
  const todos = deps.todos ?? createTodoStore();
  return async ({ res, path, method, json }) => {
    if (path !== "/api/internal/todos") return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    deps.requireActive();
    const body = parseTodoToolBody(await deps.readBody());
    if (!body) return json(res, 400, { error: "todo takes action: list | add {text, due?} | update {id, text?, done?, due?} | remove {id} | clear_done." });
    try {
      return json(res, 200, { text: runTodoAction(todos, deps.botId(), body) });
    } catch (error) {
      if (error instanceof TodoError) return json(res, 400, { error: error.message });
      throw error;
    }
  };
}
