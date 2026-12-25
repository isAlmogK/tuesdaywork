import type { ActionInput, ActionName, ActionOutput } from "@tuesday/core";
import { docMarkdown, fileBase } from "@/docs/export";
import { linksOf, withAllLinks } from "@/docs/links";
import type { ZipEntry } from "./zip";

type Manifest = ActionOutput<"export.manifest">;
type Kind = ActionInput<"export.records">["kind"];

export interface ExportDeps {
  call<N extends ActionName>(name: N, input: ActionInput<N>): Promise<ActionOutput<N>>;
  /** A stored file's bytes, or null when storage has none. */
  open(fileId: string): Promise<ReadableStream<Uint8Array> | null>;
  origin: string;
  now: Date;
}

/** More than this can't be sent before Vercel ends the download (five minutes). */
export const MAX_EXPORT_FILES_BYTES = 1024 ** 3;
/** A zip without zip64 holds 65,535 entries; the rest is room for boards, docs and data. */
const MAX_EXPORT_FILES = 40_000;

export const filesFit = (m: Pick<Manifest, "filesBytes" | "files">) => m.filesBytes <= MAX_EXPORT_FILES_BYTES && m.files.length <= MAX_EXPORT_FILES;

const isGone = (err: unknown) => err instanceof Error && (err as { code?: unknown }).code === "not_found";

/** Hands out paths, each once: a second "Plan.md" becomes "Plan (2).md". Mac and Windows ignore case, so this does too.
 *  `folders` are paths no file may take. */
function pathMaker(folders: string[] = []) {
  const taken = new Set(folders.map((f) => f.toLowerCase()));
  return (folder: string, name: string, extension = "") => {
    for (let n = 1; ; n++) {
      const path = `${folder}/${name}${n > 1 ? ` (${n})` : ""}${extension}`;
      if (taken.has(path.toLowerCase())) continue;
      taken.add(path.toLowerCase());
      return path;
    }
  };
}

function splitName(name: string): [base: string, extension: string] {
  const match = /^(.+)(\.[A-Za-z0-9]{1,12})$/.exec(name.trim());
  return match ? [fileBase(match[1]!), match[2]!] : [fileBase(name), ""];
}

/** Where everything goes. Folder names are given out once per parent, so two workspaces named alike stay apart. */
function layout(m: Manifest) {
  const unique = pathMaker();
  const place = new Map<string, string>();
  for (const w of m.workspaces) place.set(w.id, unique("", fileBase(w.name)));
  const folders = new Map(m.folders.map((f) => [f.id, f]));
  const folderPlace = (id: string, depth = 0): string | null => {
    const known = place.get(id);
    if (known) return known;
    const folder = folders.get(id);
    if (!folder) return null;
    const parent = (folder.parentId && depth < 100 ? folderPlace(folder.parentId, depth + 1) : null) ?? place.get(folder.workspaceId) ?? "/Other";
    const path = unique(parent, fileBase(folder.name));
    place.set(id, path);
    return path;
  };
  const at = (x: { workspaceId: string; folderId: string | null }) => (x.folderId ? folderPlace(x.folderId) : null) ?? place.get(x.workspaceId) ?? "/Other";

  for (const f of m.folders) folderPlace(f.id);
  const places = [...place.values()];
  const boardPath = pathMaker(places.map((p) => `boards${p}`));
  const docPath = pathMaker(places.map((p) => `docs${p}`));
  const boards = m.boards.map((b) => ({ id: b.id, folder: `${at(b)}/${fileBase(b.name)}`, path: boardPath(`boards${at(b)}`, fileBase(b.name), ".csv") }));
  const docs = m.docs.map((d) => ({ id: d.id, folder: `${at(d)}/${fileBase(d.title)}`, path: docPath(`docs${at(d)}`, fileBase(d.title), ".md") }));
  // A file sits in a folder named after its board or doc, or in its own folder.
  const owner = new Map([...boards, ...docs].map((x) => [x.id, x.folder]));
  const filePath = pathMaker([...places, ...owner.values()].map((p) => `files${p}`));
  return {
    boards, docs,
    files: m.files.map((f) => {
      const [base, extension] = splitName(f.name);
      return { id: f.id, path: filePath(`files${owner.get(f.boardId ?? f.docId ?? "") ?? at(f)}`, base, extension) };
    }),
  };
}

