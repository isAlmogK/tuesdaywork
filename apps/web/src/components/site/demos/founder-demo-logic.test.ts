import { expect, test } from "vitest";
import { finalState, stateAt } from "./script";
import { creditsLow, FOUNDER_DEMO, FOUNDER_INITIAL, FOUNDER_STEPS, statusOf } from "./founder-demo-logic";

const at = (ms: number) => stateAt(FOUNDER_INITIAL, FOUNDER_STEPS, ms);
const when = (pred: (s: ReturnType<typeof at>) => boolean) =>
  FOUNDER_STEPS.map((s) => s.at).find((ms) => pred(at(ms)))!;

test("it starts as the old tool: 10 seats, full credits, every panel open, no Claude", () => {
  expect(FOUNDER_INITIAL).toEqual({ seats: 10, credits: 100, panels: 3, calm: false, claude: false, finished: false });
  expect(FOUNDER_DEMO.panels).toHaveLength(3);
  expect(statusOf(0, FOUNDER_INITIAL)).toBe("In Progress");
});

test("it ends as a calm Tuesday board with Claude connected and the first item Done", () => {
  const end = finalState(FOUNDER_INITIAL, FOUNDER_STEPS);
  expect(end).toMatchObject({ panels: 0, calm: true, claude: true, finished: true });
  expect(statusOf(0, end)).toBe("Done");
  // Only the first row changes.
  for (let i = 1; i < FOUNDER_DEMO.rows.length; i++) expect(statusOf(i, end)).toBe(FOUNDER_DEMO.rows[i]!.status);
});

test("the seats only climb and the credits only drain, until they run low", () => {
  let prev = FOUNDER_INITIAL;
  for (const step of FOUNDER_STEPS) {
    const s = at(step.at);
    expect(s.seats).toBeGreaterThanOrEqual(prev.seats);
    expect(s.credits).toBeLessThanOrEqual(prev.credits);
    prev = s;
  }
  expect(prev.seats).toBe(15);
  expect(creditsLow(FOUNDER_INITIAL)).toBe(false);
  expect(creditsLow(prev)).toBe(true);
});

test("the order: clutter grows, the panels close one at a time, the board calms, then Claude connects and works", () => {
  const lastTick = Math.max(when((s) => s.seats === 15), when((s) => s.credits === 10));
  const firstClose = when((s) => s.panels < 3);
  const allClosed = when((s) => s.panels === 0);
  const calm = when((s) => s.calm);
  const claude = when((s) => s.claude);
  const finished = when((s) => s.finished);
  expect(lastTick).toBeLessThan(firstClose);
  expect(allClosed).toBeLessThan(calm);
  expect(calm).toBeLessThan(claude);
  expect(claude).toBeLessThan(finished);
  // Panels close one per step.
  const counts = FOUNDER_STEPS.map((s) => at(s.at).panels);
  for (let i = 1; i < counts.length; i++) expect(counts[i - 1]! - counts[i]!).toBeLessThanOrEqual(1);
  // Steps run in time order.
  const times = FOUNDER_STEPS.map((s) => s.at);
  expect(times).toEqual([...times].sort((a, b) => a - b));
});

test("the old tool is never a real product", () => {
  const all = JSON.stringify(FOUNDER_DEMO).toLowerCase();
  for (const name of ["monday", "asana", "clickup", "notion", "jira", "trello"]) expect(all, name).not.toContain(name);
});
