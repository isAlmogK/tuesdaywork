import { limitMessage } from "@tuesday/core";
import { notFound } from "next/navigation";
import { call, plans } from "@/lib/core";
import { mailboxRoom } from "@/lib/plan-text";
import { requireCaller } from "@/lib/session";
import type { BoardOption } from "./mailbox-format";
import { LookupSettings } from "./lookup-settings";
import { MailboxSettings } from "./mailbox-settings";

export default async function EmailSettingsPage() {
  const caller = await requireCaller();
  if (caller.actor.role !== "admin") notFound();
  const [state, lookups, { workspaces }, ai, plan] = await Promise.all([
    call(caller, "mailboxes.list", {}), call(caller, "lookupSources.list", {}), call(caller, "workspaces.list", {}), call(caller, "settings.getAi", {}),
    plans === "cloud" ? call(caller, "plan.get", {}) : null,
  ]);
  // Tuesday Cloud: the plan's mailbox limit, and its sentence for when Connect mailbox gives way to it.
  const room = plan && plan.mailboxLimit !== null
    ? { ...mailboxRoom(plan), message: limitMessage("mailboxes", { plan: plan.plan, limit: plan.mailboxLimit }) }
    : null;
  const boards: BoardOption[] = (await Promise.all(workspaces.map(async (w) =>
    (await call(caller, "boards.list", { workspaceId: w.id })).boards.map((b) => ({ id: b.id, name: b.name, workspace: w.name }))))).flat();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Email</h2>
      <p className="text-sm text-muted-foreground">
        Connect a Google mailbox to one or more boards. Mail to and from the boards' Email addresses shows on the item, and your team replies from there.
      </p>
      {state.available ? (
        <>
          <MailboxSettings mailboxes={state.mailboxes} boards={boards} instantly={lookups.sources.some((s) => s.kind === "instantly")}
            aiKey={ai.aiAvailable && ai.aiKeySet} room={room} />
          <LookupSettings sources={lookups.sources} />
        </>
      ) : (
        <p className="rounded-md border p-3 text-sm">
          Email needs <code>TUESDAY_SECRET_KEY</code> on the server. Run <code>openssl rand -base64 32</code>, set it and restart.
        </p>
      )}
    </section>
  );
}
