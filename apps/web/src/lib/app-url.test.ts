import { expect, test } from "vitest";
import { resolveAppUrl } from "./app-url";

test("BETTER_AUTH_URL wins, then the Vercel branch address, then localhost", () => {
  expect(resolveAppUrl({ BETTER_AUTH_URL: "https://tuesdaywork.com", VERCEL_BRANCH_URL: "x.vercel.app" })).toBe("https://tuesdaywork.com");
  expect(resolveAppUrl({ VERCEL_BRANCH_URL: "tuesday-git-a-b.vercel.app" })).toBe("https://tuesday-git-a-b.vercel.app");
  expect(resolveAppUrl({})).toBe("http://localhost:3000");
  expect(resolveAppUrl({ BETTER_AUTH_URL: "" })).toBe("http://localhost:3000");
});
