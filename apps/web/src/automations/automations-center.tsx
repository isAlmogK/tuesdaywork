"use client";

import type { BoardShape } from "@tuesday/core/automation-text";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { openItem, setBoardUrl } from "@/board/url-actions";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Automation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import { type CenterSection, type CenterUrl, centerPatch, closePatch } from "./center-url";
import { type Draft, fieldErrorsOf, fromRule, isDirty, toRuleInput } from "./draft";
import { LeadsRecipeDialog } from "./leads-recipe-dialog";
import { RecipeGallery } from "./recipe-gallery";
import { RuleBuilder } from "./rule-builder";
import { RuleList } from "./rule-list";
import { checkMailText } from "./run-format";
import { RunHistory } from "./run-history";
import type { AutomationsApi } from "./use-automations";

/** The rule being edited. `initial` is where it started, for the discard check; `from` is where Back goes. */
interface Editor { ruleId: string | null; draft: Draft; initial: Draft; webhookSecret: string | null; from: "rules" | "recipes" }

/** Marks the spare history entry pushed while a rule has unsaved changes, so Back lands on it first. */
const SPARE = "__tuesdayRuleDraft";
const onSpare = () => (window.history.state as Record<string, unknown> | null)?.[SPARE] === true;

const SECTIONS: { id: CenterSection; label: string }[] = [
  { id: "rules", label: "Rules" },
  { id: "recipes", label: "Recipes" },
  { id: "history", label: "Run history" },
];

