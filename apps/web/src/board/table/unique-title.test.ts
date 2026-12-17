import { expect, test } from "vitest";
import { uniqueTitle } from "./unique-title";

test("new columns get a title that is not taken yet", () => {
  expect(uniqueTitle(["Owner", "Status"], "Date")).toBe("Date");
  expect(uniqueTitle(["Status", "Status 2"], "Status")).toBe("Status 3");
  expect(uniqueTitle(["status"], "Status")).toBe("Status 2");
});
