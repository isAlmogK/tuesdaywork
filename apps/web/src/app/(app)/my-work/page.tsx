import { mergeMyWork } from "@tuesday/core/my-work-merge";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { teamCallers } from "@/lib/teams";
import { MyWorkLoadFailed } from "@/my-work/load-failed";
import { MyWorkView } from "@/my-work/my-work-view";
import { pickDays } from "@/my-work/standup-days";
import { fanOut, splitFailures } from "@/server/fan-out";
import { loadSidebar } from "@/server/sidebar-data";

export default async function MyWorkPage() {
  const caller = await requireCaller();
  const teams = await teamCallers();
  const [work, members, prefs, workspaces] = await Promise.all([
    fanOut(teams, ({ caller: c }) => call(c, "myWork.get", {})),
    fanOut(teams, ({ caller: c }) => call(c, "members.list", {})),
    fanOut(teams, ({ caller: c }) => call(c, "prefs.get", {})),
    fanOut(teams, ({ caller: c }) => loadSidebar(c)),
  ]);
  const ok = work.flatMap((w) => (w.result.ok ? [{ team: w.team, work: w.result.data }] : []));
  // A team whose plan has ended is left out with one quiet line; any other failure offers a retry.
  const { failed, locked } = splitFailures(work);
  const membersByTeam = Object.fromEntries(members.flatMap((m) => (m.result.ok ? [[m.team.id, m.result.data.members]] : [])));
  const prefsOf = (id: string) => prefs.find((p) => p.team.id === id)?.result;
  const hiddenIn = (teamId: string) => {
    const p = prefsOf(teamId);
    return new Set(p?.ok ? p.data.hiddenBoardIds : []);
  };
  // Every board, for the Boards tab; New task's picker leaves out the ones each team's prefs hide from My Work.
  const allBoards = workspaces.flatMap((w) => {
    if (!w.result.ok) return [];
    const hidden = hiddenIn(w.team.id);
    return w.result.data.flatMap((ws) => ws.boards.map((b) => ({
      id: b.id, name: b.name, workspaceName: ws.name, teamId: w.team.id, teamName: w.team.name, hidden: hidden.has(b.id),
      color: b.color, icon: b.icon,
    })));
  });
  const boards = allBoards.filter((b) => !b.hidden).map(({ hidden: _, ...b }) => b);
  const active = prefsOf(caller.accountId);
  const standupDays = pickDays(prefs.flatMap((p) => (p.result.ok ? [p.result.data.standupDays] : [])));
  const unsetZones = prefs.filter((p) => p.result.ok && !p.result.data.timeZone).map((p) => p.team.id);
  // A team with no workspace yet gets the first-run screen (when nothing is due anywhere either). A failed read doesn't.
  const own = workspaces.find((w) => w.team.id === caller.accountId)?.result;
  const firstRun = own?.ok === true && own.data.length === 0;
  // mergeMyWork needs at least one team: when every team failed, show the retry state instead.
  if (ok.length === 0) return <MyWorkLoadFailed />;
  return <MyWorkView initial={mergeMyWork(ok)} failed={failed} locked={locked} membersByTeam={membersByTeam} activeTeamId={caller.accountId}
    unsetZones={unsetZones} boards={boards} allBoards={allBoards} defaultBoardId={active?.ok ? active.data.defaultBoardId : null}
    standupDays={standupDays} firstRun={firstRun} canImport={caller.actor.role === "admin"} />;
}
