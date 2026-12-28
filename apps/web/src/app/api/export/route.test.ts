import { strFromU8, unzipSync } from "fflate";
import { TuesdayError } from "@tuesday/core/errors";
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { call, getCaller, openFile, storage } from "@/lib/core";
import { GET } from "./route";

const file = { id: "5f0c2b8e-0000-4000-8000-000000000001", workspaceId: "w", folderId: null, docId: null, boardId: null, name: "a.txt", size: 2 };
const manifest = { team: { id: "t", name: "Zoë & Co" }, workspaces: [{ id: "w", name: "Studio" }], folders: [], boards: [], docs: [], files: [file], filesBytes: 2 };
vi.mock("@/lib/core", () => ({
  getCaller: vi.fn(async () => ({ accountId: "a", actor: { userId: "u", role: "admin", via: "ui" } })),
  call: vi.fn(),
  openFile: vi.fn(async () => ({ file: {}, storageKey: "files/current" })),
  storage: { get: vi.fn(async () => new Response("hi").body) },
}));
const answer = (m: object = manifest) => vi.mocked(call).mockImplementation((async (_c: unknown, name: string) => (name === "export.manifest" ? m : { records: [], next: null })) as never);
beforeEach(() => { vi.clearAllMocks(); answer(); });
const get = (q = "") => GET(new NextRequest(`http://localhost/api/export${q}`));
const unzip = async (res: Response) => unzipSync(new Uint8Array(await res.arrayBuffer()));

test("an admin downloads one zip, with the files when asked for", async () => {
  const res = await get("?files=1");
  expect(res.headers.get("content-type")).toBe("application/zip");
  expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="Tuesday Zo_ & Co \d{4}-\d{2}-\d{2}\.zip"/);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  const zip = await unzip(res);
  expect(strFromU8(zip["files/Studio/a.txt"]!)).toBe("hi");
  expect(storage.get).toHaveBeenCalledWith("files/current");
  expect(Object.keys(await unzip(await get()))).not.toContain("files/Studio/a.txt");
});

test("a file deleted during the export is named in the README", async () => {
  vi.mocked(openFile).mockRejectedValueOnce(new TuesdayError("not_found", "File not found"));
  const zip = await unzip(await get("?files=1"));
  expect(zip["files/Studio/a.txt"]).toBeUndefined();
  expect(strFromU8(zip["README.txt"]!)).toContain("files/Studio/a.txt");
});

test("over 1 GB the files stay out even when asked for", async () => {
  answer({ ...manifest, filesBytes: 2 * 1024 ** 3 });
  await unzip(await get("?files=1"));
  expect(storage.get).not.toHaveBeenCalled();
});

test("signed out is 401 and a member is refused, both before any download starts", async () => {
  vi.mocked(getCaller).mockResolvedValueOnce(null);
  expect((await get()).status).toBe(401);
  vi.mocked(call).mockRejectedValueOnce(Object.assign(new Error("Admins only"), { code: "forbidden" }));
  const res = await get();
  expect(res.status).toBe(403);
  expect(await res.text()).toBe("Admins only");
});
