"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LOGO_NOTE, longDate, type PlanInfo } from "@/lib/plan-text";
import { requestInvoice } from "@/server/plan";

type PlanId = NonNullable<PlanInfo["plan"]>;
type Billing = NonNullable<PlanInfo["billing"]>;

/**
 * Request an invoice (admins; the plan screen and Settings → Plan). It emails Tuesday's owner, who sends the invoice and
 * turns the plan on when it's paid; nothing changes here until then. The limits match core's (plans/invoice.ts).
 */
export function InvoiceForm({ teamId, plans, initialPlan, initialBilling, lastRequestedAt }: {
  teamId: string; plans: { id: PlanId; name: string }[]; initialPlan: PlanId | null; initialBilling: Billing | null; lastRequestedAt: string | null;
}) {
  const id = useId();
  const [plan, setPlan] = useState<PlanId>(initialPlan ?? "team");
  const [billing, setBilling] = useState<Billing>(initialBilling ?? "yearly");
  const [company, setCompany] = useState("");
  const [address, setAddress] = useState("");
  const [country, setCountry] = useState("");
  const [vat, setVat] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestedAt, setRequestedAt] = useState(lastRequestedAt);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const res = await requestInvoice(teamId, { plan, billing, company, address, country, vat, note })
      .catch(() => ({ ok: false as const, message: "We couldn't send that. Check your connection and try again." }));
    setBusy(false);
    // Beside the button, not a toast: someone asking to pay must not miss it.
    if (!res.ok) return setError(res.message);
    setRequestedAt(res.data.requestedAt);
    setSent(true);
  }

  const field = (name: string) => `${id}-${name}`;
  return (
    <form onSubmit={submit} className="max-w-xl space-y-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={field("plan")}>Plan</Label>
          <Select value={plan} onValueChange={(v) => setPlan(v as PlanId)}>
            <SelectTrigger id={field("plan")} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {plans.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field("billing")}>Billing</Label>
          <Select value={billing} onValueChange={(v) => setBilling(v as Billing)}>
            <SelectTrigger id={field("billing")} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="yearly">Yearly</SelectItem>
              <SelectItem value="monthly">Monthly</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={field("company")}>Company name</Label>
        <Input id={field("company")} required maxLength={200} autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={field("address")}>Billing address</Label>
        <Textarea id={field("address")} required maxLength={500} rows={3} autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={field("country")}>Country</Label>
          <Input id={field("country")} required maxLength={100} autoComplete="country-name" value={country} onChange={(e) => setCountry(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field("vat")}>VAT number <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id={field("vat")} maxLength={50} autoComplete="off" value={vat} onChange={(e) => setVat(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={field("note")}>Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Textarea id={field("note")} maxLength={2000} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" size="lg" disabled={busy}>{busy ? "Sending…" : "Request an invoice"}</Button>
        {requestedAt ? (
          <div role="status" className="space-y-0.5">
            {sent ? <p>We&apos;ll email your invoice within one working day.</p> : null}
            <p className="text-muted-foreground">Last asked for on {longDate(requestedAt)}.</p>
          </div>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {LOGO_NOTE.before}
        <Link href={LOGO_NOTE.href} className="underline underline-offset-4 hover:text-foreground">{LOGO_NOTE.link}</Link>
        {LOGO_NOTE.after}
      </p>
    </form>
  );
}
