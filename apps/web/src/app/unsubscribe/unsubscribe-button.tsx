"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { turnOffEmails } from "./actions";

export function UnsubscribeButton({ token, question, teamName }: { token: string; question: string; teamName: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  if (state === "done") {
    return (
      <p role="status" className="text-sm">
        Done. You won't get these emails from {teamName}. Turn them back on in <Link className="underline" href="/settings/preferences">Settings → Preferences</Link>.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm">{question}</p>
      {state === "error" ? <p role="alert" className="text-sm text-destructive">Couldn't change your email settings. Try again.</p> : null}
      <Button disabled={state === "busy"} onClick={async () => {
        setState("busy");
        const res = await turnOffEmails(token);
        setState(res.ok && res.data.ok ? "done" : "error");
      }}>Turn off emails</Button>
    </div>
  );
}
