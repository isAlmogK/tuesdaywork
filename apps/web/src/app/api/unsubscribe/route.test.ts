import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { unsubscribeLink } from "@/lib/core";
import { POST } from "./route";

vi.mock("@/lib/core", () => ({
  unsubscribeLink: vi.fn(async (t: string) => (t === "good" ? { ok: true, teamName: "Acme", kinds: ["mention"] } : { ok: false })),
}));
beforeEach(() => vi.mocked(unsubscribeLink).mockClear());

const post = (t: string | null) => POST(new NextRequest(`http://localhost/api/unsubscribe${t === null ? "" : `?t=${encodeURIComponent(t)}`}`, {
  method: "POST", body: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" },
}));

test("a good token turns the kinds off and answers 200 with no body", async () => {
  const res = await post("good");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("");
  expect(unsubscribeLink).toHaveBeenCalledWith("good");
});

test("a bad or missing token is 400", async () => {
  expect((await post("bad")).status).toBe(400);
  expect((await post(null)).status).toBe(400);
});
