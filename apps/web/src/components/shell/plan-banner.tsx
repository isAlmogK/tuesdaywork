import Link from "next/link";

/**
 * The slim line at the top of the page panel on Tuesday Cloud: the trial's last days, grace, or read-only
 * (lib/plan-text.ts). Neutral: the page colour and a hairline under it; See plans is a link, for admins.
 */
export function PlanBanner({ text, link }: { text: string; link: boolean }) {
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-b px-4 py-1.5 text-sm sm:px-6">
      <span>{text}</span>
      {link ? <Link href="/plan" className="font-medium text-primary underline-offset-4 hover:underline">See plans</Link> : null}
    </div>
  );
}
