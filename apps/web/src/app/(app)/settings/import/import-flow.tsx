"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { COLUMN_META, isKnownColumnType } from "@/columns/meta";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropZone, UploadButton } from "@/files/drop-zone";
import { uploadImportFile } from "@/files/upload";
import { authClient } from "@/lib/auth-client";
import type { ImportPreview, ImportStatus } from "@/lib/types";
import { uiCall } from "@/server/ui-call";
import { capList, countsLine, joinCapped, moreLine, percent, plural } from "./progress";
import { boardDeleted, canResume, clearSavedImport, loadSavedImport, saveImport, tabStorage } from "./saved-job";

type Phase =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "preview"; preview: ImportPreview }
  | { kind: "running"; preview: ImportPreview; status: ImportStatus | null }
  | { kind: "finished"; preview: ImportPreview; status: ImportStatus };

const typeLabel = (type: string) => (isKnownColumnType(type) ? COLUMN_META[type].label : type);

/** `sent` lives in the flow, so a report shown again after Resume doesn't offer the same invitation twice. */
function InviteButton({ email, sent, onSent }: { email: string; sent: boolean; onSent(email: string): void }) {
  const [sending, setSending] = useState(false);
  async function invite() {
    setSending(true);
    const { error } = await authClient.organization.inviteMember({ email, role: "member" });
    setSending(false);
    if (error) return void toast.error(error.message ?? "We couldn't send the invitation.");
    toast.success(`Invitation sent to ${email}`);
    onSent(email);
  }
  return <Button size="xs" variant="outline" disabled={sending || sent} onClick={() => void invite()}>{sent ? "Invited" : "Invite"}</Button>;
}

