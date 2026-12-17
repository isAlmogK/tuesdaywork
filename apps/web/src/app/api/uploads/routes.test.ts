import { randomUUID } from "node:crypto";
import { fileKey, importKey, incomingKey } from "@tuesday/core";
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { admitPublicFormUpload, call, planRefusalFor, storage } from "@/lib/core";
import { POST as finish } from "./finish/route";
import { PUT as putLocal } from "./local/route";
import { POST as start } from "./route";

const state = vi.hoisted(() => ({
  caller: null as null | { accountId: string; actor: { userId: string; role: "admin" | "member"; via: "ui" } }, form: null as unknown, userId: null as string | null,
}));

vi.mock("@/lib/core", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { LocalDiskStorage, signUpload, verifyUpload } = await import("@tuesday/core");
  return {
    getCaller: async () => state.caller,
    sessionUserId: async () => state.userId,
    loadPublicForm: async () => state.form,
    admitPublicFormUpload: vi.fn(async () => "ok"),
    storage: new LocalDiskStorage(mkdtempSync(join(tmpdir(), "tuesday-uploads-"))),
    call: vi.fn(),
    planRefusalFor: vi.fn(async () => null),
    signUploadToken: (c: Parameters<typeof signUpload>[1]) => signUpload("test-secret", c),
    verifyUploadToken: (t: string) => verifyUpload("test-secret", t),
    verifyLocalUploadToken: (t: string) => verifyUpload("test-secret", t, Date.now(), ["file", "import", "form", "support"]),
  };
});

const member = { accountId: "acc-1", actor: { userId: "user-1", role: "member" as const, via: "ui" as const } };
const json = (url: string, body: unknown) => new NextRequest(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const startReq = (body: unknown) => json("http://localhost/api/uploads", body);
const read = async (res: Response) => (await res.json()) as { ok: boolean; code?: string; message?: string; data?: any };

async function started(body: Record<string, unknown>) {
  const res = await start(startReq(body));
  const out = await read(res);
  expect(out.ok).toBe(true);
  return out.data as { upload: string; url: string; headers: Record<string, string> };
}

async function sendLocal(url: string, content: string) {
  return putLocal(new NextRequest(`http://localhost${url}`, { method: "PUT", body: content, headers: { "content-length": String(Buffer.byteLength(content)) } }));
}

beforeEach(() => {
  state.caller = member;
  state.form = null;
  state.userId = "user-1";
  vi.stubEnv("TUESDAY_SUPPORT_FORM", "support-token");
  vi.mocked(call).mockReset();
  vi.mocked(admitPublicFormUpload).mockReset().mockResolvedValue("ok");
  vi.mocked(planRefusalFor).mockReset().mockResolvedValue(null);
});

const LOCKED = "This team's trial has ended. An admin can choose a plan at https://tuesday.test/plan.";

test("start and finish are refused with plan_required while the team isn't working, and the bytes go", async () => {
  const s = await started({ purpose: "file", name: "a.txt", mime: "", size: 2 });
  await sendLocal(s.url, "hi");
  vi.mocked(planRefusalFor).mockResolvedValue(LOCKED);
  expect(await read(await start(startReq({ purpose: "file", name: "b", mime: "", size: 1 })))).toMatchObject({ ok: false, code: "plan_required", message: LOCKED });
  expect((await start(startReq({ purpose: "import", name: "b.csv", mime: "", size: 1 }))).status).toBe(402);
  const out = await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })));
  expect(out).toMatchObject({ ok: false, code: "plan_required", message: LOCKED });
  expect(call).not.toHaveBeenCalled();
  const id = (JSON.parse(Buffer.from(s.upload.split(".")[0]!, "base64url").toString()) as { id: string }).id;
  expect(await storage.size(incomingKey(id))).toBeNull();
  expect(await storage.size(fileKey(id))).toBeNull();
});

test("a public form's upload doesn't ask the signed-in person's team", async () => {
  state.caller = member;
  state.form = { status: "ok", form: { questions: [{ columnId: "c-files", type: "files" }] } };
  vi.mocked(planRefusalFor).mockResolvedValue(LOCKED);
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-files" })))).ok).toBe(true);
  expect(planRefusalFor).not.toHaveBeenCalled();
});

test("start needs a session for files and an admin for imports", async () => {
  state.caller = null;
  expect((await read(await start(startReq({ purpose: "file", name: "a", mime: "", size: 1 })))).code).toBe("unauthorized");
  state.caller = member;
  expect((await read(await start(startReq({ purpose: "import", name: "a.csv", mime: "", size: 1 })))).code).toBe("forbidden");
});

test("start refuses files over 25 MB", async () => {
  const out = await read(await start(startReq({ purpose: "file", name: "a", mime: "", size: 25 * 1024 * 1024 + 1 })));
  expect(out).toMatchObject({ ok: false, code: "invalid" });
});

