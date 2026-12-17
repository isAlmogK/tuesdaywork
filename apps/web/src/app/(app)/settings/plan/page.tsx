import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceForm } from "@/app/plan/invoice-form";
import { PRICING } from "@/components/site/content";
import { call, plans } from "@/lib/core";
import { mailboxesUsed, membersUsed, planLines, planName } from "@/lib/plan-text";
import { requireCaller } from "@/lib/session";

const PLANS = (["team", "growth", "business"] as const).map((id) => ({ id, name: PRICING[id].name }));

/** Settings → Plan (Tuesday Cloud, admins): the team's plan, members and mailboxes used, its dates and the invoice form. */
export default async function PlanSettingsPage() {
  const caller = await requireCaller();
  if (plans !== "cloud" || caller.actor.role !== "admin") notFound();
  const plan = await call(caller, "plan.get", {});
  return (
    <section className="space-y-8">
      <div className="space-y-1 text-sm">
        <h2 className="text-lg font-semibold">Plan</h2>
        <p className="font-medium">{planName(plan)}</p>
        {planLines(plan).map((line) => <p key={line} className="text-muted-foreground">{line}</p>)}
        <p className="text-muted-foreground tabular-nums">{membersUsed(plan)} · {mailboxesUsed(plan)}</p>
        <p><Link href="/plan" className="font-medium text-primary underline-offset-4 hover:underline">See plans and prices</Link></p>
      </div>
      <div className="space-y-4 border-t pt-6">
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Request an invoice</h3>
          <p className="text-sm text-muted-foreground">We email you an invoice. The plan starts as soon as it&apos;s paid.</p>
        </div>
        <InvoiceForm teamId={caller.accountId} plans={PLANS} initialPlan={plan.plan} initialBilling={plan.billing} lastRequestedAt={plan.invoiceRequestedAt} />
      </div>
    </section>
  );
}
