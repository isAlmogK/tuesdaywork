import { expect, test } from "vitest";
import { commentLabel } from "./comment-label";

test("the bubble's label invites the first update, then counts them", () => {
  expect(commentLabel(0)).toBe("Add an update");
  expect(commentLabel(1)).toBe("1 update");
  expect(commentLabel(3)).toBe("3 updates");
});
