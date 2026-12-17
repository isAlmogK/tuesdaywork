import Link from "next/link";
import { notFound } from "next/navigation";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { ImportFlow } from "./import-flow";

export default async function ImportSettingsPage() {
  const caller = await requireCaller();
  if (caller.actor.role !== "admin") notFound();
  const { workspaces } = await call(caller, "workspaces.list", {});
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Import a board</h2>
        <p className="text-sm text-muted-foreground">
          Upload an Excel (.xlsx) or CSV file, up to 25 MB and 20,000 rows. monday.com exports keep their groups, subitems and status
          columns; other sheets become a board with one group. Column types are guessed from the values, and you can change them on the
          board afterwards. A file always imports as a new board.
        </p>
        <ImportFlow workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Import through MCP</h2>
        <p className="text-sm text-muted-foreground">
          An agent connected to both monday&apos;s MCP and Tuesday&apos;s MCP can copy a board with its exact column types, and people matched by email.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            Connect Tuesday&apos;s MCP server (<code>/mcp</code> on this server) and monday&apos;s MCP server to your agent, for example Claude.{" "}
            <Link href="/settings/connect" className="underline underline-offset-2">Settings → Connected apps</Link> shows how.
          </li>
          <li>Run the <code>copy_from_monday</code> prompt and name the board. For a spreadsheet or another tool, use <code>copy_board</code>.</li>
          <li>The agent checks the board with <code>import_start</code>, fixes any problems, and runs <code>import_run</code>.</li>
          <li>A big board goes in several chunks: the first creates the board, and the rest add their items to it.</li>
        </ol>
      </section>
    </div>
  );
}
