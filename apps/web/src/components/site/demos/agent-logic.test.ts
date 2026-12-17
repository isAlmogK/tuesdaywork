import { expect, test } from "vitest";
import { actions } from "@tuesday/core";
import { toolName } from "@tuesday/mcp";
import { finalState, stateAt } from "./script";
import { AGENT_INITIAL, AGENT_ROWS, AGENT_STEPS, AGENT_TOOLS } from "./agent-logic";

test("the agent demo ends with every call shown, the overdue dates moved, and a reply", () => {
  const end = finalState(AGENT_INITIAL, AGENT_STEPS);
  expect(end).toMatchObject({ asked: true, calls: AGENT_TOOLS.length, replied: true });
  expect(end.moved.filter(Boolean)).toHaveLength(AGENT_ROWS.filter((r) => r.overdue).length);
  expect(end.moved).toEqual(AGENT_ROWS.map((r) => r.overdue));
});

test("the demo starts empty, the ask comes first, and the reply comes last", () => {
  expect(AGENT_INITIAL).toMatchObject({ asked: false, calls: 0, replied: false });
  expect(AGENT_INITIAL.moved.some(Boolean)).toBe(false);
  expect(stateAt(AGENT_INITIAL, AGENT_STEPS, 400)).toMatchObject({ asked: true, calls: 0 });
  const last = Math.max(...AGENT_STEPS.map((s) => s.at));
  expect(stateAt(AGENT_INITIAL, AGENT_STEPS, last - 1).replied).toBe(false);
});

test("every tool the demo shows is a real Tuesday tool, named as agents see it over MCP", () => {
  const names = new Set(Object.keys(actions).map(toolName));
  for (const call of AGENT_TOOLS) expect(names, call).toContain(call.split(" ")[0]);
});
