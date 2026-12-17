import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
import { describeUnsubscribeLink } from "@/lib/core";
import { question } from "./copy";
import { UnsubscribeButton } from "./unsubscribe-button";

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).t;
  const token = typeof raw === "string" ? raw : "";
  const link = await describeUnsubscribeLink(token).catch(() => ({ ok: false as const }));
  if (!link.ok) {
    return (
      <AuthCard title="Email settings">
        <p className="text-sm">This link doesn't work. Change your email settings in <Link className="underline" href="/settings/preferences">Settings → Preferences</Link>.</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Email settings">
      <UnsubscribeButton token={token} question={question(link.kinds, link.teamName)} teamName={link.teamName} />
    </AuthCard>
  );
}