test("start for a form checks the form has that Files question", async () => {
  state.caller = null;
  state.form = { status: "ok", form: { questions: [{ columnId: "c-files", type: "files" }, { columnId: "c-text", type: "text" }] } };
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-text" })))).code).toBe("invalid");
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 11 * 1024 * 1024, formToken: "t", columnId: "c-files" })))).code).toBe("invalid");
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-files" })))).ok).toBe(true);
  state.form = { status: "unavailable" };
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-files" })))).code).toBe("not_found");
});

test("start for a form is refused past the upload limit, counted for the caller's IP", async () => {
  state.caller = null;
  state.form = { status: "ok", form: { questions: [{ columnId: "c-files", type: "files" }] } };
  vi.mocked(admitPublicFormUpload).mockResolvedValue("limited");
  const req = new NextRequest("http://localhost/api/uploads", {
    method: "POST", body: JSON.stringify({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-files" }),
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
  });
  expect(await read(await start(req))).toMatchObject({ ok: false, code: "invalid", message: "Too many uploads from here. Wait a few minutes and try again." });
  expect(admitPublicFormUpload).toHaveBeenCalledWith("t", "203.0.113.7");
  vi.mocked(admitPublicFormUpload).mockResolvedValue("unavailable");
  expect((await read(await start(startReq({ purpose: "form", name: "a", mime: "", size: 1, formToken: "t", columnId: "c-files" })))).code).toBe("not_found");
});

test("a file goes start → local PUT → finish and is recorded with files.create", async () => {
  const s = await started({ purpose: "file", name: "a.txt", mime: "text/plain", size: 5, target: { workspaceId: "ws-1" } });
  expect(s.url.startsWith("/api/uploads/local?upload=")).toBe(true);
  expect(s.headers["content-type"]).toBe("text/plain");
  expect((await sendLocal(s.url, "hello")).status).toBe(200);
  vi.mocked(call).mockResolvedValue({ file: { id: "f" }, item: null } as never);
  const out = await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })));
  expect(out.ok).toBe(true);
  const [, name, input] = vi.mocked(call).mock.calls[0] as unknown as [unknown, string, { fileId: string; size: number; workspaceId: string }];
  expect(name).toBe("files.create");
  expect(input).toMatchObject({ name: "a.txt", mime: "text/plain", size: 5, workspaceId: "ws-1" });
  expect(await storage.size(fileKey(input.fileId))).toBe(5);
  expect(await storage.size(incomingKey(input.fileId))).toBeNull();
});

test("a file for an update passes itemId and forUpdate to files.create", async () => {
  const s = await started({ purpose: "file", name: "shot.png", mime: "image/png", size: 2, target: { itemId: "i1", forUpdate: true } });
  await sendLocal(s.url, "hi");
  vi.mocked(call).mockResolvedValue({ file: { id: "f" }, item: null } as never);
  expect((await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).ok).toBe(true);
  const [, name, input] = vi.mocked(call).mock.calls[0] as unknown as [unknown, string, Record<string, unknown>];
  expect(name).toBe("files.create");
  expect(input).toMatchObject({ name: "shot.png", itemId: "i1", forUpdate: true });
  expect(input).not.toHaveProperty("columnId");
});

test("finish deletes the bytes when files.create refuses", async () => {
  const s = await started({ purpose: "file", name: "a.txt", mime: "", size: 2, target: { itemId: "i", columnId: "c" } });
  await sendLocal(s.url, "hi");
  vi.mocked(call).mockRejectedValue(Object.assign(new Error("Column not found"), { code: "not_found" }));
  const out = await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })));
  expect(out.ok).toBe(false);
  const fileId = (vi.mocked(call).mock.calls[0][2] as unknown as { fileId: string }).fileId;
  expect(await storage.size(fileKey(fileId))).toBeNull();
});

test("a second finish of the same token is refused and the recorded file is kept", async () => {
  const s = await started({ purpose: "file", name: "a.txt", mime: "text/plain", size: 5 });
  await sendLocal(s.url, "hello");
  vi.mocked(call).mockResolvedValue({ file: { id: "f" }, item: null } as never);
  expect((await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).ok).toBe(true);
  const fileId = (vi.mocked(call).mock.calls[0][2] as unknown as { fileId: string }).fileId;
  expect((await sendLocal(s.url, "HELLO")).status).toBe(200);
  const again = await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })));
  expect(again).toMatchObject({ ok: false, code: "invalid", message: "This upload was already finished." });
  expect(await new Response(await storage.get(fileKey(fileId))).text()).toBe("hello");
  expect(await storage.size(incomingKey(fileId))).toBeNull();
  expect(call).toHaveBeenCalledTimes(1);
});

test("an import goes to imports/ and import.upload", async () => {
  state.caller = { ...member, actor: { ...member.actor, role: "admin" } };
  const s = await started({ purpose: "import", name: "b.csv", mime: "text/csv", size: 3 });
  await sendLocal(s.url, "a,b");
  vi.mocked(call).mockResolvedValue({ uploadId: "x" } as never);
  await finish(json("http://localhost/api/uploads/finish", { upload: s.upload }));
  const [, name, input] = vi.mocked(call).mock.calls[0] as unknown as [unknown, string, { uploadId: string }];
  expect(name).toBe("import.upload");
  expect(await storage.size(importKey(input.uploadId))).toBe(3);
});

