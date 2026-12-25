import { BoardView } from "@/board/board-view";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";

export default async function BoardPage({ params }: { params: Promise<{ boardId: string }> }) {
  const { boardId } = await params;
  const caller = await requireCaller();
  const [board, { items }, { members }, { files }, { docs }, prefs, { goals: countedBy }] = await Promise.all([
    orNotFound(call(caller, "boards.get", { boardId })),
    orNotFound(call(caller, "items.list", { boardId, includeSubitems: true })),
    call(caller, "members.list", {}),
    orNotFound(call(caller, "files.list", { boardId })),
    orNotFound(call(caller, "docs.list", { boardId })),
    call(caller, "prefs.get", {}),
    // The goals on other boards that count this one (the header's chip).
    orNotFound(call(caller, "goals.forBoard", { boardId })),
  ]);
  // Goal cells show goals.progress; only a board with a Goal column (a goal's or a target's) pays for it.
  const hasGoals = board.columns.some((c) => c.type === "goal");
  const { goals } = hasGoals ? await orNotFound(call(caller, "goals.progress", { boardId })) : { goals: [] };
  return <BoardView key={board.id} initial={{ board, items, members, files, docs, goals, countedBy, me: caller.actor.userId }} hiddenFromMyWork={prefs.hiddenBoardIds.includes(board.id)} />;
}
