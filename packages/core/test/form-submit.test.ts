import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { formSubmissions, forms } from "../src/db/schema/forms.ts";
import { HIDDEN_CHOICE, MAX_FORM_FILE_BYTES, REQUIRED_ANSWER } from "../src/form-text.ts";
import { publicForm } from "../src/forms/public.ts";
import { signFormStart } from "../src/forms/spam.ts";
import { type FormUpload, type SubmitDeps, type SubmitMeta, submitForm } from "../src/forms/submit.ts";
import { type FileStorage, incomingKey } from "../src/storage/storage.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const SECRET = "form-test-secret";
const THANKS = { text: "Thanks! Your answers were sent." };

async function setup(over: Record<string, unknown> = {}) {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
  const seats = await a.call("columns.create", { boardId: board.id, type: "numbers", title: "Seats" });
  const docs = await a.call("columns.create", { boardId: board.id, type: "files", title: "Documents" });
  const status = board.columns.find((c) => c.title === "Status" && c.scope === "item")!;
  const done = (status.settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === "Done")!.id;
  const inbound = await a.call("groups.create", { boardId: board.id, name: "Inbound" });
  const form = await a.call("forms.create", {
    boardId: board.id, title: "Demo Request", groupId: inbound.id,
    questions: [
      { columnId: "name", label: "Company", required: true },
      { columnId: email.id, label: "Work email", required: true },
      { columnId: seats.id, label: "Seats", required: false },
      { columnId: status.id, label: "Stage", required: false },
      { columnId: docs.id, label: "Documents", required: false },
    ],
    ...over,
  });
  await a.call("forms.publish", { formId: form.id });
  let clock = Date.now();
  const deps: SubmitDeps = { db, bus, storage: testStorage, formSecret: SECRET, now: () => new Date(clock) };
  const meta = (o: Partial<SubmitMeta> = {}): SubmitMeta => ({
    ip: "203.0.113.7", honeypot: "", started: signFormStart(SECRET, form.token, new Date(clock - 5000)), turnstileToken: null, session: null, ...o,
  });
  const valid = (name = "Acme Corp") => ({ name, [email.id]: "ana@acme.test" });
  const submit = (answers: Record<string, unknown>, uploads: FormUpload[] = [], m: SubmitMeta = meta(), d: SubmitDeps = deps) =>
    submitForm(d, form.token, answers, uploads, m);
  const itemsOf = async () => (await a.call("items.list", { boardId: board.id })).items;
  const tick = (ms: number) => { clock += ms; };
  return { a, board, form, email, seats, docs, status, done, inbound, deps, meta, valid, submit, itemsOf, tick };
}
/** A form file the browser already sent: its bytes sit under an incoming key. */
const file = async (columnId: string, name: string, size = 3): Promise<FormUpload> => {
  const key = incomingKey(randomUUID());
  await testStorage.put(key, new Uint8Array(size).fill(97), size);
  return { columnId, name, mime: "text/plain", size, key };
};
/** A form file whose bytes never arrived. */
const unsent = (columnId: string, name: string, size: number): FormUpload => ({ columnId, name, mime: "text/plain", size, key: incomingKey(randomUUID()) });

test("the public page gets the questions with their choices, and nothing for unknown, closed or team-only links", async () => {
  const { a, form, status, seats } = await setup();
  const shown = await publicForm(db, form.token, null);
  expect(shown).toMatchObject({ status: "ok", form: { token: form.token, title: "Demo Request", intro: "", access: "public" } });
  if (shown.status !== "ok") throw new Error("expected the form");
  expect(shown.form.questions.map((q) => [q.columnId, q.type])).toEqual([["name", "name"], [expect.any(String), "email"], [seats.id, "numbers"], [status.id, "status"], [expect.any(String), "files"]]);
  expect(shown.form.questions[3]!.options.map((o) => o.name)).toEqual(["To Do", "In Progress", "Stuck", "Backlog", "Done"]);
  // A deleted column drops out of the form.
  await a.call("columns.delete", { columnId: seats.id });
  const after = await publicForm(db, form.token, null);
  expect(after.status).toBe("ok");
  expect(after.status === "ok" ? after.form.questions.map((q) => q.columnId) : []).not.toContain(seats.id);
  expect(await publicForm(db, "x".repeat(32), null)).toEqual({ status: "unavailable" });
  expect(await publicForm(db, "../../etc/passwd", null)).toEqual({ status: "unavailable" });
  await a.call("forms.update", { formId: form.id, access: "team" });
  await a.call("forms.publish", { formId: form.id });
  expect(await publicForm(db, form.token, null)).toEqual({ status: "sign_in" });
  expect(await publicForm(db, form.token, { accountId: (await createTestAccount()).accountId })).toEqual({ status: "sign_in" });
  expect((await publicForm(db, form.token, { accountId: a.accountId })).status).toBe("ok");
  await a.call("forms.update", { formId: form.id, enabled: false });
  expect(await publicForm(db, form.token, { accountId: a.accountId })).toEqual({ status: "unavailable" });
});

