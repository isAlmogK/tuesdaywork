// The standup report across teams, and its copy text: Markdown, for AI chats, docs and Slack (specs
// 2026-12-01-tuesday-standup-report-design.md and 2026-12-08-tuesday-boards-my-work-updates-design.md).

type PartLine = { id: string; name: string; boardId: string; boardName: string; parentName: string | null; date: string | null };
export interface StandupPart { from: string; to: string; next: string; done: (PartLine & { doneAt: string })[]; planned: PartLine[]; blocked: PartLine[] }
export interface StandupLine { id: string; name: string; boardId: string; boardName: string; parentName: string | null; date: string | null; teamId: string; teamName: string }
export interface Standup { from: string; next: string; done: StandupLine[]; planned: StandupLine[]; blocked: StandupLine[]; failed: string[] }

type Part = { team: { id: string; name: string }; result: { ok: true; data: StandupPart } | { ok: false; code?: string; message: string } };

const byDate = (a: StandupLine, b: StandupLine) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.name.localeCompare(b.name);

/** One report from each team's: lines tagged with their team, the earliest window, Planned by date across teams. */
export function mergeStandups(parts: Part[]): Standup | null {
  const ok = parts.flatMap((p) => (p.result.ok ? [{ team: p.team, data: p.result.data }] : []));
  if (ok.length === 0) return null;
  const tag = (list: "done" | "planned" | "blocked") => ok.flatMap(({ team, data }) =>
    data[list].map((l) => ({ id: l.id, name: l.name, boardId: l.boardId, boardName: l.boardName, parentName: l.parentName, date: l.date, teamId: team.id, teamName: team.name })));
  const min = (xs: string[]) => xs.sort()[0]!;
  return {
    from: min(ok.map((o) => o.data.from)), next: min(ok.map((o) => o.data.next)),
    done: tag("done"), planned: tag("planned").sort(byDate), blocked: tag("blocked"),
    // A team whose plan has ended (plan_required) isn't a failure to retry: My Work's header already names it.
    failed: parts.filter((p) => !p.result.ok && p.result.code !== "plan_required").map((p) => p.team.name),
  };
}

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
/** "Mon, Nov 30". */
export const dayLabel = (iso: string) => DAY.format(new Date(utc(iso)));

const boardOf = (l: StandupLine, manyTeams: boolean) => (manyTeams ? `${l.teamName} / ${l.boardName}` : l.boardName);
const nameOf = (l: StandupLine) => (l.parentName ? `${l.parentName} › ${l.name}` : l.name);

/** Lines grouped under their board ("Team / Board" with 2+ teams), boards in first-seen order. */
export function byBoard(lines: StandupLine[], manyTeams: boolean): { board: string; lines: StandupLine[] }[] {
  const groups = new Map<string, StandupLine[]>();
  for (const l of lines) {
    const key = boardOf(l, manyTeams);
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups.entries()].map(([board, ls]) => ({ board, lines: ls }));
}

/** The copy text, in Markdown: a "## Done (since Mon, Nov 30)" heading per part, each board's name in bold, then its
 *  items as a list ("- Nothing" when the part is empty). Planned items end with their date. Boards and parts are a blank
 *  line apart: a bold line right after a list would otherwise read as part of its last item. */
export function formatStandup(s: Standup, manyTeams: boolean): string {
  const part = (heading: string, lines: StandupLine[], dated = false) => {
    if (lines.length === 0) return `${heading}\n- Nothing`;
    const boards = byBoard(lines, manyTeams).map((g) =>
      [`**${g.board}**`, ...g.lines.map((l) => `- ${nameOf(l)}${dated && l.date ? ` (${dayLabel(l.date)})` : ""}`)].join("\n"));
    return `${heading}\n${boards.join("\n\n")}`;
  };
  const out = [part(`## Done (since ${dayLabel(s.from)})`, s.done), part(`## Planned (until ${dayLabel(s.next)})`, s.planned, true)];
  if (s.blocked.length) out.push(part("## Blocked", s.blocked));
  return out.join("\n\n");
}
