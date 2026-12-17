import type { Step } from "./script";

/**
 * The Agents section's story (agent-demo.tsx): you ask Claude to move what's overdue and say what's stuck; its MCP
 * tool calls appear, the overdue due dates change on the board, and it replies. Tool names are the ones agents see
 * over MCP (an action's name with dots as underscores, packages/mcp toolName); the test checks them.
 */
export const AGENT_LABEL =
  "You ask Claude to move everything overdue to next week and say what's stuck. Claude lists the Launch board's items, moves three overdue due dates, and replies that Fix notebook sync conflicts is stuck.";
export const AGENT_ASK ="Move everything that's overdue to next week, and tell me what's stuck.";
export const AGENT_ROWS = [
  { name: "Load test the export service", due: "Nov 24", next: "Dec 1", overdue: true, status: "In Progress" },
  { name: "Fix notebook sync conflicts", due: "Nov 25", next: "Dec 2", overdue: true, status: "Stuck" },
  { name: "Record the onboarding video", due: "Nov 28", next: "Nov 28", overdue: false, status: "In Progress" },
  { name: "Finalize pricing page copy", due: "Nov 22", next: "Nov 29", overdue: true, status: "In Progress" },
] as const;
export const AGENT_TOOLS = [
  "items_list  Launch",
  "items_update  Load test the export service",
  "items_update  Fix notebook sync conflicts",
  "items_update  Finalize pricing page copy",
];
export const AGENT_REPLY = "Moved 3 overdue items to next week. One is stuck: Fix notebook sync conflicts, waiting on the sync fix.";

export interface AgentState { asked: boolean; calls: number; moved: boolean[]; replied: boolean }
export const AGENT_INITIAL: AgentState = { asked: false, calls: 0, moved: AGENT_ROWS.map(() => false), replied: false };

const overdue = AGENT_ROWS.flatMap((r, i) => (r.overdue ? [i] : []));

/** 0.3s ask; calls from 1.3s, 0.6s apart; each overdue date moves 0.1s after its update call; 4.2s reply. */
export const AGENT_STEPS: Step<AgentState>[] = [
  { at: 300, apply: (s) => ({ ...s, asked: true }) },
  ...AGENT_TOOLS.map((_, k) => ({ at: 1300 + k * 600, apply: (s: AgentState) => ({ ...s, calls: k + 1 }) })),
  ...overdue.map((i, k) => ({ at: 2000 + k * 600, apply: (s: AgentState) => ({ ...s, moved: s.moved.map((m, j) => (j === i ? true : m)) }) })),
  { at: 4200, apply: (s) => ({ ...s, replied: true }) },
];
