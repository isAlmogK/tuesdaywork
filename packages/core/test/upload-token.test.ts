import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { signUpload, UPLOAD_TTL_MS, type UploadClaims, verifyUpload } from "../src/storage/upload-token.ts";

const claims = (over: Partial<UploadClaims> = {}): UploadClaims => ({
  id: randomUUID(), purpose: "file", name: "a.pdf", mime: "application/pdf", size: 10,
  accountId: "acc", userId: "user", target: { workspaceId: randomUUID() }, exp: Date.now() + UPLOAD_TTL_MS, ...over,
});

test("a signed token verifies and returns its claims", () => {
  const c = claims();
  expect(verifyUpload("s1", signUpload("s1", c))).toEqual(c);
});

test("a wrong secret, a changed body or junk is refused", () => {
  const token = signUpload("s1", claims());
  expect(verifyUpload("s2", token)).toBeNull();
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...claims(), size: 999 })).toString("base64url");
  expect(verifyUpload("s1", `${forged}.${sig}`)).toBeNull();
  expect(verifyUpload("s1", `${body}.${sig}.x`)).toBeNull();
  expect(verifyUpload("s1", "nonsense")).toBeNull();
  expect(verifyUpload("", token)).toBeNull();
});

test("an expired token is refused", () => {
  const token = signUpload("s1", claims({ exp: 1000 }));
  expect(verifyUpload("s1", token, 999)).not.toBeNull();
  expect(verifyUpload("s1", token, 1000)).toBeNull();
});

test("an id that isn't a UUID is refused", () => {
  expect(verifyUpload("s1", signUpload("s1", claims({ id: "../files/x" })))).toBeNull();
});

test("signing needs a secret", () => {
  expect(() => signUpload("", claims())).toThrow();
});

test("a support token is refused where a form, import or item upload is expected, and the reverse", () => {
  const support = signUpload("s1", claims({ purpose: "support", accountId: null, target: undefined }));
  // The default is what the item, import and form routes expect.
  expect(verifyUpload("s1", support)).toBeNull();
  expect(verifyUpload("s1", support, Date.now(), ["file", "import"])).toBeNull();
  expect(verifyUpload("s1", support, Date.now(), ["form"])).toBeNull();
  expect(verifyUpload("s1", support, Date.now(), ["support"])).toMatchObject({ purpose: "support", accountId: null, userId: "user" });
  for (const purpose of ["file", "import", "form"] as const) {
    const token = signUpload("s1", claims({ purpose }));
    expect(verifyUpload("s1", token)).not.toBeNull();
    expect(verifyUpload("s1", token, Date.now(), ["support"])).toBeNull();
  }
});

test("a support token needs the person it was signed for; an unknown purpose is refused", () => {
  expect(verifyUpload("s1", signUpload("s1", claims({ purpose: "support", userId: undefined })), Date.now(), ["support"])).toBeNull();
  expect(verifyUpload("s1", signUpload("s1", claims({ purpose: "support", userId: "" })), Date.now(), ["support"])).toBeNull();
  const odd = signUpload("s1", claims({ purpose: "avatar" as never }));
  expect(verifyUpload("s1", odd)).toBeNull();
  expect(verifyUpload("s1", odd, Date.now(), ["avatar" as never])).toBeNull();
});
