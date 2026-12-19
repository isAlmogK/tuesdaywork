import { randomUUID } from "node:crypto";
import { afterAll, expect, test, vi } from "vitest";
import { auth, call, getCaller } from "./core";
import { latestMagicLink } from "./test-mailbox";

// The whole way, on the test database (core's tests and core.test.ts bring it up to date): a person makes a team on
// Tuesday Cloud, and it lands on the owner's board.
const later = vi.hoisted(() => {
  process.env.TUESDAY_PLANS = "cloud";
  return { inRequest: false, callbacks: [] as (() => Promise<void>)[] };
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => {
    if (!later.inRequest) throw new Error("after() was called outside a request scope");
    later.callbacks.push(fn);
  },
}));
afterAll(() => { delete process.env.TUESDAY_PLANS; });

async function signIn(email: string): Promise<Headers> {
  await auth.api.signInMagicLink({ body: { email, name: "Ana Levi" }, headers: new Headers() });
  const token = new URL(latestMagicLink(email)!).searchParams.get("token") ?? "";
  const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
  return new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
}
const createTeam = (headers: Headers, name: string) => auth.api.createOrganization({ body: { name, slug: randomUUID() }, headers });

test("a new team lands on the owner's board after the response, with who made it", async () => {
  const ownerHeaders = await signIn(`${randomUUID()}@test.local`);
  await createTeam(ownerHeaders, "Owner Co");
  const owner = (await getCaller(ownerHeaders))!;
  const ws = await call(owner, "workspaces.create", { name: "Tuesday" });
  const board = await call(owner, "boards.create", { workspaceId: ws.id, name: "New sign-ups" });
  const column = (type: string, title: string) => call(owner, "columns.create", { boardId: board.id, type, title });
  const [email, person, team] = [await column("email", "Email"), await column("text", "Person"), await column("text", "Team ID")];
  const form = await call(owner, "forms.create", {
    boardId: board.id, title: "New sign-up", publish: true, afterSubmit: { text: "Thanks." },
    questions: [
      { columnId: "name", label: "Team", required: true },
      { columnId: email.id, label: "Email" },
      { columnId: person.id, label: "Person", hidden: true, hiddenValue: { fromParam: "person" } },
      { columnId: team.id, label: "Team ID", hidden: true, hiddenValue: { fromParam: "team" } },
    ],
  });
  vi.stubEnv("TUESDAY_SIGNUP_FORM", form.token);
  const items = async () => (await call(owner, "items.list", { boardId: board.id })).items;

  const address = `${randomUUID()}@acme.test`;
  const headers = await signIn(address);
  later.inRequest = true;
  try {
    const org = await createTeam(headers, "Acme");
    // Nothing is filed until the response is sent.
    expect(await items()).toEqual([]);
    expect(later.callbacks).toHaveLength(1);
    await later.callbacks[0]!();
    const [item, ...rest] = await items();
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ name: "Acme", values: { [email.id]: address, [person.id]: "Ana Levi", [team.id]: org!.id } });
  } finally {
    later.inRequest = false;
    vi.unstubAllEnvs();
  }
});
