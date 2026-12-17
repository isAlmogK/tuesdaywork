import type { SidebarDoc, SidebarFile, SidebarFolder } from "@/lib/types";

export interface TreeFolder { id: string; name: string; folders: TreeFolder[]; docs: SidebarDoc[]; files: SidebarFile[] }
export interface Tree { folders: TreeFolder[]; docs: SidebarDoc[]; files: SidebarFile[] }

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** Nests the flat lists. Folders keep their order (folders.list sorts by position); docs sort by title, files by name. */
export function buildTree(input: { folders: SidebarFolder[]; docs: SidebarDoc[]; files: SidebarFile[] }): Tree {
  const nodes = new Map<string, TreeFolder>(input.folders.map((f) => [f.id, { id: f.id, name: f.name, folders: [], docs: [], files: [] }]));
  const root: Tree = { folders: [], docs: [], files: [] };
  const home = (folderId: string | null) => (folderId ? nodes.get(folderId) : undefined) ?? root;
  for (const f of input.folders) home(f.parentId).folders.push(nodes.get(f.id)!);
  for (const d of [...input.docs].sort((a, b) => byName(a.title, b.title))) home(d.folderId).docs.push(d);
  for (const f of [...input.files].sort((a, b) => byName(a.name, b.name))) home(f.folderId).files.push(f);
  return root;
}
