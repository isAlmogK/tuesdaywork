import { type McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import { TuesdayError } from "@tuesday/core/errors";
import { inTeam, listBoards, listWorkspaces } from "./lookups.ts";
import type { Execute } from "./types.ts";

/** One kind of `tuesday://{name}/{id}` resource. */
export interface ResourceDef {
  name: string;
  title: string;
  description: string;
  /** The event payload key that holds this resource's id, so events can notify subscribers. */
  eventKey: string;
  read(id: string, execute: Execute): Promise<unknown>;
  list?(execute: Execute): Promise<{ id: string; name: string }[]>;
}

export const resourceUri = (def: Pick<ResourceDef, "name">, id: string) => `tuesday://${def.name}/${id}`;

export const workspaceResource: ResourceDef = {
  name: "workspace",
  title: "Workspace",
  description: "A workspace and its boards.",
  eventKey: "workspaceId",
  async read(id, execute) {
    const workspace = (await listWorkspaces(execute)).find((w) => w.id === id);
    if (!workspace) throw new TuesdayError("not_found", "Workspace not found");
    const { boards } = (await execute("boards.list", { workspaceId: id, ...inTeam(workspace.teamId) })) as { boards: unknown[] };
    return { ...workspace, boards };
  },
  async list(execute) {
    return (await listWorkspaces(execute)).map((w) => ({ id: w.id, name: w.name }));
  },
};

export const boardResource: ResourceDef = {
  name: "board",
  title: "Board",
  description: "A board with its groups, columns, items and subitems.",
  eventKey: "boardId",
  async read(id, execute) {
    const board = (await execute("boards.get", { boardId: id })) as Record<string, unknown>;
    const { items } = (await execute("items.list", { boardId: id, includeSubitems: true })) as { items: unknown[] };
    return { ...board, items };
  },
  async list(execute) {
    return (await listBoards(execute)).map((b) => ({ id: b.id, name: b.name }));
  },
};

export const itemResource: ResourceDef = {
  name: "item",
  title: "Item",
  description: "An item with its subitems and comments.",
  eventKey: "itemId",
  async read(id, execute) {
    const item = (await execute("items.get", { itemId: id })) as Record<string, unknown>;
    const { comments } = (await execute("comments.list", { itemId: id })) as { comments: unknown[] };
    return { ...item, comments };
  },
};

export const myWorkResource: ResourceDef = {
  name: "my-work",
  title: "My Work",
  description: "Your Focus for today, all your open items in date buckets, the next 14 days and today's plan. The id is your user id.",
  eventKey: "myWorkUserId",
  async read(id, execute) {
    const work = (await execute("myWork.get", {})) as { userId: string };
    if (work.userId !== id) throw new TuesdayError("not_found", "My Work not found");
    return work;
  },
  async list(execute) {
    try {
      const work = (await execute("myWork.get", {})) as { userId: string };
      return [{ id: work.userId, name: "My Work" }];
    } catch (err) {
      // Several teams: myWork.get needs teamId (spec 2026-12-01). The other resources still list.
      if (err instanceof TuesdayError && err.code === "invalid") return [];
      throw err;
    }
  },
};

export const docResource: ResourceDef = {
  name: "doc",
  title: "Doc",
  description: "A markdown doc: title, body, folder path, who changed it last, and the items it links to (tuesday://item/{id}).",
  eventKey: "docId",
  async read(id, execute) {
    return execute("docs.get", { docId: id });
  },
  async list(execute) {
    const lists = await Promise.all((await listWorkspaces(execute)).map(async (w) =>
      ((await execute("docs.list", { workspaceId: w.id, ...inTeam(w.teamId) })) as { docs: { id: string; title: string }[] }).docs));
    return lists.flat().map((d) => ({ id: d.id, name: d.title }));
  },
};

export const defaultResources: ResourceDef[] = [workspaceResource, boardResource, itemResource, myWorkResource, docResource];

export function registerResources(server: McpServer, defs: ResourceDef[], execute: Execute): void {
  for (const def of defs) {
    const list = def.list;
    const template = new ResourceTemplate(`tuesday://${def.name}/{id}`, {
      list: list
        ? async () => ({
            resources: (await list(execute)).map((r) => ({ uri: resourceUri(def, r.id), name: r.name, mimeType: "application/json" })),
          })
        : undefined,
    });
    server.registerResource(def.name, template, { title: def.title, description: def.description, mimeType: "application/json" }, async (uri, variables) => {
      try {
        const data = await def.read(String(variables.id), execute);
        return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(data) }] };
      } catch (err) {
        // A malformed id is "invalid" in core; for a resource both mean "no such resource".
        if (err instanceof TuesdayError && (err.code === "not_found" || err.code === "invalid")) throw new ResourceNotFoundError(uri.href);
        throw err;
      }
    });
  }
}

/** The resource URIs an event changes, for example item.updated changes its item and its board. */
export function resourceUrisForEvent(event: { payload: Record<string, unknown> }, defs: ResourceDef[] = defaultResources): string[] {
  return defs.flatMap((def) => {
    const id = event.payload[def.eventKey];
    return typeof id === "string" ? [resourceUri(def, id)] : [];
  });
}
