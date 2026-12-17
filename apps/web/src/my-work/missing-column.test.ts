import { expect, test } from "vitest";
import { missingColumnText } from "./missing-column";

test("names the board, and its subitems for a subitem", () => {
  expect(missingColumnText("Priority", "Roadmap", false)).toBe("Roadmap has no Priority column");
  expect(missingColumnText("Status", "Roadmap", true)).toBe("Subitems on Roadmap have no Status column");
});
