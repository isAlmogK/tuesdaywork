import { afterEach, expect, test, vi } from "vitest";
import { formatSize, isImage, uploadFile, uploadSupportFile } from "./upload";

afterEach(() => vi.unstubAllGlobals());

test("starts the upload, PUTs the bytes to the returned URL, then finishes it", async () => {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === "/api/uploads") return Response.json({ ok: true, data: { upload: "tok", url: "https://r2.example/put", headers: { "content-type": "text/plain" } } }, { status: 201 });
    if (url === "https://r2.example/put") return new Response(null, { status: 200 });
    return Response.json({ ok: true, data: { file: { id: "f1" }, item: null } }, { status: 201 });
  });
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadFile(new File(["hi"], "a.txt", { type: "text/plain" }), { itemId: "i1", columnId: "c1" })).toEqual({ ok: true, data: { file: { id: "f1" }, item: null } });
  const [[startUrl, startInit], [putUrl, putInit], [finishUrl, finishInit]] = fetchMock.mock.calls as [string, RequestInit][];
  expect(startUrl).toBe("/api/uploads");
  expect(JSON.parse(startInit.body as string)).toEqual({ purpose: "file", target: { itemId: "i1", columnId: "c1" }, name: "a.txt", mime: "text/plain", size: 2 });
  expect([putUrl, putInit.method, putInit.headers, (putInit.body as File).name]).toEqual(["https://r2.example/put", "PUT", { "content-type": "text/plain" }, "a.txt"]);
  expect([finishUrl, JSON.parse(finishInit.body as string)]).toEqual(["/api/uploads/finish", { upload: "tok" }]);
});

test("a file for an update sends its target as is", async () => {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => url === "/api/uploads"
    ? Response.json({ ok: true, data: { upload: "tok", url: "/put", headers: {} } }, { status: 201 })
    : url === "/put" ? new Response(null, { status: 200 }) : Response.json({ ok: true, data: { file: { id: "f1" }, item: null } }, { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadFile(new File(["x"], "x.png", { type: "image/png" }), { itemId: "i1", forUpdate: true })).toMatchObject({ ok: true });
  const [, startInit] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(JSON.parse(startInit.body as string).target).toEqual({ itemId: "i1", forUpdate: true });
});

test("a failed PUT stops before finishing", async () => {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => url === "/api/uploads"
    ? Response.json({ ok: true, data: { upload: "tok", url: "/put", headers: {} } }, { status: 201 })
    : new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadFile(new File(["x"], "x.txt"), { workspaceId: "w" })).toEqual({ ok: false, code: "unknown", message: "The upload failed (403)." });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("refuses files over 25 MB before sending, and reports network errors", async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => { throw new TypeError("offline"); });
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadFile({ size: 26 * 1024 * 1024, name: "big.bin" } as File, { workspaceId: "w" })).toMatchObject({ ok: false, message: "big.bin is over 25 MB" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await uploadFile(new File(["x"], "x.txt"), { workspaceId: "w" })).toMatchObject({ ok: false, code: "unknown" });
});

test("a refusal that isn't JSON (a proxy's 413) reports its status, not a connection problem", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>413 Request Entity Too Large</html>", { status: 413, headers: { "content-type": "text/html" } })));
  expect(await uploadFile(new File(["x"], "x.txt"), { workspaceId: "w" })).toEqual({ ok: false, code: "unknown", message: "The upload failed (413)." });
});

test("images and sizes", () => {
  expect(isImage("image/png")).toBe(true);
  expect(isImage("image/svg+xml")).toBe(false);
  expect([formatSize(500), formatSize(2048), formatSize(5.5 * 1024 * 1024)]).toEqual(["500 B", "2 KB", "5.5 MB"]);
});

test("a support screenshot starts as support, is PUT, and is never finished (the request carries its token)", async () => {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => url === "/api/uploads"
    ? Response.json({ ok: true, data: { upload: "tok", url: "/put", headers: {} } }, { status: 201 })
    : new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadSupportFile(new File(["x"], "shot.png", { type: "image/png" }))).toEqual({ ok: true, data: { upload: "tok" } });
  expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ purpose: "support", name: "shot.png", mime: "image/png", size: 1 });
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/uploads", "/put"]);
  expect(await uploadSupportFile(new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }))).toMatchObject({ ok: false, code: "invalid" });
});