const DATA: Kind[] = ["workspaces", "folders", "boards", "items", "updates", "docs", "automations", "forms", "emails", "members", "files"];

/**
 * A team's export, one entry at a time: boards as CSV, docs as Markdown, the uploaded files, every record as JSON and a
 * README. Each entry is its own action call, so no transaction stays open while the zip downloads. What disappears
 * meanwhile is named in the README; any other failure throws.
 */
export async function* teamEntries(deps: ExportDeps, opts: { files: boolean }, manifest?: Manifest): AsyncGenerator<ZipEntry> {
  const m = manifest ?? await deps.call("export.manifest", {});
  const { boards, docs, files } = layout(m);
  const missing: string[] = [];

  for (const b of boards) {
    try {
      yield { path: b.path, body: (await deps.call("boards.export", { boardId: b.id })).csv };
    } catch (err) {
      if (!isGone(err)) throw err;
      missing.push(b.path);
    }
  }
  for (const d of docs) {
    try {
      const doc = await deps.call("docs.get", { docId: d.id });
      const links = await withAllLinks(doc.body, linksOf(doc.links), async (itemIds) => (await deps.call("docs.links", { itemIds })).links);
      yield { path: d.path, body: docMarkdown({ title: doc.title, body: doc.body, links, origin: deps.origin }) };
    } catch (err) {
      if (!isGone(err)) throw err;
      missing.push(d.path);
    }
  }
  const saved = new Map<string, string>();
  if (opts.files) {
    for (const f of files) {
      const body = await deps.open(f.id);
      if (!body) {
        missing.push(f.path);
        continue;
      }
      saved.set(f.id, f.path);
      yield { path: f.path, body };
    }
  }
  // Files last: their records say where each one ended up.
  for (const kind of DATA) {
    yield {
      path: `data/${kind}.json`,
      body: records(deps, kind, kind === "files" ? (r) => ({ ...r, path: saved.get(String(r.id)) ?? null }) : undefined),
    };
  }
  yield { path: "README.txt", body: readme(m, deps.now, opts.files, missing) };
}

async function* records(deps: ExportDeps, kind: Kind, change: (r: Record<string, unknown>) => Record<string, unknown> = (r) => r): AsyncGenerator<string> {
  let first = true;
  let after: string | undefined;
  yield "[";
  do {
    const page: ActionOutput<"export.records"> = await deps.call("export.records", after ? { kind, after } : { kind });
    if (page.records.length) {
      yield page.records.map((r, i) => `${first && i === 0 ? "\n" : ",\n"}${JSON.stringify(change(r))}`).join("");
      first = false;
    }
    after = page.next ?? undefined;
  } while (after);
  yield "\n]\n";
}

function readme(m: Manifest, now: Date, withFiles: boolean, missing: string[]): string {
  const lines = [
    `${m.team.name}: everything in Tuesday, exported ${now.toISOString().slice(0, 10)}${withFiles ? "" : ", without the uploaded files"}`,
    "",
    "boards/   One CSV per board, in its workspace and folder. Opens in Excel, Numbers and Google Sheets,",
    "          and Tuesday's import reads it back.",
    "docs/     One Markdown file per doc.",
    ...(withFiles ? ["files/    The uploaded files, in a folder named after their board or doc."] : []),
    "data/     Everything as JSON: workspaces, folders, boards with their groups and columns, items with their",
    "          values, updates, docs, automations, forms, emails, members and files.",
    "          Records point at each other by id.",
    "",
    "Left out: passwords, sign-ins and API tokens; connected accounts and calendars; webhook secrets, form links,",
    "AI and lookup keys and mailbox passwords; anything deleted; the activity log; each person's own settings.",
    "Automations keep the addresses they send webhooks to, so treat this file as private.",
  ];
  if (missing.length) lines.push("", "Not in this export, because they were deleted meanwhile or are missing from storage:", ...missing.map((p) => `- ${p}`));
  return `${lines.join("\n")}\n`;
}
