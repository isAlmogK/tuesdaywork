import { NextRequest } from "next/server";
import { afterEach, expect, test } from "vitest";
import { captureLink } from "@/lib/test-mailbox";
import { GET } from "./route";

const request = (email: string) => new NextRequest(`http://localhost:3100/api/test/magic-link?email=${encodeURIComponent(email)}`);

afterEach(() => {
  process.env.TUESDAY_E2E = "1";
});

test("returns the latest magic link captured for the email", async () => {
  captureLink("Route@Test.local", "http://localhost:3100/api/auth/magic-link/verify?token=old");
  captureLink("route@test.local", "http://localhost:3100/accept-invite/abc");
  captureLink("route@test.local", "http://localhost:3100/api/auth/magic-link/verify?token=new");
  const res = GET(request("ROUTE@test.local"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ url: "http://localhost:3100/api/auth/magic-link/verify?token=new" });
});

test("returns null when nothing was sent to the email", async () => {
  const res = GET(request("nobody@test.local"));
  expect(await res.json()).toEqual({ url: null });
});

test("is a 404 unless TUESDAY_E2E=1", async () => {
  captureLink("hidden@test.local", "http://localhost:3100/api/auth/magic-link/verify?token=secret");
  delete process.env.TUESDAY_E2E;
  const res = GET(request("hidden@test.local"));
  expect(res.status).toBe(404);
  expect(await res.text()).toBe("");
});
