import { z } from "zod";
import { actions } from "../actions/index.ts";
import type { ActionDef, Role } from "./types.ts";

/** An action as agents see it: MCP tools, REST's action list, llms.txt and the CLI are built from this. */
export interface ActionInfo {
  name: string;
  description: string;
  kind: ActionDef["kind"];
  role: Role;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  /** Only the web UI may run it (see ActionDef.uiOnly). describeActions leaves these out. */
  uiOnly?: true;
}

export function describeAction(action: ActionDef<z.ZodType, z.ZodType>): ActionInfo {
  return {
    name: action.name,
    description: action.description,
    kind: action.kind,
    role: action.role,
    inputSchema: z.toJSONSchema(action.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>,
    outputSchema: z.toJSONSchema(action.output, { io: "output", unrepresentable: "any" }) as Record<string, unknown>,
    ...(action.uiOnly !== undefined ? { uiOnly: true as const } : {}),
  };
}

let cached: ActionInfo[] | undefined;

/** Every action agents may call, with its JSON schemas: UI-only actions (tokens.*) are left out. Computed once; don't
 *  mutate the result. */
export function describeActions(): ActionInfo[] {
  cached ??= Object.values(actions)
    .map((a) => describeAction(a as unknown as ActionDef<z.ZodType, z.ZodType>))
    .filter((info) => !info.uiOnly);
  return cached;
}