test("a submission creates the item as the form's creator, via form, in the form's group", async () => {
  const { a, form, email, seats, status, done, inbound, submit, itemsOf } = await setup();
  const created: Record<string, unknown>[] = [];
  const off = bus.on((e) => {
    if (e.type === "item.created") created.push(e.payload);
  });
  const result = await submit({ name: "  Acme Corp ", [email.id]: "ana@acme.test", [seats.id]: 12, [status.id]: done, unknownColumn: "ignored" });
  off();
  expect(result).toEqual({ ok: true, afterSubmit: THANKS });
  const [item] = await itemsOf();
  expect(item).toMatchObject({ name: "Acme Corp", groupId: inbound.id, values: { [email.id]: "ana@acme.test", [seats.id]: 12, [status.id]: done } });
  expect(Object.keys(item!.values).sort()).toEqual([email.id, seats.id, status.id].sort());
  expect(created).toContainEqual(expect.objectContaining({ itemId: item!.id, formId: form.id }));
  const { entries } = await a.call("activity.list", { targetId: item!.id });
  expect(entries.find((e) => e.action === "items.create")).toMatchObject({ via: "form", actorId: a.userId });
  expect((await a.call("forms.get", { formId: form.id })).submissions).toBe(1);
});

test("missing and bad answers come back per question, and nothing is saved", async () => {
  const { email, seats, submit, itemsOf } = await setup();
  expect(await submit({ [email.id]: "not-an-email", [seats.id]: "lots" })).toEqual({
    ok: false, reason: "invalid", fields: { name: REQUIRED_ANSWER, [email.id]: "Enter a valid email address.", [seats.id]: "Enter a number." },
  });
  expect(await submit({ name: "Acme" })).toEqual({ ok: false, reason: "invalid", fields: { [email.id]: REQUIRED_ANSWER } });
  expect(await itemsOf()).toEqual([]);
});

test("files go to the item's Files column; more than 5 or over 10 MB come back as errors", async () => {
  const { a, docs, valid, submit, itemsOf } = await setup();
  expect(await submit(valid(), [await file(docs.id, "a.txt"), await file(docs.id, "b.txt"), await file("other-column", "c.txt")])).toEqual({ ok: true, afterSubmit: THANKS });
  const [item] = await itemsOf();
  expect(item!.values[docs.id]).toHaveLength(2);
  expect((await a.call("files.list", { itemId: item!.id })).files.map((f) => [f.name, f.size, f.columnId]).sort()).toEqual([["a.txt", 3, docs.id], ["b.txt", 3, docs.id]]);
  expect(await submit(valid("Six"), await Promise.all(Array.from({ length: 6 }, (_, i) => file(docs.id, `${i}.txt`)))))
    .toEqual({ ok: false, reason: "invalid", fields: { [docs.id]: "Attach at most 5 files." } });
  expect(await submit(valid("Big"), [unsent(docs.id, "big.bin", MAX_FORM_FILE_BYTES + 1)]))
    .toEqual({ ok: false, reason: "invalid", fields: { [docs.id]: "Each file can be at most 10 MB." } });
  expect(await itemsOf()).toHaveLength(1);
});

test("the honeypot, a fill under 3 seconds and a tampered load time look sent but save nothing", async () => {
  const { form, valid, meta, submit, itemsOf } = await setup();
  const looksSent = { ok: true, afterSubmit: THANKS };
  expect(await submit(valid(), [], meta({ honeypot: "https://spam.example" }))).toEqual(looksSent);
  expect(await submit(valid(), [], meta({ started: signFormStart(SECRET, form.token, new Date(Date.now() - 1000)) }))).toEqual(looksSent);
  expect(await submit(valid(), [], meta({ started: "123.abc" }))).toEqual(looksSent);
  expect(await submit(valid(), [], meta({ started: signFormStart("someone-else", form.token, new Date(Date.now() - 10_000)) }))).toEqual(looksSent);
  expect(await itemsOf()).toEqual([]);
});

