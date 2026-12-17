import { call, type Caller } from "@/lib/core";
import type { SidebarWorkspace } from "@/lib/types";

type WorkspaceRow = Pick<SidebarWorkspace, "id" | "name" | "icon" | "color" | "position" | "createdAt">;

export type WorkspaceLists = Pick<SidebarWorkspace, "boards" | "folders" | "docs" | "files">;

/** Every board, folder, doc and file in a workspace, folders included (the sidebar's lists; the delete dialog counts
 *  them). */
export async function loadWorkspaceLists(caller: Caller, workspaceId: string): Promise<WorkspaceLists> {
  const [{ boards }, { folders }, { docs }, { files }] = await Promise.all([
    call(caller, "boards.list", { workspaceId }),
    call(caller, "folders.list", { workspaceId }),
    call(caller, "docs.list", { workspaceId }),
    call(caller, "files.list", { workspaceId }),
  ]);
  return {
    boards: boards.map((b) => ({ id: b.id, name: b.name, icon: b.icon, color: b.color, folderId: b.folderId, position: b.position, createdAt: b.createdAt })),
    folders: folders.map((f) => ({ id: f.id, name: f.name, icon: f.icon, color: f.color, parentId: f.parentId, position: f.position, createdAt: f.createdAt })),
    docs: docs.map((d) => ({ id: d.id, title: d.title, folderId: d.folderId })),
    files: files.map((f) => ({ id: f.id, name: f.name, folderId: f.folderId, downloadPath: f.downloadPath })),
  };
}

async function loadSidebarWorkspace(caller: Caller, ws: WorkspaceRow): Promise<SidebarWorkspace> {
  return { id: ws.id, name: ws.name, icon: ws.icon, color: ws.color, position: ws.position, createdAt: ws.createdAt, ...(await loadWorkspaceLists(caller, ws.id)) };
}

export async function loadSidebar(caller: Caller): Promise<SidebarWorkspace[]> {
  const { workspaces } = await call(caller, "workspaces.list", {});
  return Promise.all(workspaces.map((ws) => loadSidebarWorkspace(caller, ws)));
}
