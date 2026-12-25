"use client";

import { ChevronsUpDownIcon, CodeIcon, CopyIcon, ExternalLinkIcon, EyeIcon, MoreHorizontalIcon, PlusIcon, Share2Icon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { labelStyle } from "@/columns/shared/label-colors";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Form } from "@/lib/types";
import { formSaveLabel } from "./autosave";
import { type FormTab, useBuilder } from "./builder-context";
import { copyEmbedCode, copyLink, pageOrigin } from "./copy-link";
import {
  answersLabel, formUrl, NOTHING_TO_PUBLISH, publishButtonLabel, publishClick, publishDisabled, publishProblems, type PublishState, publishState, publishWarnings,
} from "./draft";
import { embedCode } from "./embed";

/**
 * Left: the form picker, whose badge is the form's publish state, and New form. Centre: Edit, Design, Settings. Right: the
 * draft's save status (quiet text), Preview, Share, Publish and the form menu (Delete form).
 */
export function FormTopBar({ onTab, onPreview }: { onTab(tab: FormTab): void; onPreview(): void }) {
  const b = useBuilder();
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2">
      <FormPicker />
      {/* -mb-2 cancels the bar's bottom padding, so the active tab's underline sits on the bar's border, as the board's view tabs do. */}
      <TabsList className="mx-auto -mb-2 self-end">
        <TabsTrigger value="edit">Edit</TabsTrigger>
        <TabsTrigger value="design">Design</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>
      <div className="flex items-center gap-2">
        <span data-testid="form-save-state" role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {b.readOnly ? "View only" : formSaveLabel(b.save, b.saveError)}
        </span>
        <Button size="sm" variant="ghost" onClick={onPreview}><EyeIcon /> Preview</Button>
        <ShareMenu />
        <PublishButton onTab={onTab} />
        <FormMenu />
      </div>
    </div>
  );
}

/** The publish state: green while the form takes answers, grey as a draft or paused. */
function StatusBadge({ state }: { state: PublishState }) {
  return <span className="shrink-0 rounded px-1.5 text-xs" style={labelStyle(state.status === "live" ? "green" : "gray")}>{state.label}</span>;
}

function ProblemsBadge({ form }: { form: Form }) {
  return form.problems.length > 0 ? <span className="shrink-0 rounded bg-destructive/10 px-1.5 text-xs text-destructive" title={form.problems.join("\n")}>Needs fixing</span> : null;
}

