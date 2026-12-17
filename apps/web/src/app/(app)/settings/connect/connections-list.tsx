"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { uiCall } from "@/server/ui-call";
import { type ConnectionRow, lastUsedLabel } from "./rows";

export function ConfirmButton({ label, title, body, onConfirm }: { label: string; title: string; body: string; onConfirm(): Promise<void> }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="xs" variant="ghost">{label}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void onConfirm()}>{label}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ConnectionsList({ rows, owners }: { rows: ConnectionRow[]; owners?: Record<string, string> }) {
  const router = useRouter();
  /** The token row being removed: a second click would find it gone. */
  const [removing, setRemoving] = useState<string | null>(null);

  async function disconnect(row: Extract<ConnectionRow, { kind: "app" }>) {
    const res = await uiCall("connections.disconnect", { clientId: row.clientId, userId: row.userId });
    if (!res.ok) toast.error(res.message);
    else toast.success(`Disconnected ${row.name}`);
    router.refresh();
  }

  async function revoke(row: Extract<ConnectionRow, { kind: "token" }>) {
    const res = await uiCall("tokens.revoke", { tokenId: row.tokenId });
    if (!res.ok) return void toast.error(res.message);
    toast.success(`Revoked "${row.name}"`);
    router.refresh();
  }

  // A revoked token already stopped working, so removing it from the list doesn't ask.
  async function remove(row: Extract<ConnectionRow, { kind: "token" }>) {
    setRemoving(row.key);
    const res = await uiCall("tokens.remove", { tokenId: row.tokenId });
    if (!res.ok) {
      setRemoving(null);
      return void toast.error(res.message);
    }
    toast.success(`Removed "${row.name}"`);
    router.refresh();
  }

  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing is connected yet.</p>;
  return (
    <ul aria-label="Connected apps and tokens" className="divide-y rounded-lg border text-sm">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{row.name}</p>
            <p className="text-xs text-muted-foreground">
              {row.kind === "app" ? "App" : <>Token · <code>{row.prefix}…</code></>}
              {owners ? ` · ${owners[row.userId] ?? "Former member"}` : ""} · Connected {row.connectedAt.slice(0, 10)} · {lastUsedLabel(row)}
            </p>
          </div>
          {row.kind === "app" ? (
            <ConfirmButton
              label="Disconnect"
              title={`Disconnect ${row.name}?`}
              body="It stops working right away. You can connect it again later."
              onConfirm={() => disconnect(row)}
            />
          ) : row.revokedAt ? (
            <Button size="xs" variant="ghost" disabled={removing === row.key} onClick={() => void remove(row)}>Remove</Button>
          ) : (
            <ConfirmButton
              label="Revoke"
              title={`Revoke "${row.name}"?`}
              body="Anything using this token stops working right away. This can't be undone."
              onConfirm={() => revoke(row)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
