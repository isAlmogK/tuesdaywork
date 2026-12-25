import { expect, test, vi } from "vitest";
import { filesFit, MAX_EXPORT_FILES_BYTES, teamEntries } from "./team-export";

const W = "00000000-0000-4000-8000-0000000000a1";
const manifest = {
  team: { id: "t", name: "Lumen / Studio" },
  workspaces: [{ id: W, name: "Studio" }, { id: "w2", name: "studio" }],
  folders: [{ id: "f1", workspaceId: W, parentId: null, name: "Clients" }, { id: "f2", workspaceId: W, parentId: "f1", name: "../Acme" }],
  boards: [
    { id: "b1", workspaceId: W, folderId: "f2", name: "Launch" }, { id: "b2", workspaceId: W, folderId: "f2", name: "launch" },
    { id: "b3", workspaceId: "w2", folderId: null, name: "Ops" },
  ],
  docs: [{ id: "d1", workspaceId: W, folderId: null, title: "Plan" }],
  files: [
    { id: "x1", workspaceId: W, folderId: null, docId: null, boardId: "b1", name: "photo.png", size: 3 },
    { id: "x2", workspaceId: W, folderId: null, docId: null, boardId: "b1", name: "Photo.png", size: 3 },
    { id: "x3", workspaceId: W, folderId: "f1", docId: null, boardId: null, name: "gone.pdf", size: 3 },
    { id: "x4", workspaceId: W, folderId: null, docId: "d1", boardId: null, name: `${"long".repeat(40)}.pdf`, size: 3 },
  ],
  filesBytes: 12,
};
const bodyOf = async (body: unknown): Promise<string> => {
  if (typeof body === "string") return body;
  if (body instanceof ReadableStream) return new Response(body).text();
  let out = "";
  for await (const part of body as AsyncIterable<string>) out += part;
  return out;
};

function setup(over: Record<string, (input: never) => unknown> = {}) {
  const calls: string[] = [];
  const call = vi.fn(async (name: string, input: { boardId?: string; docId?: string; kind?: string; after?: string }) => {
    calls.push(name);
    if (over[name]) return over[name](input as never);
    if (name === "export.manifest") return manifest;
    if (name === "boards.export") return { fileName: "x.csv", csv: `csv ${input.boardId}`, items: 1 };
    if (name === "docs.get") return { title: "Plan", body: "See [it](tuesday://item/5f0c2b8e-0000-4000-8000-00000000000a)", links: [{ itemId: "5f0c2b8e-0000-4000-8000-00000000000a", boardId: "b1" }] };
    if (input.kind === "items") return input.after ? { records: [{ id: "i2" }], next: null } : { records: [{ id: "i1" }], next: "i1" };
    if (input.kind === "files") return { records: manifest.files.map((f) => ({ id: f.id, name: f.name })), next: null };
    return { records: [], next: null };
  });
  const open = vi.fn(async (id: string) => (id === "x3" ? null : new Response(`bytes ${id}`).body!));
  return { calls, open, deps: { call: call as never, open, origin: "https://tuesday.example", now: new Date("2026-12-25T10:00:00Z") } };
}
async function run(files: boolean, s = setup()) {
  const out: Record<string, string> = {};
  for await (const e of teamEntries(s.deps, { files })) {
    expect(out[e.path], `two entries at ${e.path}`).toBeUndefined();
    out[e.path] = await bodyOf(e.body);
  }
  return { out, s };
}

test("every board, doc and file lands in its workspace's folders, under names that never clash or climb out", async () => {
  const { out } = await run(true);
  expect(Object.keys(out).filter((p) => !p.startsWith("data/"))).toEqual([
    "boards/Studio/Clients/Acme/Launch.csv", "boards/Studio/Clients/Acme/launch (2).csv", "boards/studio (2)/Ops.csv",
    "docs/Studio/Plan.md",
    "files/Studio/Clients/Acme/Launch/photo.png", "files/Studio/Clients/Acme/Launch/Photo (2).png",
    `files/Studio/Plan/${"long".repeat(25)}.pdf`,
    "README.txt",
  ]);
  expect(out["boards/Studio/Clients/Acme/launch (2).csv"]).toBe("csv b2");
  expect(out["files/Studio/Clients/Acme/Launch/Photo (2).png"]).toBe("bytes x2");
  expect(out["docs/Studio/Plan.md"]).toBe("# Plan\n\nSee [it](https://tuesday.example/boards/b1?item=5f0c2b8e-0000-4000-8000-00000000000a)\n");
});

