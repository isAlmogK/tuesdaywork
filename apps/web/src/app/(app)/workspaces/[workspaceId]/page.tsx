import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";
import { loadWorkspaceLists } from "@/server/sidebar-data";
import { WorkspaceView } from "@/workspaces/workspace-view";

export default async function WorkspacePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const caller = await requireCaller();
  // The overview and members are extras: when they fail, the page still shows the workspace's contents. Admins can
  // delete it; the dialog counts everything in it, folders included, as the sidebar does.
  const [contents, overview, members, lists] = await Promise.all([
    orNotFound(call(caller, "workspaces.get", { workspaceId })),
    call(caller, "workspaces.overview", { workspaceId }).catch(() => null),
    call(caller, "members.list", {}).then((r) => r.members, () => []),
    caller.actor.role === "admin" ? loadWorkspaceLists(caller, workspaceId).catch(() => null) : null,
  ]);
  const deleteTarget = lists ? { id: contents.workspace.id, name: contents.workspace.name, ...lists } : null;
  return <WorkspaceView key={contents.workspace.id} initial={contents} overview={overview} members={members} deleteTarget={deleteTarget} />;
}
