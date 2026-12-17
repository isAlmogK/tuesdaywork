import { NextRequest } from "next/server";
import { expect, test } from "vitest";
import { proxy } from "@/proxy";
import { securityTxt } from "./security-txt";

const YEAR_MS = 365 * 86_400_000;
const fields = (body: string) => Object.fromEntries(body.trim().split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));

test("security.txt names the contact address, English, its own address and an expiry under a year ahead", () => {
  const now = new Date("2026-12-17T15:30:00Z");
  const f = fields(securityTxt({ email: "hello@tuesdaywork.com", appUrl: "https://tuesdaywork.com/", now }));
  expect(Object.keys(f)).toEqual(["Contact", "Expires", "Preferred-Languages", "Canonical"]);
  expect(f.Contact).toBe("mailto:hello@tuesdaywork.com");
  expect(f["Preferred-Languages"]).toBe("en");
  expect(f.Canonical).toBe("https://tuesdaywork.com/.well-known/security.txt");
  // RFC 9116: an ISO date-time, in the future and less than a year ahead.
  expect(f.Expires).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const expires = Date.parse(f.Expires!);
  expect(expires).toBeGreaterThan(now.getTime());
  expect(expires - now.getTime()).toBeLessThan(YEAR_MS);
});

test("with no contact address it points at the contact page", () => {
  const f = fields(securityTxt({ email: null, appUrl: "https://tuesdaywork.com", now: new Date() }));
  expect(f.Contact).toBe("https://tuesdaywork.com/contact");
});

test("the expiry moves with the day it is read, so it never runs out", () => {
  for (const iso of ["2026-01-01T00:00:00Z", "2027-06-30T23:59:59Z", "2030-12-31T12:00:00Z"]) {
    const now = new Date(iso);
    const expires = Date.parse(fields(securityTxt({ email: null, appUrl: "http://localhost:3000", now })).Expires!);
    expect(expires, iso).toBeGreaterThan(now.getTime());
    expect(expires - now.getTime(), iso).toBeLessThan(YEAR_MS);
  }
});

test("it is reachable signed out", () => {
  expect(proxy(new NextRequest("http://localhost:3000/.well-known/security.txt")).headers.get("x-middleware-next")).toBe("1");
});
