import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const TODO_TOOL_NAMES: ReadonlySet<string> = new Set(["todo"]);

/** OMB_TODO=0 takes the todo tool out of every bot's catalog. */
export function todoToolEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OMB_TODO !== "0";
}

export async function callTodoTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/todos", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The task list did not answer. Try again shortly."), isError: true };
}

export const TODO_TOOL_DEFINITIONS = [
  {
    name: "todo",
    description: "Your own task list, kept across chats. Actions: list, add {text, due?}, update {id, text?, done?, due?}, remove {id}, clear_done.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["list", "add", "update", "remove", "clear_done"] },
        id: { type: "string" },
        text: { type: "string", maxLength: 500 },
        due: { type: "string", maxLength: 100, description: "Free text, e.g. a date." },
        done: { type: "boolean" },
      },
      required: ["action"],
    },
  },
];
