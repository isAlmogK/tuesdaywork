import { FolderView } from "@/folders/folder-view";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";

export default async function FolderPage({ params }: { params: Promise<{ folderId: string }> }) {
  const { folderId } = await params;
  const caller = await requireCaller();
  const contents = await orNotFound(call(caller, "folders.get", { folderId }));
  return <FolderView key={contents.folder.id} initial={contents} />;
}