test("finish refuses another account's or user's token, a missing upload and a form token", async () => {
  const s = await started({ purpose: "file", name: "a", mime: "", size: 2 });
  const expired = { ok: false, code: "invalid", message: "The upload link expired. Try again." };
  state.caller = { ...member, accountId: "acc-2" };
  expect(await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).toMatchObject(expired);
  state.caller = { ...member, actor: { ...member.actor, userId: "user-2" } };
  expect(await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).toMatchObject(expired);
  state.caller = member;
  expect((await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).message).toBe("The upload didn't arrive. Try again.");
  expect(call).not.toHaveBeenCalled();
});

test("the local PUT refuses a size that doesn't match and an expired or forged token", async () => {
  const s = await started({ purpose: "file", name: "a", mime: "", size: 5 });
  const tooLong = await sendLocal(s.url, "toolong!");
  expect(tooLong.status).toBe(400);
  expect(await read(tooLong)).toMatchObject({ ok: false, code: "invalid", message: "The file's size doesn't match. Try again." });
  const forged = await sendLocal(`/api/uploads/local?upload=${randomUUID()}`, "hello");
  expect(forged.status).toBe(400);
  expect(await read(forged)).toMatchObject({ ok: false, code: "invalid", message: "The upload link expired. Try again." });
});

const supportForm = { status: "ok", form: { token: "support-token", questions: [{ columnId: "c-msg", type: "long_text", options: [] }, { columnId: "c-shots", type: "files", options: [] }], hidden: [] } };
const claimsOf = (upload: string) => JSON.parse(Buffer.from(upload.split(".")[0]!, "base64url").toString()) as Record<string, unknown>;

test("a support screenshot: any signed-in person, locked team or no team, signed for them; PUT locally, never finished here", async () => {
  state.form = supportForm;
  vi.mocked(planRefusalFor).mockResolvedValue(LOCKED);
  const s = await started({ purpose: "support", name: "shot.png", mime: "image/png", size: 5 });
  expect(claimsOf(s.upload)).toMatchObject({ purpose: "support", accountId: "acc-1", userId: "user-1", mime: "image/png", size: 5 });
  expect(planRefusalFor).not.toHaveBeenCalled();
  expect(admitPublicFormUpload).toHaveBeenCalledWith("support-token", null);
  expect((await sendLocal(s.url, "hello")).status).toBe(200);
  // Finish (files and imports) refuses it: it becomes an item's file only through the support request.
  expect(await read(await finish(json("http://localhost/api/uploads/finish", { upload: s.upload })))).toMatchObject({ ok: false, code: "invalid" });
  expect(call).not.toHaveBeenCalled();

  state.caller = null;
  const noTeam = await started({ purpose: "support", name: "shot.png", mime: "image/png", size: 5 });
  expect(claimsOf(noTeam.upload)).toMatchObject({ purpose: "support", accountId: null, userId: "user-1" });
});

test("a support screenshot needs a session, an image of at most 10 MB, and a support form that takes screenshots", async () => {
  state.form = supportForm;
  state.caller = null;
  state.userId = null;
  expect((await read(await start(startReq({ purpose: "support", name: "a.png", mime: "image/png", size: 1 })))).code).toBe("unauthorized");
  state.userId = "user-1";
  expect(await read(await start(startReq({ purpose: "support", name: "a.pdf", mime: "application/pdf", size: 1 })))).toMatchObject({ ok: false, code: "invalid" });
  expect(await read(await start(startReq({ purpose: "support", name: "a.svg", mime: "image/svg+xml", size: 1 })))).toMatchObject({ ok: false, code: "invalid" });
  expect(await read(await start(startReq({ purpose: "support", name: "a.png", mime: "image/png", size: 10 * 1024 * 1024 + 1 }))))
    .toMatchObject({ ok: false, code: "invalid", message: "Each screenshot can be at most 10 MB." });
  vi.mocked(admitPublicFormUpload).mockResolvedValue("limited");
  expect((await read(await start(startReq({ purpose: "support", name: "a.png", mime: "image/png", size: 1 })))).code).toBe("invalid");
  vi.mocked(admitPublicFormUpload).mockResolvedValue("ok");
  state.form = { status: "ok", form: { token: "support-token", questions: [{ columnId: "c-msg", type: "long_text", options: [] }], hidden: [] } };
  expect((await read(await start(startReq({ purpose: "support", name: "a.png", mime: "image/png", size: 1 })))).code).toBe("not_found");
  vi.stubEnv("TUESDAY_SUPPORT_FORM", "");
  expect((await read(await start(startReq({ purpose: "support", name: "a.png", mime: "image/png", size: 1 })))).code).toBe("not_found");
});

test("a public form's submission refuses a support token in place of a form upload", async () => {
  state.form = supportForm;
  const s = await started({ purpose: "support", name: "shot.png", mime: "image/png", size: 5 });
  const { verifyUploadToken } = await import("@/lib/core");
  expect(verifyUploadToken(s.upload)).toBeNull();
});
