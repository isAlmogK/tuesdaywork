import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { openFile, storage } from "@/lib/core";
import { GET } from "./route";

vi.mock("@/lib/core", () => ({
  getCaller: async () => ({ accountId: "a", actor: { userId: "u", role: "member", via: "ui" } }),
  openFile: vi.fn(),
  storage: { get: vi.fn() },
}));
vi.mock("@/lib/bearer", () => ({ getCallerFromBearer: async () => null }));

// The key of a file saved since it was uploaded: not its id's.
const KEY = "files/5f0c2b8e-0000-4000-8000-0000000000ff";
const file = (name: string, mime: string) =>
  vi.mocked(openFile).mockResolvedValue({ file: { id: "5f0c2b8e-0000-4000-8000-000000000001", name, mime, size: 3 }, storageKey: KEY } as never);
const get = (q = "") => GET(new NextRequest(`http://localhost/api/files/x${q}`), { params: Promise.resolve({ id: "x" }) });

beforeEach(() => {
  file("photo.png", "image/png");
  storage.presignGet = undefined;
  vi.mocked(storage.get).mockReset().mockImplementation(async () => new Response("abc").body);
});

test("with presign, a download redirects to a short-lived URL", async () => {
  storage.presignGet = vi.fn(async () => "https://r2.example/signed");
  const res = await get("?inline=1");
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("https://r2.example/signed");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(storage.presignGet).toHaveBeenCalledWith(KEY, {
    contentType: "image/png", contentDisposition: expect.stringMatching(/^inline;/), expiresIn: 300,
  });
  expect(storage.get).not.toHaveBeenCalled();
});

test("without ?inline=1 the presigned URL downloads as an attachment", async () => {
  storage.presignGet = vi.fn(async () => "https://r2.example/signed");
  await get();
  expect(vi.mocked(storage.presignGet).mock.calls.at(-1)![1].contentDisposition).toMatch(/^attachment;/);
});

test("from local disk, only a PDF shown inline leaves the sandbox, and only Tuesday may frame it", async () => {
  const csp = async (q: string) => (await get(q)).headers.get("content-security-policy");
  expect(await csp("?inline=1")).toBe("sandbox");
  expect(storage.get).toHaveBeenCalledWith(KEY);
  file("plan.pdf", "application/octet-stream");
  const pdf = await get("?inline=1");
  expect(pdf.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
  expect(pdf.headers.get("content-type")).toBe("application/pdf");
  expect(pdf.headers.get("content-disposition")).toMatch(/^inline;/);
  expect(pdf.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await csp("")).toBe("sandbox");
  file("page.html", "text/html");
  const html = await get("?inline=1");
  expect(html.headers.get("content-security-policy")).toBe("sandbox");
  expect(html.headers.get("content-disposition")).toMatch(/^attachment;/);
});
