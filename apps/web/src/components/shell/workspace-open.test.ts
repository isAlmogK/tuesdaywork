import { expect, test } from "vitest";
import { closedCookie, openOnNavigation, parseClosedCookie, WORKSPACES_CLOSED_COOKIE } from "./workspace-open";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("parses UUIDs joined by dots and drops anything else", () => {
  expect([...parseClosedCookie(`${A}.nope.${B}`)]).toEqual([A, B]);
  expect(parseClosedCookie(undefined).size).toBe(0);
  expect(parseClosedCookie("").size).toBe(0);
});

test("writes only workspaces that still exist", () => {
  expect(closedCookie([A, B], [A])).toBe(`${WORKSPACES_CLOSED_COOKIE}=${A}; path=/; max-age=31536000; samesite=lax`);
  expect(closedCookie([], [A])).toBe(`${WORKSPACES_CLOSED_COOKIE}=; path=/; max-age=31536000; samesite=lax`);
});

test("keeps at most 100 ids, under the 4 KB cookie limit", () => {
  const ids = Array.from({ length: 250 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const value = closedCookie(ids, ids).split(";")[0]!.split("=")[1]!;
  expect(value.split(".")).toHaveLength(100);
  expect(closedCookie(ids, ids).length).toBeLessThan(4096);
});

test("a written cookie reads back", () => {
  const value = closedCookie([A, B], [A, B]).split(";")[0]!.split("=")[1]!;
  expect([...parseClosedCookie(value)]).toEqual([A, B]);
});

test("a page load keeps the open page's workspace closed when it was closed", () => {
  // The first render has no earlier page: nothing opens, a refresh leaves closed workspaces closed.
  expect(openOnNavigation(A, A, new Set([A]))).toBeNull();
});

test("moving to a page in a closed workspace opens it", () => {
  expect(openOnNavigation(undefined, A, new Set([A]))).toBe(A);
  expect(openOnNavigation(B, A, new Set([A]))).toBe(A);
});

test("moving within a workspace, to an open one or off every workspace opens nothing", () => {
  expect(openOnNavigation(B, A, new Set([B]))).toBeNull();
  expect(openOnNavigation(A, undefined, new Set([A]))).toBeNull();
});
