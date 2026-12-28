"use client";

import type { PublicForm } from "@tuesday/core";
import { type AfterSubmit, FORM_CHECK_BLOCKED, FORM_SAVE_FAILED, STARTED_FIELD } from "@tuesday/core/form-text";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { solidLabelStyle } from "@/columns/shared/label-colors";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { uploadFormFile } from "@/files/upload";
import { accentVars } from "./accent";
import { FormFields } from "./form-fields";
import { Honeypot } from "./honeypot";
import { isFramed, leaveForm } from "./embed";
import { clientErrors, fieldName, inputFor, parseSubmission } from "./render";
import { Turnstile } from "./turnstile";
import { addToken } from "./turnstile-token";

type Sent = { kind: "sent"; text: string; redirect: { url: string; seconds: number } | null };
type State = { kind: "filling"; errors: Record<string, string>; message: string | null; sending: boolean } | Sent;
type Reply = { ok: true; data: { afterSubmit: AfterSubmit } } | { ok: false; message: string; details?: { fields?: Record<string, string> } };

const CHECK_ANSWERS = "Check the highlighted answers.";
const FILLING: State = { kind: "filling", errors: {}, message: null, sending: false };

const sentState = (after: AfterSubmit): Sent => ({
  kind: "sent", text: after.text, redirect: after.redirectUrl ? { url: after.redirectUrl, seconds: after.redirectDelaySeconds ?? 0 } : null,
});

/** The strip in the accent colour above the title. Its negative margins match FormCard's padding. */
function Band({ accent }: { accent: string }) {
  return <div aria-hidden data-testid="form-band" className="-mx-6 -mt-6 h-2 sm:-mx-8 sm:-mt-8" style={solidLabelStyle(accent)} />;
}

/**
 * The public form. Errors keep every answer in place: the page never navigates until the submission is saved. With
 * preview set (the builder), nothing is sent: the browser checks run, then the after-submit message shows. hidden: the
 * hidden questions' values by column id, from the page's URL parameters. heading false leaves out the band, title and
 * intro (a page that has its own, like /contact); sentText replaces the form's after-submit message, and
 * submitLabel the button's Submit.
 */
export function PublicFormView({ form, started, turnstileSiteKey, preview = null, idPrefix = "q", hidden = {}, heading = true, sentText, submitLabel = "Submit" }: {
  form: PublicForm; started: string; turnstileSiteKey: string | null; preview?: AfterSubmit | null; idPrefix?: string; hidden?: Record<string, string>;
  heading?: boolean; sentText?: string; submitLabel?: string;
}) {
  const [state, setState] = useState<State>(FILLING);
  // A Turnstile check works once: a refused submission starts a new one.
  const [attempt, setAttempt] = useState(0);
  const captcha = useRef("");
  const newCheck = () => {
    captcha.current = "";
    setAttempt((n) => n + 1);
  };

  // A redirect with a delay shows the message first, then goes to the link.
  useEffect(() => {
    if (state.kind !== "sent" || !state.redirect || preview) return;
    const { url, seconds } = state.redirect;
    const t = setTimeout(() => leaveForm(url, window), seconds * 1000);
    return () => clearTimeout(t);
  }, [state, preview]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const errors = clientErrors(form.questions, parseSubmission(form.questions, data));
    if (Object.keys(errors).length > 0) return setState({ kind: "filling", errors, message: CHECK_ANSWERS, sending: false });
    if (preview) return setState(sentState(preview));
    setState({ kind: "filling", errors: {}, message: null, sending: true });
    // A submission without a passed check is refused, so nothing is sent before it passes. The check stays as it is: the
    // person may be about to tick its box.
    const blocked = () => setState({ kind: "filling", errors: {}, message: FORM_CHECK_BLOCKED, sending: false });
    if (turnstileSiteKey && !(await addToken(data, () => captcha.current))) return blocked();
    // Files go to storage first; the submission then carries each upload's token in the file's place.
    for (const q of form.questions) {
      if (inputFor(q) !== "files") continue;
      const name = fieldName(q.columnId);
      const picked = data.getAll(name).filter((v): v is File => v instanceof File && v.size > 0);
      data.delete(name);
      for (const file of picked) {
        const sent = await uploadFormFile(form.token, q.columnId, file);
        if (!sent.ok) return setState({ kind: "filling", errors: { [q.columnId]: sent.message }, message: CHECK_ANSWERS, sending: false });
        data.append(name, sent.data.upload);
      }
    }
    // A long upload can outlast the check, which then runs again.
    if (turnstileSiteKey && !(await addToken(data, () => captcha.current))) return blocked();
    let reply: Reply;
    try {
      const res = await fetch(`/api/forms/${encodeURIComponent(form.token)}`, { method: "POST", body: data });
      reply = (await res.json()) as Reply;
    } catch {
      // The server may have used the check already, so a retry needs a new one.
      newCheck();
      return setState({ kind: "filling", errors: {}, message: FORM_SAVE_FAILED, sending: false });
    }
    if (!reply.ok) {
      newCheck();
      return setState({ kind: "filling", errors: reply.details?.fields ?? {}, message: reply.message, sending: false });
    }
    const after = sentText ? { ...reply.data.afterSubmit, text: sentText } : reply.data.afterSubmit;
    // On its own page the browser is already leaving, so the message never flashes up first.
    if (after.redirectUrl && !after.redirectDelaySeconds && !isFramed(window)) return leaveForm(after.redirectUrl, window);
    setState(sentState(after));
  }

  const { accent, band } = form.design;
  if (state.kind === "sent") {
    return (
      <div className="space-y-4" style={accentVars(accent)}>
        {heading && band ? <Band accent={accent} /> : null}
        {heading ? <h1 className="text-xl font-semibold">{form.title}</h1> : null}
        <p role="status" className="text-sm">{state.text}</p>
        {state.redirect ? (
          preview ? (
            <p className="text-xs text-muted-foreground">Then people go to {state.redirect.url}</p>
          ) : (
            <a href={state.redirect.url} target="_top" className="text-sm underline underline-offset-4">Continue</a>
          )
        ) : null}
        {preview ? <Button type="button" size="sm" variant="outline" onClick={() => setState(FILLING)}>Fill it in again</Button> : null}
      </div>
    );
  }
  return (
    <form noValidate aria-label={form.title} className="space-y-6" style={accentVars(accent)} onSubmit={(e) => void submit(e)}>
      {heading && band ? <Band accent={accent} /> : null}
      {heading ? (
        <header className="space-y-2">
          <h1 className="text-xl font-semibold">{form.title}</h1>
          {form.intro ? <Markdown source={form.intro} className="text-sm text-muted-foreground" /> : null}
        </header>
      ) : null}
      <input type="hidden" name={STARTED_FIELD} value={started} />
      {Object.entries(hidden).map(([columnId, value]) => <input key={columnId} type="hidden" name={fieldName(columnId)} value={value} />)}
      <Honeypot />
      <FormFields questions={form.questions} errors={state.errors} idPrefix={idPrefix} />
      {turnstileSiteKey && !preview ? (
        <Turnstile key={attempt} siteKey={turnstileSiteKey} onToken={(t) => { captcha.current = t; }} />
      ) : null}
      {state.message ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      {/* 44px tall on touch screens. */}
      <Button type="submit" size="lg" className="px-4 pointer-coarse:h-11" disabled={state.sending} style={solidLabelStyle(accent)}>{state.sending ? "Sending…" : submitLabel}</Button>
    </form>
  );
}
