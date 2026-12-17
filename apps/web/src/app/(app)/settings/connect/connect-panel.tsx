"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { solidColor } from "@/columns/shared/label-colors";
import { CONNECTORS, type Connector, type ConnectorId, connectorHref, connectorLabel, connectorStatus } from "./connectors";
import { ConnectionsList } from "./connections-list";
import { CopyBlock } from "./copy-block";
import { Guide } from "./guides";
import type { ConnectionRow } from "./rows";
import { mcpUrl } from "./snippets";

interface Props {
  appUrl: string; app: ConnectorId | null; openedAt: string; rows: ConnectionRow[];
  userId: string; isAdmin: boolean; all: boolean; owners: Record<string, string>;
}

function Status({ status }: { status: { lastUsedAt: string | null } | null }) {
  if (!status) return <span className="text-xs text-muted-foreground">Not connected</span>;
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: solidColor("green") }} />
      <span><span className="font-medium text-foreground">Connected</span>{status.lastUsedAt ? ` · last used ${status.lastUsedAt.slice(0, 10)}` : " · not used yet"}</span>
    </span>
  );
}

function Card({ connector, href, status }: { connector: Connector; href: string; status: ReturnType<typeof connectorStatus> | undefined }) {
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        data-connector={connector.id}
        className="flex h-full flex-col gap-1 rounded-lg border p-4 transition-colors duration-150 hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="font-medium">{connector.label}</span>
        <span className="text-xs text-muted-foreground">{connector.hint}</span>
        {/* Other has no status: any client can be it. */}
        {status !== undefined ? <span className="mt-2"><Status status={status} /></span> : null}
      </Link>
    </li>
  );
}

export function ConnectPanel({ appUrl, app, openedAt, rows, userId, isAdmin, all, owners }: Props) {
  const router = useRouter();
  // The last opened guide: the sheet keeps showing it while it slides out, and focus goes back to its card on close
  // (the cards are links, not the sheet's trigger, so Radix has nothing to return focus to).
  const lastApp = useRef<ConnectorId | null>(app);
  if (app) lastApp.current = app;
  const shown = app ?? lastApp.current;
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="text-muted-foreground">
            Connect an AI app and it can read and change your boards as you. Pick yours for the exact steps.
          </p>
          {/* AI keys is admin-only, so only admins are pointed at it. */}
          {isAdmin ? (
            <p className="text-muted-foreground">
              The key Tuesday uses to read email replies is in <Link href="/settings/ai" className="underline underline-offset-2">AI keys</Link>.
            </p>
          ) : null}
        </div>
        <ul aria-label="Connectors" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CONNECTORS.filter((c) => c.id !== "token").map((c) => (
            <Card key={c.id} connector={c} href={connectorHref(c.id, all)} status={c.id === "other" ? undefined : connectorStatus(rows, c.id, userId)} />
          ))}
        </ul>
        <CopyBlock label="Tuesday MCP URL" value={mcpUrl(appUrl)} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Connected apps and tokens</h2>
        <p className="text-muted-foreground">
          These can act as you in this team. Personal tokens are for the tuesday CLI and scripts; treat them like passwords.
        </p>
        <Button asChild variant="outline">
          <Link href={connectorHref("token", all)} scroll={false} data-connector="token">Create a token</Link>
        </Button>
        {isAdmin ? (
          <div className="flex items-center gap-2">
            <Checkbox id="all-members" checked={all} onCheckedChange={(checked) => router.push(connectorHref(app, checked === true))} />
            <Label htmlFor="all-members">All members</Label>
          </div>
        ) : null}
        <ConnectionsList rows={rows} owners={all ? owners : undefined} />
      </section>

      <Sheet open={app !== null} onOpenChange={(open) => { if (!open) router.push(connectorHref(null, all), { scroll: false }); }}>
        <SheetContent
          side="right"
          className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl"
          onCloseAutoFocus={(e) => {
            const card = document.querySelector<HTMLElement>(`[data-connector="${lastApp.current}"]`);
            if (!card) return;
            e.preventDefault();
            card.focus();
          }}
        >
          {shown ? (
            <>
              <SheetHeader className="border-b px-6 py-4">
                <SheetTitle className="text-lg font-semibold">{shown === "token" ? "Create a personal token" : `Connect ${connectorLabel(shown)}`}</SheetTitle>
                <SheetDescription>{CONNECTORS.find((c) => c.id === shown)!.hint}</SheetDescription>
              </SheetHeader>
              {/* Keyed by app only: router.refresh() (after a new token or a found call) must not reset the check. */}
              <section aria-label="Setup steps" className="px-6 py-6">
                <Guide key={shown} id={shown} appUrl={appUrl} openedAt={openedAt} all={all} />
              </section>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
