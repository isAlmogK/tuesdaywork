import { expect, test } from "vitest";
import { contentDisposition, inlineType } from "./download";

test("only safe images and PDFs show inline", () => {
  const type = (mime: string, name = "a") => inlineType({ mime, name });
  expect(type("image/png")).toBe("image/png");
  expect(type("IMAGE/JPEG")).toBe("image/jpeg");
  expect(type("application/pdf")).toBe("application/pdf");
  expect(type("application/octet-stream", "a.pdf")).toBe("application/pdf");
  for (const mime of ["image/svg+xml", "text/html", "text/markdown", "text/plain", "application/octet-stream"]) expect(type(mime), mime).toBeNull();
});

test("Content-Disposition carries an ASCII fallback and the UTF-8 name", () => {
  expect(contentDisposition("plan.pdf", false)).toBe(`attachment; filename="plan.pdf"; filename*=UTF-8''plan.pdf`);
  expect(contentDisposition('résumé "v2".pdf', true)).toBe(`inline; filename="r_sum_ _v2_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%22v2%22.pdf`);
  expect(contentDisposition("it's (1).txt", false)).toBe(`attachment; filename="it's (1).txt"; filename*=UTF-8''it%27s%20%281%29.txt`);
});