function FormPicker() {
  const b = useBuilder();
  return (
    <div className="flex items-center gap-2">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" title="Choose a form" className="max-w-[28rem]">
            <span className="truncate">{b.content.title.trim() || "Untitled form"}</span>
            <StatusBadge state={publishState(b.form, b.save !== "saved")} />
            <ProblemsBadge form={b.form} />
            <ChevronsUpDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80">
          {b.forms.map((f) => (
            <DropdownMenuItem key={f.id} onSelect={() => b.choose(f.id)}>
              <span className="min-w-0 flex-1 truncate">{f.draft.title.trim() || "Untitled form"}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{answersLabel(f.submissions)}</span>
              <StatusBadge state={publishState(f, false)} />
              <ProblemsBadge form={f} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" variant="outline" onClick={() => void b.create()}><PlusIcon /> New form</Button>
    </div>
  );
}

function ShareMenu() {
  const b = useBuilder();
  const url = formUrl(pageOrigin(), b.form.token);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline"><Share2Icon /> Share</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void copyLink(url)}><CopyIcon /> Copy link</DropdownMenuItem>
        {/* A form for members needs a sign-in, which browsers don't send into another site's frame. */}
        {b.content.access === "public" ? (
          <DropdownMenuItem onSelect={() => void copyEmbedCode(embedCode(url, b.content.title))}><CodeIcon /> Copy embed code</DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => window.open(url, "_blank", "noopener")}><ExternalLinkIcon /> Open form</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={b.form.enabled} disabled={b.readOnly || b.form.publishedAt === null}
          onCheckedChange={(on) => void b.setEnabled(on === true)}
        >
          Accepting answers
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const DELETE_FORM_TITLE = "Delete this form?";
export const DELETE_FORM_BODY = "Its link stops working. Answers already on the board stay.";

/** The form's menu: Delete form (confirm, then back to the board's Table view). */
function FormMenu() {
  const b = useBuilder();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Form menu" className="pointer-coarse:size-11"><MoreHorizontalIcon /></Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Form menu</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" disabled={b.readOnly} onSelect={() => setConfirming(true)}>
            <Trash2Icon /> Delete form
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{DELETE_FORM_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{DELETE_FORM_BODY}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void b.remove()}>Delete form</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const PUBLISHED_TOAST = "form-published";

/** The payoff: the link, ready to copy or open. Short-lived, and FormView dismisses it on a tab change. */
function showPublished(url: string) {
  toast.success("Form published", {
    id: PUBLISHED_TOAST,
    duration: 8000,
    // Bottom left, narrower than the default: it sits over the sidebar's footer and the canvas margin, not over the
    // "Not on the form" panel or the question settings on the right.
    position: "bottom-left",
    style: { "--width": "300px" } as React.CSSProperties,
    description: (
      <span className="mt-1 block space-y-2">
        <span className="block truncate text-xs text-muted-foreground">{url}</span>
        <span className="flex gap-2">
          <Button size="xs" variant="outline" onClick={() => { toast.dismiss(PUBLISHED_TOAST); void copyLink(url); }}><CopyIcon /> Copy link</Button>
          <Button size="xs" variant="outline" onClick={() => window.open(url, "_blank", "noopener")}><ExternalLinkIcon /> Open form</Button>
        </span>
      </span>
    ),
  });
}

/**
 * The screen's one primary button. Problems (core refuses to publish) and warnings (worth a look, e.g. placeholder
 * choices) open in a popover; each one selects its question or opens its tab. With warnings only, "Publish anyway" goes on.
 */
function PublishButton({ onTab }: { onTab(tab: FormTab): void }) {
  const b = useBuilder();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const anywayRef = useRef<HTMLButtonElement>(null);
  const problems = publishProblems(b.errors, b.content);
  const warnings = publishWarnings(b.content, b.columns);
  const nothingNew = publishDisabled(b.form, b.save !== "saved");
  const go = (tab: FormTab, columnId: string | null) => {
    setOpen(false);
    onTab(tab);
    if (columnId) b.select(columnId);
  };
  const publish = async () => {
    setBusy(true);
    const ok = await b.publish();
    setBusy(false);
    setOpen(!ok);
    if (ok) showPublished(formUrl(pageOrigin(), b.form.token));
  };
  return (
    <Popover open={open && (problems.length > 0 || warnings.length > 0)} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        {/* A disabled button gets no pointer events: the wrapper carries the reason. */}
        <span ref={anchorRef} className="inline-flex" title={nothingNew ? NOTHING_TO_PUBLISH : undefined}>
          <Button
            size="sm" disabled={b.readOnly || busy || nothingNew} title={nothingNew ? NOTHING_TO_PUBLISH : undefined}
            onClick={() => {
              const next = publishClick(warnings.length, open);
              if (next === "open") setOpen(true);
              else if (next === "confirm") anywayRef.current?.focus();
              else void publish();
            }}
          >
            {busy ? "Publishing…" : nothingNew ? "Publish" : publishButtonLabel(b.form)}
          </Button>
        </span>
      </PopoverAnchor>
      <PopoverContent
        align="end" className="w-80 space-y-4"
        // The anchor isn't the popover's trigger: without this, pressing Publish again would close the popover and reopen it.
        onInteractOutside={(e) => { if (anchorRef.current?.contains(e.target as Node)) e.preventDefault(); }}
      >
        {problems.length > 0 ? (
          <div>
            <p className="text-sm font-medium">Fix these to publish</p>
            <ul aria-label="Publish problems" className="mt-2 space-y-1">
              {problems.map((p) => (
                <li key={p.path}>
                  <button type="button" className="text-left text-sm text-destructive underline-offset-4 hover:underline" onClick={() => go(p.tab, p.columnId)}>
                    {p.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <div>
            <p className="text-sm font-medium">{problems.length > 0 ? "Also check" : "Check before publishing"}</p>
            <ul aria-label="Publish warnings" className="mt-2 space-y-1">
              {warnings.map((w) => (
                <li key={w.columnId}>
                  <button type="button" className="text-left text-sm underline-offset-4 hover:underline" onClick={() => go("edit", w.columnId)}>
                    {w.message}
                  </button>
                </li>
              ))}
            </ul>
            {problems.length === 0 ? (
              <div className="mt-3 flex justify-end">
                <Button ref={anywayRef} size="sm" variant="outline" disabled={busy} onClick={() => void publish()}>{busy ? "Publishing…" : "Publish anyway"}</Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