test("a dropped submission is logged as a warning with the form and the reason, never the answers", async () => {
  const { form, valid, meta, submit } = await setup();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    await submit(valid("Secret Lead"), [], meta({ honeypot: "https://spam.example" }));
    expect(warn).toHaveBeenCalledWith(`[tuesday] form ${form.id}: submission dropped (honeypot)`);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Secret Lead");
  } finally {
    warn.mockRestore();
  }
});

test("at most 5 a minute per IP and 100 an hour per form, counted in Postgres; one over a limit is told, not thanked", async () => {
  const { a, form, valid, meta, submit, itemsOf, tick } = await setup();
  const limited = { ok: false, reason: "limited" };
  for (let i = 0; i < 5; i++) expect(await submit(valid(`Lead ${i}`))).toMatchObject({ ok: true });
  expect(await submit(valid("Lead 5"))).toEqual(limited);
  expect(await itemsOf()).toHaveLength(5);
  expect(await submit(valid("Other IP"), [], meta({ ip: "198.51.100.1" }))).toMatchObject({ ok: true });
  expect(await itemsOf()).toHaveLength(6);
  tick(61_000);
  expect(await submit(valid("A minute later"))).toMatchObject({ ok: true });
  expect(await itemsOf()).toHaveLength(7);
  await db.insert(formSubmissions).values(Array.from({ length: 100 }, () => ({ accountId: a.accountId, formId: form.id, ipHash: "x", createdAt: new Date() })));
  expect(await submit(valid("Over the hour"), [], meta({ ip: "198.51.100.2" }))).toEqual(limited);
  expect(await itemsOf()).toHaveLength(7);
});

test("Turnstile, when set up, must pass; when Cloudflare can't be asked the person is told to try again", async () => {
  const { deps, valid, meta, submit, itemsOf } = await setup();
  const seen: [string, string | null][] = [];
  const verifier = (answer: boolean | Error) => ({ ...deps, turnstile: { verify: async (token: string, ip: string | null) => {
    seen.push([token, ip]);
    if (answer instanceof Error) throw answer;
    return answer;
  } } });
  expect(await submit(valid("Refused"), [], meta({ turnstileToken: "bad" }), verifier(false))).toEqual({ ok: false, reason: "check" });
  expect(await itemsOf()).toEqual([]);
  expect(await submit(valid("Down"), [], meta({ turnstileToken: "tok" }), verifier(new Error("ECONNRESET")))).toEqual({ ok: false, reason: "error" });
  expect(await submit(valid("Human"), [], meta({ turnstileToken: "good" }), verifier(true))).toMatchObject({ ok: true });
  expect((await itemsOf()).map((i) => i.name)).toEqual(["Human"]);
  expect(seen).toEqual([["bad", "203.0.113.7"], ["tok", "203.0.113.7"], ["good", "203.0.113.7"]]);
});

test("a failed Turnstile check is logged with whether the page sent a token, never the answers", async () => {
  const { form, deps, valid, meta, submit } = await setup();
  const refuse: SubmitDeps = { ...deps, turnstile: { verify: async () => false } };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    expect(await submit(valid("Secret Lead"), [], meta({ turnstileToken: null }), refuse)).toEqual({ ok: false, reason: "check" });
    expect(await submit(valid("Secret Lead"), [], meta({ turnstileToken: "bad" }), refuse)).toEqual({ ok: false, reason: "check" });
    expect(warn.mock.calls).toEqual([
      [`[tuesday] form ${form.id}: submission dropped (turnstile, no token)`],
      [`[tuesday] form ${form.id}: submission dropped (turnstile, token refused)`],
    ]);
  } finally {
    warn.mockRestore();
  }
});

test("team forms need a session in the form's team; closed forms and departed creators are unavailable", async () => {
  const { a, board, form, valid, meta, submit, itemsOf } = await setup({ access: "team" });
  expect(await submit(valid())).toEqual({ ok: false, reason: "sign_in" });
  expect(await submit(valid(), [], meta({ session: { accountId: (await createTestAccount()).accountId } }))).toEqual({ ok: false, reason: "sign_in" });
  expect(await submit(valid(), [], meta({ session: { accountId: a.accountId } }))).toMatchObject({ ok: true });
  await a.call("forms.update", { formId: form.id, enabled: false });
  expect(await submit(valid(), [], meta({ session: { accountId: a.accountId } }))).toEqual({ ok: false, reason: "unavailable" });
  const mate = await addMember(a.accountId, "member");
  const theirs = await mate.call("forms.create", { boardId: board.id, title: "Mate's", questions: [{ columnId: "name", label: "Name", required: true }] });
  await mate.call("forms.publish", { formId: theirs.id });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  expect(await submitForm({ db, bus, formSecret: SECRET }, theirs.token, { name: "x" }, [], meta())).toEqual({ ok: false, reason: "unavailable" });
  expect(await itemsOf()).toHaveLength(1);
});