test("records are whole JSON lists, page after page, and files say where they are", async () => {
  const { out } = await run(true);
  expect(Object.keys(out).filter((p) => p.startsWith("data/")).sort()).toEqual(
    ["automations", "boards", "docs", "emails", "files", "folders", "forms", "items", "members", "updates", "workspaces"].map((k) => `data/${k}.json`),
  );
  expect(JSON.parse(out["data/items.json"]!)).toEqual([{ id: "i1" }, { id: "i2" }]);
  expect(JSON.parse(out["data/emails.json"]!)).toEqual([]);
  expect(JSON.parse(out["data/files.json"]!).map((f: { id: string; path: string | null }) => [f.id, f.path])).toEqual([
    ["x1", "files/Studio/Clients/Acme/Launch/photo.png"], ["x2", "files/Studio/Clients/Acme/Launch/Photo (2).png"], ["x3", null],
    ["x4", `files/Studio/Plan/${"long".repeat(25)}.pdf`],
  ]);
});

test("a file missing from storage and a board deleted meanwhile are named in the README, and the rest goes on", async () => {
  const s = setup({ "boards.export": ({ boardId }: { boardId: string }) => {
    if (boardId === "b1") throw Object.assign(new Error("Board not found"), { code: "not_found" });
    return { csv: "csv", fileName: "", items: 0 };
  } });
  const { out } = await run(true, s);
  expect(out["README.txt"]).toContain("gone.pdf");
  expect(out["README.txt"]).toContain("boards/Studio/Clients/Acme/Launch.csv");
  expect(Object.keys(out)).not.toContain("boards/Studio/Clients/Acme/Launch.csv");
  expect(out["docs/Studio/Plan.md"]).toBeDefined();
});

test("any other failure stops the export instead of leaving a hole", async () => {
  await expect(run(true, setup({ "docs.get": () => { throw new Error("database is down"); } }))).rejects.toThrow("database is down");
});

test("without files none are opened, and the README and data/files.json say so", async () => {
  const { out, s } = await run(false);
  expect(s.open).not.toHaveBeenCalled();
  expect(Object.keys(out).some((p) => p.startsWith("files/"))).toBe(false);
  expect(out["README.txt"]).toContain("without the uploaded files");
  expect(JSON.parse(out["data/files.json"]!)[0].path).toBeNull();
});

test("the README says what is left out", async () => {
  const { out } = await run(true);
  for (const word of ["Lumen / Studio", "2026-12-25", "passwords", "API tokens", "webhook secrets", "form links", "deleted", "activity log"]) expect(out["README.txt"]).toContain(word);
});

test("files fit up to 1 GB", () => {
  expect(filesFit({ filesBytes: MAX_EXPORT_FILES_BYTES, files: [] })).toBe(true);
  expect(filesFit({ filesBytes: MAX_EXPORT_FILES_BYTES + 1, files: [] })).toBe(false);
});

test("a file never takes the path of a folder next to it", async () => {
  const s = setup({ "export.manifest": () => ({
    ...manifest, docs: [], folders: [{ id: "f1", workspaceId: W, parentId: null, name: "Clients" }], boards: [{ id: "b1", workspaceId: W, folderId: null, name: "Launch" }],
    files: [
      { id: "y1", workspaceId: W, folderId: null, docId: null, boardId: null, name: "launch", size: 1 }, { id: "y2", workspaceId: W, folderId: null, docId: null, boardId: null, name: "Clients", size: 1 },
      { id: "y3", workspaceId: W, folderId: null, docId: null, boardId: "b1", name: "a.png", size: 1 }, { id: "y4", workspaceId: W, folderId: "f1", docId: null, boardId: null, name: "b.png", size: 1 },
    ],
  }) });
  const { out } = await run(true, s);
  expect(Object.keys(out).filter((p) => p.startsWith("files/"))).toEqual([
    "files/Studio/launch (2)", "files/Studio/Clients (2)", "files/Studio/Launch/a.png", "files/Studio/Clients/b.png",
  ]);
});
