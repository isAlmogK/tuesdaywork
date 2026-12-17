import { mcpResourceFor } from "@tuesday/core";
import { auth, call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { parseConnector } from "./connectors";
import { ConnectPanel } from "./connect-panel";
import { connectionRows } from "./rows";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ConnectPage({ searchParams }: { searchParams: SearchParams }) {
  const caller = await requireCaller();
  const params = await searchParams;
  const isAdmin = caller.actor.role === "admin";
  const all = isAdmin && params.all === "1";
  const [{ tokens }, { apps }] = await Promise.all([
    call(caller, "tokens.list", { all }),
    call(caller, "connections.list", { all }),
  ]);
  const owners = all
    ? Object.fromEntries((await call(caller, "members.list", {})).members.map((m) => [m.userId, m.name || m.email]))
    : {};
  return (
    <ConnectPanel
      appUrl={new URL(mcpResourceFor(auth)).origin}
      app={parseConnector(params.app)}
      openedAt={new Date().toISOString()}
      rows={connectionRows(apps, tokens)}
      userId={caller.actor.userId}
      isAdmin={isAdmin}
      all={all}
      owners={owners}
    />
  );
}