test("a save that fails answers error and leaves no item and no stored bytes", async () => {
  const { deps, docs, valid, submit, itemsOf } = await setup();
  const deleted: string[] = [];
  const broken: FileStorage = {
    put: async () => { throw new Error("disk full"); },
    get: async () => null,
    exists: async () => false,
    size: async () => 3,
    move: async () => { throw new Error("disk full"); },
    delete: async (key) => { deleted.push(key); },
  };
  expect(await submit(valid(), [unsent(docs.id, "a.txt", 3)], undefined, { ...deps, storage: broken })).toEqual({ ok: false, reason: "error" });
  expect(await itemsOf()).toEqual([]);
  expect(deleted).toEqual([]);
});

test("a form upload that never arrived, or arrived at another size, saves nothing", async () => {
  const { docs, valid, submit, itemsOf } = await setup();
  expect(await submit(valid(), [unsent(docs.id, "a.txt", 3)])).toEqual({ ok: false, reason: "error" });
  expect(await submit(valid("B"), [{ ...(await file(docs.id, "b.txt", 3)), size: 4 }])).toEqual({ ok: false, reason: "error" });
  expect(await itemsOf()).toEqual([]);
});

test("the public page shows the live design, buttons and only the visible choices; the draft doesn't reach it", async () => {
  const { a, form, status, done } = await setup();
  const { draft } = await a.call("forms.get", { formId: form.id });
  await a.call("forms.update", {
    formId: form.id, title: "Book a demo", design: { accent: "green", band: false },
    questions: draft.questions.map((q) => (q.columnId === status.id ? { ...q, display: "buttons" as const, hiddenChoices: [done] } : q)),
  });
  expect(await publicForm(db, form.token, null)).toMatchObject({ status: "ok", form: { title: "Demo Request", design: { accent: "blue", band: true } } });
  await a.call("forms.publish", { formId: form.id });
  const shown = await publicForm(db, form.token, null);
  if (shown.status !== "ok") throw new Error("expected the form");
  expect(shown.form).toMatchObject({ title: "Book a demo", design: { accent: "green", band: false } });
  const stage = shown.form.questions.find((q) => q.columnId === status.id)!;
  expect(stage.display).toBe("buttons");
  expect(stage.options.map((o) => o.name)).toEqual(["To Do", "In Progress", "Stuck", "Backlog"]);
});

test("a hidden choice is an invalid answer; a buttons multiple-choice question saves its picks", async () => {
  const { a, form, status, done, valid, submit, itemsOf } = await setup();
  const { column: plan } = await a.call("forms.addQuestion", { formId: form.id, type: "multiple_choice", label: "Plan" });
  const { draft } = await a.call("forms.get", { formId: form.id });
  await a.call("forms.update", {
    formId: form.id,
    questions: draft.questions.map((q) => (q.columnId === status.id ? { ...q, hiddenChoices: [done] } : q.columnId === plan.id ? { ...q, display: "buttons" as const } : q)),
  });
  await a.call("forms.publish", { formId: form.id });
  expect(await submit({ ...valid(), [status.id]: done })).toEqual({ ok: false, reason: "invalid", fields: { [status.id]: HIDDEN_CHOICE } });
  const picks = (plan.settings as { options: { id: string }[] }).options.map((o) => o.id);
  expect(await submit({ ...valid(), [plan.id]: picks })).toMatchObject({ ok: true });
  const [item] = await itemsOf();
  expect(item!.values[plan.id]).toEqual(picks);
});

test("an after-submit saved in the old shape comes back converted", async () => {
  const { form, valid, submit } = await setup();
  await db.update(forms).set({ afterSubmit: { type: "redirect", url: "https://example.com/book" } }).where(eq(forms.id, form.id));
  expect(await submit(valid())).toEqual({ ok: true, afterSubmit: { text: "Thanks! Your answers were sent.", redirectUrl: "https://example.com/book" } });
});