/** The full-window Automations center for one board. The open section is in the URL (center-url.ts); the editor isn't. */
export function AutomationsCenter({ url, boardId, boardName, board, me, automations }: {
  url: CenterUrl; boardId: string; boardName: string; board: BoardShape; me: string; automations: AutomationsApi;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  /** The open recipe setup (today only "Leads from cold email replies"). */
  const [setup, setSetup] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  useEffect(() => {
    void automations.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back with unsaved changes: while the draft is dirty a spare same-URL history entry sits on top, so Back lands on
  // the entry below (same URL, nothing re-renders) and asks first. `spare` is true while that entry is the current one;
  // `settling` holds what to run once our own history.back() (removing it) has landed.
  const dirty = editor !== null && isDirty(editor.initial, editor.draft);
  const spare = useRef(false);
  const settling = useRef<(() => void)[] | null>(null);
  const dirtyNow = useRef(dirty);
  const asking = useRef(false);
  /** Set when Discard sends Back on, so leaving the page doesn't also show the browser's warning. */
  const leaving = useRef(false);
  useEffect(() => {
    dirtyNow.current = dirty;
    asking.current = pending !== null;
  });
  const pushSpare = () => {
    if (spare.current || settling.current) return;
    window.history.pushState({ ...window.history.state, [SPARE]: true }, "", window.location.href);
    spare.current = true;
  };
  /** Removes the spare entry if it's the current one, then runs `then` (a URL change must wait until it's gone). */
  const settle = (then?: () => void) => {
    if (spare.current) {
      spare.current = false;
      settling.current = [];
      window.history.back();
    }
    if (settling.current) {
      if (then) settling.current.push(then);
    } else then?.();
  };
  useEffect(() => {
    // While the discard dialog is open after Back, the entry is spent; "Keep editing" closes the dialog and puts it back.
    if (dirty && pending === null) pushSpare();
    else if (!dirty) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, pending]);
  useEffect(() => {
    const onPop = () => {
      if (settling.current) {
        const thens = settling.current;
        settling.current = null;
        thens.forEach((then) => then());
        if (dirtyNow.current && !asking.current) pushSpare();
        return;
      }
      // A second Back while the dialog is open goes past the center: a page can't stop it, and the draft is lost.
      if (!spare.current) return;
      spare.current = false;
      // Discard goes on back, as the person asked, without the browser's leave warning on top of this dialog.
      if (dirtyNow.current) setPending(() => () => { leaving.current = true; window.history.back(); });
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (spare.current && onSpare()) window.history.back();
      spare.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    // Reload or closing the tab: the browser's own warning (returnValue for older Safari).
    const warn = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const go = (section: CenterSection, ruleId: string | null = null) => {
    setEditor(null);
    settle(() => setBoardUrl(centerPatch(section, ruleId), "replace"));
  };
  /** Runs `next` now, or after "Discard" when the editor has unsaved changes. */
  const guard = (next: () => void) => {
    if (dirty) setPending(() => next);
    else next();
  };
  const close = () => guard(() => settle(() => setBoardUrl(closePatch(), "replace")));
  const openEditor = (draft: Draft, from: Editor["from"], ruleId: string | null = null, webhookSecret: string | null = null) => {
    setFieldErrors({});
    setEditor({ ruleId, draft, initial: draft, webhookSecret, from });
  };
  async function edit(rule: Automation) {
    const res = await uiCall("automations.get", { automationId: rule.id });
    if (!res.ok) return void toast.error(res.message);
    openEditor(fromRule(res.data), "rules", rule.id, res.data.webhookSecret);
  }
  async function checkMail(rule: Automation) {
    const res = await uiCall("automations.checkMail", { automationId: rule.id });
    if (!res.ok) return void toast.error(res.message);
    toast.success(checkMailText(res.data));
    await automations.reload();
  }
  async function save(current: Editor) {
    setSaving(true);
    const rule = toRuleInput(current.draft);
    const res = current.ruleId
      ? await uiCall("automations.update", { automationId: current.ruleId, ...rule })
      : await uiCall("automations.create", { boardId, ...rule });
    setSaving(false);
    if (!res.ok) {
      setFieldErrors(fieldErrorsOf(res.details));
      return void toast.error(res.message);
    }
    toast.success("Rule saved");
    await automations.reload();
    go("rules");
  }

  const main = editor ? (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button type="button" className="underline-offset-4 hover:text-foreground hover:underline" onClick={() => guard(() => setEditor(null))}>
          {editor.from === "rules" ? "Rules" : "Recipes"}
        </button>
        <span aria-hidden>/</span>
        <span className="text-foreground">{editor.ruleId ? "Edit rule" : "New rule"}</span>
      </nav>
      <RuleBuilder
        board={board} draft={editor.draft} onChange={(draft) => setEditor((e) => (e ? { ...e, draft } : e))} fieldErrors={fieldErrors} saving={saving}
        webhookSecret={editor.webhookSecret} emailEnabled={automations.emailEnabled} mailboxConnected={automations.mailboxConnected}
        onSave={() => void save(editor)} onCancel={() => guard(() => setEditor(null))}
      />
    </div>
  ) : url.section === "rules" ? (
    <RuleList
      rules={automations.rules} error={automations.error} onNew={() => go("recipes")} onRetry={() => void automations.reload()}
      onEdit={(rule) => void edit(rule)} onHistory={(rule) => go("history", rule.id)} onCheckMail={(rule) => void checkMail(rule)} onToggle={automations.setEnabled} onDelete={automations.remove}
    />
  ) : url.section === "recipes" ? (
    <RecipeGallery board={board} onPick={(draft) => openEditor(draft, "recipes")} onSetup={() => setSetup(true)} />
  ) : (
    <RunHistory
      rules={automations.rules} ruleId={url.ruleId} onPickRule={(id) => go("history", id)} onBrowse={() => go("recipes")}
      onOpenItem={(itemId) => { setBoardUrl(closePatch(), "replace"); openItem(itemId); }}
    />
  );

  const select = (section: CenterSection) => guard(() => go(section));
  const count = automations.rules?.length ?? null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        showCloseButton={false} aria-describedby={undefined}
        className="inset-0 top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 ring-0 sm:max-w-none data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
          <DialogTitle className="text-base font-semibold">Automations</DialogTitle>
          <span className="min-w-0 truncate text-sm text-muted-foreground">{boardName}</span>
          <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="Close" onClick={close}><XIcon /></Button>
        </header>
        <div className="border-b px-4 md:hidden">
          <Tabs value={url.section} onValueChange={(v) => select(v as CenterSection)}>
            <TabsList>{SECTIONS.map((s) => <TabsTrigger key={s.id} value={s.id}>{s.label}</TabsTrigger>)}</TabsList>
          </Tabs>
        </div>
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Automations sections" className="hidden w-56 shrink-0 space-y-0.5 border-r bg-sidebar p-2 md:block">
            {SECTIONS.map((s) => (
              <button
                key={s.id} type="button" aria-current={url.section === s.id ? "page" : undefined} onClick={() => select(s.id)}
                className={cn(
                  "flex h-8 pointer-coarse:h-11 w-full items-center justify-between gap-2 rounded-md px-2 text-sm text-sidebar-foreground transition-colors duration-100 hover:bg-sidebar-active hover:text-foreground",
                  url.section === s.id && "bg-sidebar-active font-medium text-foreground",
                )}
              >
                {s.label}
                {s.id === "rules" && count !== null ? <span className="text-xs font-normal tabular-nums text-muted-foreground">{count}</span> : null}
              </button>
            ))}
          </nav>
          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8">{main}</div>
          </main>
        </div>
        {setup ? (
          <LeadsRecipeDialog
            board={board} boardId={boardId} me={me} mailboxConnected={automations.mailboxConnected} onClose={() => setSetup(false)}
            onCreated={() => { setSetup(false); void automations.reload(); go("rules"); }}
          />
        ) : null}
        <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard changes to this rule?</AlertDialogTitle>
              <AlertDialogDescription>Your changes haven&apos;t been saved.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => { const next = pending; setPending(null); setEditor(null); next?.(); }}>Discard</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