function Preview({ preview }: { preview: ImportPreview }) {
  const notes = capList(preview.notes);
  return (
    <section aria-label="Preview" className="space-y-3 rounded-lg border p-4">
      <div>
        <h3 className="font-medium">{preview.board.name}</h3>
        <p className="text-sm text-muted-foreground">{countsLine(preview.counts, preview.groups.length)}</p>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className="py-1 font-medium">Column</th><th className="py-1 font-medium">Type</th><th className="py-1 font-medium">Labels</th></tr>
        </thead>
        <tbody>
          {preview.columns.map((c) => (
            <tr key={`${c.scope}:${c.title}`} className="border-t">
              <td className="py-1">{c.title}{c.scope === "subitem" ? <span className="text-muted-foreground"> (subitem)</span> : null}</td>
              <td className="py-1">{typeLabel(c.type)}{c.readOnly ? <span className="text-muted-foreground"> (read-only)</span> : null}</td>
              <td className="py-1 text-muted-foreground">{joinCapped(c.labels, ", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-muted-foreground">Groups: {preview.groups.map((g) => `${g.name} (${g.items})`).join(", ")}</p>
      {notes.shown.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
          {notes.shown.map((n, i) => <li key={i}>{n}</li>)}
          {notes.more ? <li>{moreLine(notes.more)}</li> : null}
        </ul>
      ) : null}
      {preview.skipped.length ? <p className="text-sm text-muted-foreground">Skipped: {joinCapped(preview.skipped.map((s) => `${s.path} (${s.reason})`), "; ")}</p> : null}
      {preview.unmatchedPeople.length ? (
        <p className="text-sm text-muted-foreground">Not members yet, so their cells stay empty: {joinCapped(preview.unmatchedPeople, ", ")}</p>
      ) : null}
    </section>
  );
}

function Report({ status, onResume, invited, onInvited }: { status: ImportStatus; onResume(): void; invited: ReadonlySet<string>; onInvited(email: string): void }) {
  const { report } = status;
  const created = report.created;
  const deleted = boardDeleted(status);
  return (
    <div className="space-y-3 rounded-lg border p-4">
      {status.status === "done" ? (
        <div role="status" className="space-y-1">
          <p className="font-medium">Import finished</p>
          <p className="text-sm text-muted-foreground">
            Created {plural(created.groups, "group")}, {plural(created.columns, "column")}, {plural(created.items, "item")} and {plural(created.subitems, "subitem")}.
          </p>
        </div>
      ) : (
        <div role="alert" className="space-y-2">
          <p className="font-medium">The import stopped at {report.failure?.path ?? "a row"}</p>
          <p className="text-sm">{report.failure?.message}</p>
          {deleted ? null : <Button size="sm" onClick={onResume}>Resume</Button>}
        </div>
      )}
      {status.boardId && !deleted ? <Link href={`/boards/${status.boardId}`} className="text-sm underline underline-offset-2">Open {report.boardName}</Link> : null}
      {report.skipped.length ? <p className="text-sm text-muted-foreground">Skipped: {joinCapped(report.skipped.map((s) => `${s.path} (${s.reason})`), "; ")}</p> : null}
      {report.unmatchedPeople.length ? (
        <div className="space-y-1">
          <p className="text-sm">These people aren&apos;t members, so their cells are empty:</p>
          <ul className="space-y-1">
            {report.unmatchedPeople.map((email) => (
              <li key={email} className="flex items-center gap-2 text-sm"><span className="flex-1">{email}</span><InviteButton email={email} sent={invited.has(email)} onSent={onInvited} /></li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function ImportFlow({ workspaces }: { workspaces: { id: string; name: string }[] }) {
  const router = useRouter();
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  // Once a step has run, the board exists in its workspace: changing the workspace would re-preview a started job.
  const [stepped, setStepped] = useState(false);
  const [invited, setInvited] = useState<ReadonlySet<string>>(() => new Set());
  // An import this tab started and left part way, offered as "Resume import" rather than a new upload (a second board).
  const [resumable, setResumable] = useState<{ preview: ImportPreview; status: ImportStatus } | null>(null);
  const mounted = useRef(true);
  const busy = phase.kind === "checking" || phase.kind === "running";
  const running = phase.kind === "running";

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false; // stops the step loop; coming back offers Resume
    };
  }, []);

  useEffect(() => {
    const saved = loadSavedImport(tabStorage());
    if (!saved) return;
    let cancelled = false;
    void uiCall("import.status", { jobId: saved.jobId }).then((res) => {
      if (cancelled) return;
      if (res.ok && canResume(res.data)) return setResumable({ preview: saved, status: res.data });
      clearSavedImport(tabStorage());
      if (res.ok && res.data.status === "done") {
        setWorkspaceId(saved.board.workspaceId);
        setStepped(true);
        setPhase({ kind: "finished", preview: saved, status: res.data });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  if (workspaces.length === 0) {
    return <p className="rounded-md border p-3 text-sm">Create a workspace first: an import always creates a new board in a workspace.</p>;
  }

  async function preview(id: string, ws: string) {
    setError(null);
    setPhase({ kind: "checking" });
    const res = await uiCall("import.start", { uploadId: id, workspaceId: ws });
    if (!res.ok) {
      setError(res.message);
      return setPhase({ kind: "idle" });
    }
    setPhase({ kind: "preview", preview: res.data });
  }

  async function choose(files: File[]) {
    const file = files[0];
    if (!file || busy) return;
    setError(null);
    setResumable(null);
    clearSavedImport(tabStorage());
    setStepped(false);
    setFileName(file.name);
    setPhase({ kind: "checking" });
    const res = await uploadImportFile(file);
    if (!res.ok) {
      setError(res.message);
      return setPhase({ kind: "idle" });
    }
    setUploadId(res.data.uploadId);
    await preview(res.data.uploadId, workspaceId);
  }

  async function run(p: ImportPreview, status: ImportStatus | null = null) {
    setError(null);
    setResumable(null);
    setStepped(true);
    saveImport(tabStorage(), p);
    setPhase({ kind: "running", preview: p, status });
    for (;;) {
      const res = await uiCall("import.step", { jobId: p.jobId });
      if (!mounted.current) return;
      if (!res.ok) {
        setError(res.message);
        return setPhase({ kind: "preview", preview: p });
      }
      if (res.data.status === "running") {
        setPhase({ kind: "running", preview: p, status: res.data });
        continue;
      }
      if (res.data.status === "done" || boardDeleted(res.data)) clearSavedImport(tabStorage());
      router.refresh(); // the sidebar lists the new board
      return setPhase({ kind: "finished", preview: p, status: res.data });
    }
  }

  function resume(r: { preview: ImportPreview; status: ImportStatus }) {
    setWorkspaceId(r.preview.board.workspaceId);
    void run(r.preview, r.status);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="import-workspace">Workspace</Label>
          <Select
            value={workspaceId}
            disabled={busy || stepped || phase.kind === "finished"}
            onValueChange={(v) => {
              setWorkspaceId(v);
              if (uploadId && phase.kind === "preview") void preview(uploadId, v);
            }}
          >
            <SelectTrigger id="import-workspace" className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>{workspaces.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <UploadButton label="Choose a file" accept=".xlsx,.csv" multiple={false} onFiles={(files) => void choose(files)} />
      </div>
      <DropZone onFiles={(files) => void choose(files)} className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {phase.kind === "checking" ? `Checking ${fileName}…` : "Or drop an .xlsx or .csv file here."}
      </DropZone>
      {phase.kind === "idle" && resumable ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border p-4 text-sm">
          <p className="flex-1">
            The import of {resumable.preview.board.name} stopped at {plural(resumable.status.progress.done, "row")} of{" "}
            {resumable.status.progress.total.toLocaleString("en-US")}.
          </p>
          <Button size="sm" onClick={() => resume(resumable)}>Resume import</Button>
        </div>
      ) : null}
      {error ? <p role="alert" className="whitespace-pre-line text-sm text-destructive">{error}</p> : null}
      {phase.kind === "preview" || phase.kind === "running" ? <Preview preview={phase.preview} /> : null}
      {phase.kind === "preview" ? <Button onClick={() => void run(phase.preview)}>Import</Button> : null}
      {phase.kind === "running" ? (
        <div className="space-y-1">
          <div
            role="progressbar"
            aria-label="Import progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent(phase.status?.progress.done ?? 0, phase.preview.counts.rows)}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full bg-primary transition-[width]" style={{ width: `${percent(phase.status?.progress.done ?? 0, phase.preview.counts.rows)}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {phase.status ? `Created ${plural(phase.status.progress.done, "row")} of ${phase.preview.counts.rows.toLocaleString("en-US")}` : "Creating the board…"}
          </p>
        </div>
      ) : null}
      {phase.kind === "finished" ? (
        <Report
          status={phase.status}
          onResume={() => void run(phase.preview, phase.status)}
          invited={invited}
          onInvited={(email) => setInvited((s) => new Set(s).add(email))}
        />
      ) : null}
    </div>
  );
}
