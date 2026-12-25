import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { call, getCaller } from "@/lib/core";
import { GET } from "./route";

vi.mock("@/lib/core", () => ({
  getCaller: vi.fn(async () => ({ accountId: "a", actor: { userId: "u", role: "member", via: "ui" } })),
  call: vi.fn(async () => ({ fileName: "Launch plan.csv", csv: "\ufeffLaunch plan\r\n", items: 0 })),
}));

beforeEach(() => vi.clearAllMocks());
const get = () => GET(new NextRequest("http://localhost/api/boards/b1/csv"), { params: Promise.resolve({ id: "b1" }) });

test("a board downloads as a CSV file", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(call).toHaveBeenCalledWith(expect.anything(), "boards.export", { boardId: "b1" });
  expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
  expect(res.headers.get("content-disposition")).toContain('attachment; filename="Launch plan.csv"');
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  // Bytes, not .text(), which drops the byte-order mark Excel needs.
  expect([...new Uint8Array(await res.arrayBuffer())].slice(0, 3)).toEqual([0xef, 0xbb, 0xbf]);
});

test("signed out is 401, and a board that isn't there is 404", async () => {
  vi.mocked(getCaller).mockResolvedValueOnce(null);
  expect((await get()).status).toBe(401);
  vi.mocked(call).mockRejectedValueOnce(Object.assign(new Error("Board not found"), { code: "not_found" }));
  const res = await get();
  expect(res.status).not.toBe(200);
});
