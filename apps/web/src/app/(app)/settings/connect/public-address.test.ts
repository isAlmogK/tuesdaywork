import { expect, test } from "vitest";
import { needsPublicAddress } from "./public-address";

test("local and plain-http addresses need a public address for Claude", () => {
  for (const url of ["http://localhost:3000", "https://localhost", "https://127.0.0.1:3000", "https://[::1]:3000",
    "https://tuesday.localhost", "https://tuesday.test", "http://tuesday.example.com"]) {
    expect(needsPublicAddress(url), url).toBe(true);
  }
});

test("a public https address is fine", () => {
  expect(needsPublicAddress("https://tuesday.example.com")).toBe(false);
  expect(needsPublicAddress("https://work.testing.io")).toBe(false);
});
