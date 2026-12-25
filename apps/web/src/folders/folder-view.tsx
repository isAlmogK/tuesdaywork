"use client";

import { FilePlusIcon, FolderPlusIcon, LayoutGridIcon, TargetIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AppearancePicker } from "@/components/appearance/appearance-picker";
import { type AppearancePatch, useAppearance } from "@/components/appearance/use-appearance";
import { ConfirmDelete } from "@/components/confirm-delete";
import { InlineEdit, InlineInput } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { DropZone, UploadButton } from "@/files/drop-zone";
import { uploadFile } from "@/files/upload";
import type { FolderContents } from "@/lib/types";
import { undoLatest, undoToast } from "@/lib/undo";
import { uiCall } from "@/server/ui-call";
import { ContentsSections } from "./contents-sections";

const MAX_DEPTH = 3;

export function FolderView({ initial }: { initial: FolderContents }) {
  const router = useRouter();
  const { folder, path, boards, folders, docs, files } = initial;
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(0);
  const canNest = path.length < MAX_DEPTH;

  const [look, changeLook] = useAppearance(folder, async (patch: AppearancePatch) => {
    const res = await uiCall("folders.update", { folderId: folder.id, ...patch });
    if (!res.ok) toast.error(res.message);
    else router.refresh(); // the sidebar row shows the same icon
    return res.ok;
  });

  async function rename(name: string) {
    const res = await uiCall("folders.update", { folderId: folder.id, name });
    if (!res.ok) toast.error(res.message);
    router.refresh();
  }

  async function newDoc() {
    const res = await uiCall("docs.create", { workspaceId: folder.workspaceId, folderId: folder.id, title: "Untitled" });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/docs/${res.data.id}`);
    router.refresh();
  }

  async function newBoard(template?: "goals") {
    const res = await uiCall("boards.create", { workspaceId: folder.workspaceId, name: template ? "Goals" : "New board", folderId: folder.id, ...(template ? { template } : {}) });
    if (!res.ok) return void toast.error(res.message);
    router.push(`/boards/${res.data.id}`);
    router.refresh();
  }

  async function newFolder(name: string) {
    setAdding(false);
    const res = await uiCall("folders.create", { workspaceId: folder.workspaceId, parentId: folder.id, name });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  async function upload(list: File[]) {
    setUploading((n) => n + list.length);
    for (const file of list) {
      const res = await uploadFile(file, { folderId: folder.id });
      if (!res.ok) toast.error(res.message);
      setUploading((n) => n - 1);
    }
    router.refresh();
  }

  async function remove() {
    const res = await uiCall("folders.delete", { folderId: folder.id, recursive: true });
    if (!res.ok) return void toast.error(res.message);
    undoToast(`Deleted “${folder.name}”`, () =>
      undoLatest(folder.id, "folders.delete").then((r) => {
        if (r.ok) router.refresh();
        return r;
      }),
    );
    const parent = path[path.length - 2];
    router.push(parent ? `/folders/${parent.id}` : "/my-work");
    router.refresh();
  }

  const empty = boards.length + folders.length + docs.length + files.length === 0;
  return (
    <DropZone onFiles={(list) => void upload(list)} className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap gap-1 text-xs text-muted-foreground">
          {path.slice(0, -1).map((p) => (
            <span key={p.id} className="flex gap-1">
              <Link href={`/folders/${p.id}`} className="hover:underline">{p.name}</Link>
              <span aria-hidden>/</span>
            </span>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <AppearancePicker name={folder.name} icon={look.icon} color={look.color} size="md" onChange={changeLook} />
          <h1 className="min-w-0 flex-1 text-xl font-semibold">
            <InlineEdit value={folder.name} label="Folder name" editOn="click" onSave={(name) => void rename(name)} />
          </h1>
          <Button size="sm" onClick={() => void newDoc()}>
            <FilePlusIcon />
            New doc
          </Button>
          <Button size="sm" variant="outline" onClick={() => void newBoard()}>
            <LayoutGridIcon />
            New board
          </Button>
          <Button size="sm" variant="outline" onClick={() => void newBoard("goals")}>
            <TargetIcon />
            New goals
          </Button>
          <Button size="sm" variant="outline" disabled={!canNest} title={canNest ? undefined : `Folders nest at most ${MAX_DEPTH} levels deep`} onClick={() => setAdding(true)}>
            <FolderPlusIcon />
            New folder
          </Button>
          <UploadButton label="Upload files" onFiles={(list) => void upload(list)} />
          <ConfirmDelete
            label="Delete folder"
            title={`Delete “${folder.name}”?`}
            description="Its boards, subfolders, docs and files are deleted too. You can undo it from the message that follows."
            onConfirm={() => void remove()}
          />
        </div>
        {adding ? <InlineInput placeholder="Folder name" onSubmit={(name) => void newFolder(name)} onCancel={() => setAdding(false)} /> : null}
        {uploading > 0 ? <p className="text-sm text-muted-foreground">Uploading {uploading} file{uploading === 1 ? "" : "s"}…</p> : null}
        <ContentsSections boards={boards} folders={folders} docs={docs} files={files} />
        {empty ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">This folder is empty. Add a board or a doc, or drop files here.</p> : null}
      </div>
    </DropZone>
  );
}
