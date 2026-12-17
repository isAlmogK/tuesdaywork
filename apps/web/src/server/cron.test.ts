import { expect, test } from "vitest";
import { cronAccess } from "./cron";

test("the right bearer passes; anything else is unauthorized", () => {
  const env = { CRON_SECRET: "s3cret", NODE_ENV: "production" };
  expect(cronAccess("Bearer s3cret", env)).toBe("ok");
  expect(cronAccess("Bearer nope", env)).toBe("unauthorized");
  expect(cronAccess("s3cret", env)).toBe("unauthorized");
  expect(cronAccess(null, env)).toBe("unauthorized");
});

test("without CRON_SECRET, only development and test run; production, unset or anything else does nothing", () => {
  expect(cronAccess(null, { NODE_ENV: "production" })).toBe("unconfigured");
  expect(cronAccess("Bearer x", { CRON_SECRET: "", NODE_ENV: "production" })).toBe("unconfigured");
  expect(cronAccess(null, {})).toBe("unconfigured");
  expect(cronAccess(null, { NODE_ENV: "staging" })).toBe("unconfigured");
  expect(cronAccess(null, { NODE_ENV: "development" })).toBe("ok");
  expect(cronAccess(null, { NODE_ENV: "test" })).toBe("ok");
});
