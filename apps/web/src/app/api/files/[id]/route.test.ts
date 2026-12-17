import { NextRequest } from "next/server";
import { expect, test, vi } from "vitest";
import { storage } from "@/lib/core";
import { GET } from "./route";

vi.mock("@/lib/core", () => ({
  getCaller: async () => ({ accountId: "a", actor: { userId: "u", role: "member", via: "ui" } }),
  call: vi.fn(async () => ({ id: "5f0c2b8e-0000-4000-8000-000000000001", name: "photo.png", mime: "image/png", size: 3 })),
  storage: { presignGet: vi.fn(async () => "https://r2.example/signed"), get: vi.fn() },
}));
vi.mock("@/lib/bearer", () => ({ getCallerFromBearer: async () => null }));

const get = (q = "") => GET(new NextRequest(`http://localhost/api/files/x${q}`), { params: Promise.resolve({ id: "x" }) });

test("with presign, a download redirects to a short-lived URL", async () => {
  const res = await get("?inline=1");
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("https://r2.example/signed");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(storage.presignGet).toHaveBeenCalledWith("files/5f0c2b8e-0000-4000-8000-000000000001", {
    contentType: "image/png", contentDisposition: expect.stringMatching(/^inline;/), expiresIn: 300,
  });
  expect(storage.get).not.toHaveBeenCalled();
});

test("without ?inline=1 the presigned URL downloads as an attachment", async () => {
  await get();
  expect(vi.mocked(storage.presignGet!).mock.calls.at(-1)![1].contentDisposition).toMatch(/^attachment;/);
});
