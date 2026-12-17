import { expect, test } from "vitest";
import { ownTx } from "../src/automations/own.ts";
import { mailboxBoards, mailboxes } from "../src/db/schema/mail.ts";
import { loadAddressBook, mailboxBoardIds } from "../src/mailbox/match.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { createTestAccount, db } from "./helpers.ts";

/** Three boards with an Email column each (and a subitem Email column on the first); new people go to `leads`. */
async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const make = async (name: string) => {
    const board = await a.call("boards.create", { workspaceId: ws.id, name });
    const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
    return { board, email };
  };
  const partners = await make("Partners");
  const leads = await make("Leads");
  const vets = await make("Vets");
  const contactEmail = await a.call("columns.create", { boardId: partners.board.id, scope: "subitem", type: "email", title: "Contact Email" });
  const book = (boardIds: string[], first: string) => withAccount(db, a.accountId, (tx) => loadAddressBook(ownTx(tx, a.accountId), boardIds, first));
  return { a, partners, leads, vets, contactEmail, book };
}

test("an address on two boards resolves to the board for new people, even when the other board's item is older", async () => {
  const { a, partners, leads, book } = await setup();
  const older = await a.call("items.create", { boardId: partners.board.id, name: "Acme partner", values: { [partners.email.id]: "dana@acme.test" } });
  const lead = await a.call("items.create", { boardId: leads.board.id, name: "Acme lead", values: { [leads.email.id]: "Dana@Acme.test" } });
  expect(older.id).not.toBe(lead.id);
  expect((await book([partners.board.id, leads.board.id], leads.board.id)).get("dana@acme.test"))
    .toEqual({ itemId: lead.id, contactItemId: null, name: "Acme lead", boardId: leads.board.id });
});

test("when the board for new people does not have the address, the item created first keeps it", async () => {
  const { a, partners, leads, vets, book } = await setup();
  const first = await a.call("items.create", { boardId: vets.board.id, name: "Vet clinic", values: { [vets.email.id]: "kim@kennel.test" } });
  await a.call("items.create", { boardId: partners.board.id, name: "Kennel partner", values: { [partners.email.id]: "kim@kennel.test" } });
  const b = await book([partners.board.id, vets.board.id, leads.board.id], leads.board.id);
  expect(b.get("kim@kennel.test")).toEqual({ itemId: first.id, contactItemId: null, name: "Vet clinic", boardId: vets.board.id });
});

test("a subitem's address resolves to its parent item, with the subitem as the contact", async () => {
  const { a, partners, leads, contactEmail, book } = await setup();
  const acme = await a.call("items.create", { boardId: partners.board.id, name: "Acme" });
  const sam = await a.call("items.create", { boardId: partners.board.id, parentId: acme.id, name: "Sam", values: { [contactEmail.id]: "sam@acme.test" } });
  expect((await book([leads.board.id, partners.board.id], leads.board.id)).get("sam@acme.test"))
    .toEqual({ itemId: acme.id, contactItemId: sam.id, name: "Sam", boardId: partners.board.id });
});

test("mailboxBoardIds lists the mailbox's live boards and leaves out a deleted one", async () => {
  const { a, partners, leads, vets } = await setup();
  const box = await withAccount(db, a.accountId, async (tx) => {
    const [row] = await tx.insert(mailboxes).values({ accountId: a.accountId, boardId: leads.board.id, address: "sales@x.test", name: "Sales", secret: "x" }).returning();
    await tx.insert(mailboxBoards).values([leads, partners, vets].map(({ board }) => ({ accountId: a.accountId, mailboxId: row!.id, boardId: board.id })));
    return row!;
  });
  await a.call("boards.delete", { boardId: vets.board.id });
  const ids = await withAccount(db, a.accountId, (tx) => mailboxBoardIds(ownTx(tx, a.accountId), box.id));
  expect(ids.sort()).toEqual([leads.board.id, partners.board.id].sort());
});
