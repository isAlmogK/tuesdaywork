"use client";

import { FilePlusIcon, FolderPlusIcon, LayoutGridIcon, MoreHorizontalIcon, TargetIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AppearancePicker } from "@/components/appearance/appearance-picker";
import { type AppearancePatch, useAppearance } from "@/components/appearance/use-appearance";
import { countsOf } from "@/components/delete-workspace";
import { DeleteWorkspaceDialog, useDeleteWorkspace } from "@/components/delete-workspace-dialog";
import { WorkspaceArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { InlineEdit, InlineInput } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropZone, UploadButton } from "@/files/drop-zone";
import { uploadFile } from "@/files/upload";
import { ContentsSections } from "@/folders/contents-sections";
import type { Member, WorkspaceContents, WorkspaceOverview } from "@/lib/types";
import type { WorkspaceLists } from "@/server/sidebar-data";
import { uiCall } from "@/server/ui-call";
import { FolderGroups } from "./folder-groups";
import { NeedsAttention } from "./needs-attention";
import { SummaryLine } from "./summary-line";
import { WorkspaceActivity } from "./workspace-activity";

/** A workspace at a glance, in one column: the summary line, Needs attention, root boards, each folder's boards and
 *  docs, root docs and files, then Recent activity (specs 2026-11-30-tuesday-workspace-page-design.md,
 *  2026-11-30-tuesday-workspace-overview-design.md and 2026-11-30-tuesday-delete-workspace-design.md). */
export function WorkspaceView({ initial, overview, members, deleteTarget }: {
  initial: WorkspaceContents; overview: WorkspaceOverview | null; members: Member[];
  /** The whole workspace, for admins: the header's menu offers Delete workspace. Null for members. */
  deleteTarget: (WorkspaceLists & { id: string; name: string }) | null;
}) {
  const router = useRouter();
  const deleteWorkspace = useDeleteWorkspace(uiCall);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { workspace, boards, folders, docs, files } = initial;
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(0);

  const [look, changeLook] = useAppearance(workspace, async (patch: AppearancePatch) => {
    const res = await uiCall("workspaces.update", { workspaceId: workspace.id, ...patch });
    if (!res.ok) toast.error(res.message);
    else router.refresh(); // the sidebar and the rail show the same icon
    return res.ok;
  });

  async function rename(name: string) {
    const res = await uiCall("workspaces.update", { workspaceId: workspace.id, name });
    if (!res.ok) toast.error(res.message);
    router.refresh();
  }

  async function newBoard(template?: "goals") {
    const res = await uiCall("boards.create", { workspaceId: workspace.id, name: template ? "Goals" : "New board", ...(template ? { template } : {}) });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/boards/${res.data.id}`);
    router.refresh();
  }

  async function newDoc() {
    const res = await uiCall("docs.create", { workspaceId: workspace.id, title: "Untitled" });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/docs/${res.data.id}`);
    router.refresh();
  }

  async function newFolder(name: string) {
    setAdding(false);
    const res = await uiCall("folders.create", { workspaceId: workspace.id, name });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  async function upload(list: File[]) {
    setUploading((n) => n + list.length);
    for (const file of list) {
      const res = await uploadFile(file, { workspaceId: workspace.id });
      if (!res.ok) toast.error(res.message);
      setUploading((n) => n - 1);
    }
    router.refresh();
  }

  const empty = boards.length + folders.length + docs.length + files.length === 0;
  return (
    <DropZone onFiles={(list) => void upload(list)} className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <AppearancePicker name={workspace.name} icon={look.icon} color={look.color} size="md" onChange={changeLook} />
          <h1 className="min-w-0 flex-1 text-xl font-semibold">
            <InlineEdit value={workspace.name} label="Workspace name" editOn="click" onSave={(name) => void rename(name)} />
          </h1>
          <Button size="sm" onClick={() => void newBoard()}>
            <LayoutGridIcon />
            New board
          </Button>
          <Button size="sm" variant="outline" onClick={() => void newBoard("goals")}>
            <TargetIcon />
            New goals
          </Button>
          <Button size="sm" variant="outline" onClick={() => void newDoc()}>
            <FilePlusIcon />
            New doc
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <FolderPlusIcon />
            New folder
          </Button>
          <UploadButton label="Upload files" onFiles={(list) => void upload(list)} />
          {deleteTarget ? (
            <DropdownMenu modal={false}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" aria-label="Workspace menu" className="pointer-coarse:size-11">
                      <MoreHorizontalIcon />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>Workspace menu</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
                  <Trash2Icon />
                  Delete workspace
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {deleteTarget ? (
          <DeleteWorkspaceDialog
            name={workspace.name}
            counts={countsOf(deleteTarget)}
            open={confirmingDelete}
            onOpenChange={setConfirmingDelete}
            onConfirm={() => {
              setConfirmingDelete(false);
              void deleteWorkspace(deleteTarget);
            }}
          />
        ) : null}
        {adding ? <InlineInput placeholder="Folder name" onSubmit={(name) => void newFolder(name)} onCancel={() => setAdding(false)} /> : null}
        {uploading > 0 ? <p className="text-sm text-muted-foreground">Uploading {uploading} file{uploading === 1 ? "" : "s"}…</p> : null}
        {empty ? (
          <EmptyState art={<WorkspaceArt />} message="Nothing in this workspace yet." hint="Create a board to start tracking work, or drop files here.">
            <Button variant="outline" onClick={() => void newBoard()}>New board</Button>
          </EmptyState>
        ) : (
          <>
            {overview ? <SummaryLine summary={overview.summary} /> : null}
            {overview ? <NeedsAttention attention={overview.needsAttention} members={members} /> : null}
            <ContentsSections boards={boards} docs={[]} files={[]} />
            <FolderGroups folders={folders} />
            <ContentsSections boards={[]} docs={docs} files={files} />
            {overview ? <WorkspaceActivity entries={overview.activity} members={members} /> : null}
          </>
        )}
      </div>
    </DropZone>
  );
}
