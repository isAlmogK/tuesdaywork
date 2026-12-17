import Link from "next/link";
import { notFound } from "next/navigation";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { AiKeyForm } from "./ai-key-form";

export default async function AiSettingsPage() {
  const caller = await requireCaller();
  if (caller.actor.role !== "admin") notFound();
  const state = await call(caller, "settings.getAi", {});
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">AI keys</h2>
      <div className="space-y-1 text-sm text-muted-foreground">
        <p>
          Tuesday uses this key to read email replies, plan your day and fill in quick add. Without one, it uses simple rules, and every reply shows as Needs a look.
        </p>
        <p>
          To use Tuesday from Claude or Cursor, go to <Link href="/settings/connect" className="underline underline-offset-2">Connected apps</Link>.
        </p>
      </div>
      {state.aiAvailable ? <AiKeyForm initialKey={state.key} /> : (
        <p className="rounded-md border p-3 text-sm">AI is off on this server. Set <code>TUESDAY_SECRET_KEY</code> (run <code>openssl rand -base64 32</code>) and restart.</p>
      )}
    </section>
  );
}
