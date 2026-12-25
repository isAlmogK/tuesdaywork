import { expect, test } from "vitest";
import { resolveAppUrl } from "./app-url";

test("BETTER_AUTH_URL wins, then the Vercel branch address, then localhost", () => {
  expect(resolveAppUrl({ BETTER_AUTH_URL: "https://tuesdaywork.com", VERCEL_BRANCH_URL: "x.vercel.app" })).toBe("https://tuesdaywork.com");
  expect(resolveAppUrl({ VERCEL_BRANCH_URL: "tuesday-git-a-b.vercel.app" })).toBe("https://tuesday-git-a-b.vercel.app");
  expect(resolveAppUrl({})).toBe("http://localhost:3000");
  expect(resolveAppUrl({ BETTER_AUTH_URL: "" })).toBe("http://localhost:3000");
});

test("production on Vercel falls back to the project's production address", () => {
  const vercel = { VERCEL_PROJECT_PRODUCTION_URL: "tuesday-abc.vercel.app", VERCEL_BRANCH_URL: "tuesday-git-main-abc.vercel.app" };
  expect(resolveAppUrl({ ...vercel, VERCEL_ENV: "production" })).toBe("https://tuesday-abc.vercel.app");
  expect(resolveAppUrl({ ...vercel, VERCEL_ENV: "production", BETTER_AUTH_URL: "https://work.example.com" })).toBe("https://work.example.com");
  // Vercel sets the production address on previews too: a preview keeps signing in on its own address.
  expect(resolveAppUrl({ ...vercel, VERCEL_ENV: "preview" })).toBe("https://tuesday-git-main-abc.vercel.app");
  expect(resolveAppUrl({ VERCEL_ENV: "production", VERCEL_BRANCH_URL: "tuesday-git-main-abc.vercel.app" })).toBe("https://tuesday-git-main-abc.vercel.app");
});
