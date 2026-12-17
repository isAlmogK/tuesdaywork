"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { Turnstile } from "@/forms/turnstile";
import { waitForToken } from "@/forms/turnstile-token";
import { CHECK_BLOCKED, SIGNUP_INVITE_ONLY, magicLinkUrls, signInErrorText } from "@/lib/auth-helpers";
import { devSignInLink } from "./dev-link";
import { InviteOnlyNotice } from "./invite-only-notice";

export function SignInForm({ next, googleEnabled, turnstileSiteKey }: { next: string | null; googleEnabled: boolean; turnstileSiteKey: string | null }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [notAllowed, setNotAllowed] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const captcha = useRef("");
  const [attempt, setAttempt] = useState(0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError(null);
    setNotAllowed(false);
    const token = turnstileSiteKey ? await waitForToken(() => captcha.current) : null;
    if (token === "") {
      // The check stays as it is: the person may be about to tick its box.
      setError(CHECK_BLOCKED);
      setState("idle");
      return;
    }
    const { error } = await authClient.signIn.magicLink({
      email: email.trim(), ...magicLinkUrls(next),
      fetchOptions: token ? { headers: { "x-captcha-response": token } } : undefined,
    });
    if (error) {
      if (error.code === SIGNUP_INVITE_ONLY) setNotAllowed(true);
      else setError(signInErrorText(error));
      // A check works once, so a second try needs a new one.
      captcha.current = "";
      setAttempt((n) => n + 1);
      setState("idle");
      return;
    }
    setState("sent");
    if (process.env.NODE_ENV !== "production") setDevLink(await devSignInLink(email.trim(), next));
  }

  if (state === "sent") {
    return (
      <div className="space-y-2 text-sm" role="status">
        <p className="font-medium">Check your email</p>
        <p className="text-muted-foreground">We sent a sign-in link to {email.trim()}.</p>
        {devLink ? (
          <Button asChild className="mt-2 w-full pointer-coarse:h-11">
            <a href={devLink}>Open sign-in link (development only)</a>
          </Button>
        ) : process.env.NODE_ENV !== "production" ? (
          <p className="text-muted-foreground">In development the link is printed in the server console.</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-3">
        {notAllowed ? <InviteOnlyNotice /> : null}
        <div className="space-y-2">
          <Label htmlFor="email">Work email</Label>
          <Input id="email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="pointer-coarse:h-11" />
        </div>
        {turnstileSiteKey ? <Turnstile key={attempt} siteKey={turnstileSiteKey} onToken={(t) => { captcha.current = t; }} /> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" className="w-full pointer-coarse:h-11" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Email me a sign-in link"}
        </Button>
      </form>
      {googleEnabled ? (
        <Button
          type="button"
          variant="outline"
          className="w-full pointer-coarse:h-11"
          onClick={() => void authClient.signIn.social({ provider: "google", ...magicLinkUrls(next) })}
        >
          Continue with Google
        </Button>
      ) : null}
    </div>
  );
}
