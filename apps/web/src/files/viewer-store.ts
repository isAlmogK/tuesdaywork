import { setBoardUrl } from "@/board/url-actions";
import type { UiCaller } from "@/lib/call-context";
import { uiCall } from "@/server/ui-call";

/** How to reach a file: My Work can show an item of another team, whose files are read as that team. */
export interface FileSource { call: UiCaller; otherTeam: string | null }

// The viewer sits in the app's shell, outside the item that opened it, so the source is kept here. After a reload it is
// gone and the file is looked up in the active team.
const sources = new Map<string, FileSource>();
export const sourceFor = (fileId: string): FileSource => sources.get(fileId) ?? { call: uiCall, otherTeam: null };

/** Opens the viewer (files/file-viewer.tsx) through the address, so Back closes it and the link can be shared. */
export function openFileViewer(fileId: string, source: FileSource) {
  if (source.otherTeam) sources.set(fileId, source);
  else sources.delete(fileId);
  setBoardUrl({ file: fileId }, "push");
}
export const closeFileViewer = () => setBoardUrl({ file: null }, "push");
