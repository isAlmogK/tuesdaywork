import { expect, test } from "vitest";
import { accentVars } from "./accent";

test("the accent becomes CSS variables for buttons questions and focus rings", () => {
  expect(accentVars("green")).toEqual({ "--form-accent": "var(--label-green-solid)", "--form-accent-on": "var(--label-green-on)", "--ring": "var(--label-green-solid)" });
  expect(accentVars("neon")).toEqual({ "--form-accent": "var(--label-gray-solid)", "--form-accent-on": "var(--label-gray-on)", "--ring": "var(--label-gray-solid)" });
});
