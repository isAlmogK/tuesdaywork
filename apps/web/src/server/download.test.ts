import { expect, test } from "vitest";
import { contentDisposition, isInlineImage } from "./download";

test("only safe image types show inline", () => {
  expect(isInlineImage("image/png")).toBe(true);
  expect(isInlineImage("IMAGE/JPEG")).toBe(true);
  expect(isInlineImage("image/svg+xml")).toBe(false);
  expect(isInlineImage("text/html")).toBe(false);
});

test("Content-Disposition carries an ASCII fallback and the UTF-8 name", () => {
  expect(contentDisposition("plan.pdf", false)).toBe(`attachment; filename="plan.pdf"; filename*=UTF-8''plan.pdf`);
  expect(contentDisposition('résumé "v2".pdf', true)).toBe(`inline; filename="r_sum_ _v2_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%22v2%22.pdf`);
  expect(contentDisposition("it's (1).txt", false)).toBe(`attachment; filename="it's (1).txt"; filename*=UTF-8''it%27s%20%281%29.txt`);
});
