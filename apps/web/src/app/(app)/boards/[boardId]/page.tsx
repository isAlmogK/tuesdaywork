import { BoardView } from "@/board/board-view";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";

export default async function BoardPage({ params }: { params: Promise<{ boardId: string }> }) {
  const { boardId } = await params;
  const caller = await requireCaller();
  const [board, { items }, { members }, { files }, { docs }, prefs] = await Promise.all([
    orNotFound(call(caller, "boards.get", { boardId })),
    orNotFound(call(caller, "items.list", { boardId, includeSubitems: true })),
    call(caller, "members.list", {}),
    orNotFound(call(caller, "files.list", { boardId })),
    orNotFound(call(caller, "docs.list", { boardId })),
    call(caller, "prefs.get", {}),
  ]);
  return <BoardView key={board.id} initial={{ board, items, members, files, docs, me: caller.actor.userId }} hiddenFromMyWork={prefs.hiddenBoardIds.includes(board.id)} />;
}
