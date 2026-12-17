"use client";

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { labelStyle } from "@/columns/shared/label-colors";
import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { COMPARISON, contactLink, PRICES_TAX_NOTE, PRICING, PRICING_TABLE, SECTIONS, usd, VS_LINKS } from "./content";
import { bodyClass, Container, h3Class, ledeClass } from "./section";
import { SectionHead } from "./section-head";
import { TrialLink } from "./trial-link";

const copy = SECTIONS.pricing;
type Billing = "yearly" | "monthly";
const priceClass = "text-[3rem] leading-none font-semibold tracking-[-0.03em] tabular-nums";

/** Yearly / Monthly: a two-option radio group drawn as the app's underlined tabs (DESIGN.md: Tabs). */
function BillingSwitch({ value, onChange }: { value: Billing; onChange(b: Billing): void }) {
  return (
    <fieldset className="flex gap-6 border-b">
      <legend className="sr-only">{copy.billing}</legend>
      {(["yearly", "monthly"] as const).map((b) => (
        <label key={b} className="relative -mb-px cursor-pointer">
          <input type="radio" name="billing" value={b} checked={value === b} onChange={() => onChange(b)} className="peer sr-only" />
          <span className="flex h-11 items-center border-b-2 border-transparent text-base text-muted-foreground transition-colors duration-150 peer-checked:border-primary peer-checked:font-medium peer-checked:text-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 hover:text-foreground">
            {b === "yearly" ? copy.yearly : copy.monthly}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** One line of an Included list, with its check: primary on Team, muted on the others. */
function Included({ highlight, children }: { highlight?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-base leading-[1.5]">
      <span aria-hidden className="flex h-[1lh] shrink-0 items-center">
        <CheckIcon className={cn("size-4", highlight ? "text-primary" : "text-muted-foreground")} strokeWidth={2.25} />
      </span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/**
 * One paid plan. The highlighted card (Team) has a 2px primary border; its padding is 1px less so its content lines up
 * with the other cards'. From lg each card is a six-row subgrid, so the prices, the Included lists and the buttons line
 * up across the three. From md to lg Team spans the row (its Included list in two columns, its button its own width) and
 * Growth and Business are subgrids side by side under it; below md they stack, Team first. Each Included item has a
 * check in the plan's accent: primary on Team, muted on the others.
 */
function PlanCard({ name, badge, highlight, price, lines, included, cta }: {
  name: string; badge?: string; highlight?: boolean; price: ReactNode; lines: ReactNode; included: readonly string[]; cta: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-lg lg:row-span-6 lg:grid lg:grid-rows-subgrid",
        highlight
          ? "border-2 border-primary p-[calc(1.5rem-1px)] md:p-[calc(2rem-1px)] md:max-lg:col-span-2"
          : "border p-6 md:p-8 md:max-lg:row-span-6 md:max-lg:grid md:max-lg:grid-rows-subgrid md:max-lg:gap-y-0",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className={h3Class}>{name}</h3>
        {badge && <span className="rounded-sm px-1.5 py-0.5 text-[0.8125rem] font-medium" style={labelStyle("indigo")}>{badge}</span>}
      </div>
      <div className="mt-6">{price}</div>
      <div className="mt-5 space-y-1">{lines}</div>
      <p className="mt-6 border-t pt-5 text-[0.8125rem] font-medium text-muted-foreground">{copy.included}</p>
      <ul className={cn("mt-3 space-y-3", highlight && "md:max-lg:grid md:max-lg:grid-cols-2 md:max-lg:gap-x-8 md:max-lg:gap-y-3 md:max-lg:space-y-0")}>
        {included.map((i) => <Included key={i} highlight={highlight}>{i}</Included>)}
      </ul>
      <div className={cn("mt-auto lg:self-end", highlight && "md:max-lg:[&>*]:w-auto md:max-lg:[&>*]:px-8")}>{cta}</div>
    </div>
  );
}

function Price({ amount, per, struck, struckLabel }: { amount: number; per: string; struck?: number; struckLabel?: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      {struck !== undefined && (
        <>
          <span className="sr-only">{struckLabel}</span>
          <s aria-hidden className="text-2xl leading-none text-muted-foreground tabular-nums">{usd(struck)}</s>
        </>
      )}
      <span className={priceClass}>{usd(amount)}</span>
      <span className="text-base text-muted-foreground">{per}</span>
    </p>
  );
}

/**
 * What a team of 10 pays a month, in its own full-width card under the plans. From sm each bar has the middle column;
 * on phones it runs under the product's name, so every bar keeps its proportion and nothing is cut off.
 */
function Comparison() {
  const max = Math.max(...PRICING_TABLE.map((r) => r.perMonth));
  const bar = (perMonth: number, us: boolean) => (
    <div className={cn("h-2 rounded-sm", us ? "bg-foreground" : "bg-muted-foreground/30")} style={{ width: `${(perMonth / max) * 100}%` }} />
  );
  return (
    <div className="mt-12 rounded-lg border p-6 md:p-8">
      <table className="w-full table-fixed border-collapse">
        <caption className={cn(h3Class, "mb-4 text-left")}>{COMPARISON.title}</caption>
        <colgroup>
          <col className="sm:w-[13rem] md:w-[16rem]" />
          <col className="hidden sm:table-column" />
          <col className="w-[5rem]" />
        </colgroup>
        <thead className="sr-only">
          <tr><th scope="col">{copy.compareProduct}</th><td className="hidden sm:table-cell" /><th scope="col">{copy.comparePrice}</th></tr>
        </thead>
        <tbody>
          {PRICING_TABLE.map((r) => {
            const us = r.name === "Tuesday";
            return (
              <tr key={`${r.name} ${r.plan}`} className="border-t">
                <th scope="row" className="py-3 pr-4 text-left align-middle font-normal">
                  <span className={cn("block text-base", us && "font-semibold")}>{r.name}</span>
                  <span className="block text-[0.8125rem] text-muted-foreground">{r.cap ? `${r.plan} · ${r.cap}` : r.plan}</span>
                  <span aria-hidden className="mt-2 block sm:hidden">{bar(r.perMonth, us)}</span>
                </th>
                <td aria-hidden className="hidden py-3 align-middle sm:table-cell">{bar(r.perMonth, us)}</td>
                <td className={cn("py-3 pl-4 text-right align-middle text-base tabular-nums", us && "font-semibold")}>{usd(r.perMonth)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={cn(bodyClass, "border-t pt-5")}>{COMPARISON.claim.text}</p>
      <p className="mt-3 text-[0.8125rem] leading-5 text-muted-foreground">{COMPARISON.note}</p>
      <ul className="mt-3 flex flex-wrap gap-x-6">
        {VS_LINKS.map((v) => (
          <li key={v.slug}>
            <Link href={`/vs/${v.slug}`} className="inline-flex h-11 items-center rounded-sm text-[0.9375rem] font-medium underline underline-offset-4 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50">
              {v.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The free choice, in one wide card under the paid plans: what it is, what it has, and the guide. */
function SelfHostCard() {
  const { name, blurb, billed, included, cta, href } = copy.selfHost;
  return (
    <div className="mt-4 grid gap-6 rounded-lg border p-6 md:p-8 lg:mt-6 lg:grid-cols-3 lg:items-center lg:gap-x-12">
      <div>
        <h3 className={h3Class}>{name}</h3>
        <p className={cn(bodyClass, "mt-2")}>{copy.selfHostFree}. {blurb}.</p>
        <p className={cn(bodyClass, "text-muted-foreground")}>{billed}.</p>
      </div>
      <ul className="space-y-3">
        {included.map((i) => <Included key={i}>{i}</Included>)}
      </ul>
      <a href={href} {...newTab(href)} className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full px-5 text-base md:w-auto md:justify-self-start lg:justify-self-end")}>{cta}</a>
    </div>
  );
}

/** The monthly limits, closed until asked for: a native disclosure like the FAQ's. The table scrolls inside on a phone. */
function FairUse() {
  const { title, intro, limit, rows, extra } = copy.fairUse;
  const plans = [PRICING.team.name, PRICING.growth.name, PRICING.business.name];
  return (
    <details className="group mt-8 border-y">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-[1.125rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="pb-6">
        <p className={cn(bodyClass, "max-w-[62ch] text-muted-foreground")}>{intro}</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-base tabular-nums">
            <thead>
              <tr className="text-[0.8125rem] text-muted-foreground">
                <th scope="col" className="py-2 pr-4 text-left font-medium">{limit}</th>
                {plans.map((p) => <th key={p} scope="col" className="py-2 pl-4 text-right font-medium">{p}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t">
                  <th scope="row" className="py-3 pr-4 text-left font-normal">{r.label}</th>
                  {r.values.map((v, i) => <td key={plans[i]} className="py-3 pl-4 text-right">{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={cn(bodyClass, "mt-4 text-muted-foreground")}>{extra}</p>
      </div>
    </details>
  );
}

/**
 * Pricing: the Team, Growth and Business cards under the billing switch, Self-host in a wide card below them, the
 * Enterprise line (linking to /contact) and fair use, then what a team of 10 pays elsewhere. `headless` drops the
 * section's head and lede, for /pricing, whose H1 and answer stand above it.
 */
export function Pricing({ headless = false }: { headless?: boolean }) {
  const [billing, setBilling] = useState<Billing>("yearly");
  const { team, growth, business, founding } = PRICING;
  const yearly = billing === "yearly";
  const muted = cn(bodyClass, "text-muted-foreground");
  const per = yearly ? copy.billedYearly : copy.billedMonthly;

  return (
    <section id="pricing" {...(headless ? { "aria-label": copy.title } : { "aria-labelledby": "pricing-title" })} className={cn("border-t", headless ? "py-16 md:py-20" : "py-24 md:py-32")}>
      <Container>
        {!headless && (
          <div className="max-w-[40rem]">
            <SectionHead id="pricing-title" color="indigo" label={copy.label} title={copy.title} />
            <p className={cn(ledeClass, "mt-5 max-w-[34rem] text-foreground/85")}>{copy.lede}</p>
          </div>
        )}

        <div className={headless ? undefined : "mt-12"}>
          <BillingSwitch value={billing} onChange={setBilling} />
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-0">
          <PlanCard
            name={team.name}
            badge={copy.team.badge}
            highlight
            price={yearly
              ? <Price amount={founding.yearly} per={copy.team.billedFounding} struck={team.yearly} struckLabel={copy.team.usually} />
              : <Price amount={team.monthly} per={per} />}
            lines={<>
              <p className={bodyClass}>{yearly ? copy.team.lockFor : copy.team.foundingYearly}</p>
              <p className={muted}>{copy.trial}</p>
            </>}
            included={copy.team.included}
            cta={<TrialLink source="pricing-team" className="mt-8 w-full" />}
          />
          {([[growth, copy.growth], [business, copy.business]] as const).map(([plan, text]) => (
            <PlanCard
              key={plan.name}
              name={plan.name}
              price={<Price amount={yearly ? plan.yearly : plan.monthly} per={per} />}
              lines={<><p className={bodyClass}>{text.blurb}</p><p className={muted}>{copy.trial}</p></>}
              included={text.included}
              cta={<TrialLink source={`pricing-${plan.name.toLowerCase()}`} variant="outline" className="mt-8 w-full" />}
            />
          ))}
        </div>
        <p className={cn(muted, "mt-4")}>{PRICES_TAX_NOTE}</p>

        <SelfHostCard />
        <p className={cn(muted, "mt-8")}>
          {copy.enterprise}{" "}
          <Link href={contactLink("pricing")} className="inline-flex min-h-11 items-center rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{copy.enterpriseLink}</Link>
        </p>
        <FairUse />
        <Comparison />
      </Container>
    </section>
  );
}
