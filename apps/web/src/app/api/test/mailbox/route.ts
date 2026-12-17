import { NextResponse, type NextRequest } from "next/server";
import { call, getCaller, runAllJobs } from "@/lib/core";
import { deliverTestMail, sentTestMail } from "@/lib/test-gmail";
import { seedTestLead } from "@/lib/test-lookup";
import { e2eEnabled } from "@/lib/test-mailbox";

export const dynamic = "force-dynamic";

type Address = { address: string; name: string };
/**
 * One message in the fake mailbox `address`. from may be the mailbox itself (mail it sent, `to` someone). threadId puts
 * it in a thread: give the same one to the mailbox's message and the reply, so the mailbox check sees a reply to its
 * own mail. Without one, each message starts its own thread. autoReply marks it as an automatic answer, as the
 * Auto-Submitted header does in real mail.
 */
type Deliver = { address: string; from: Address; subject: string; text: string; to?: Address[]; threadId?: string; autoReply?: boolean };
interface Body {
  seed?: { boardId: string; item: string; address: string };
  deliver?: Deliver;
  /** Several messages, then one job pass (a mailbox is checked at most once every 60 seconds). */
  deliverAll?: Deliver[];
  /** Leads the test Instantly knows (lib/test-lookup.ts), in Instantly's own field names. */
  leads?: (Record<string, unknown> & { email: string })[];
}

// Test-only, for e2e/emails.spec.ts and e2e/leads.spec.ts. 404 unless TUESDAY_E2E=1.
// seed: an Email column and an item with that address. leads: what the test Instantly answers.
// deliver / deliverAll: messages in the fake mailbox, then the jobs run. deliverAll delivers in order, so a thread's
// messages go in one request, oldest first (e2e/replies: the mailbox's cold email, then the lead's reply).
export async function POST(request: NextRequest) {
  if (!e2eEnabled()) return new NextResponse(null, { status: 404 });
  const caller = await getCaller(request.headers);
  if (!caller) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json()) as Body;
  if (body.seed) {
    const column = await call(caller, "columns.create", { boardId: body.seed.boardId, type: "email", title: "Email" });
    const item = await call(caller, "items.create", { boardId: body.seed.boardId, name: body.seed.item, values: { [column.id]: body.seed.address } });
    return NextResponse.json({ itemId: item.id });
  }
  if (body.leads) {
    body.leads.forEach(seedTestLead);
    return NextResponse.json({ leads: body.leads.length });
  }
  const messages = body.deliverAll ?? (body.deliver ? [body.deliver] : []);
  if (messages.length > 0) {
    const mails = messages.map((m) => deliverTestMail(m.address, m));
    await runAllJobs({ limit: 50, deadlineMs: 20_000 });
    return NextResponse.json({ messageId: mails[0]!.messageId, messageIds: mails.map((m) => m.messageId), threadIds: mails.map((m) => m.threadId) });
  }
  return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
}

/** What left through the fake mailbox. */
export async function GET() {
  if (!e2eEnabled()) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ sent: sentTestMail() });
}
