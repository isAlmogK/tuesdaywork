import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Column } from "@/lib/types";
import { uiCallAs } from "@/server/ui-call";
import { useBoardColumns, useColumnsOf } from "./board-columns";

vi.mock("@/server/ui-call", () => ({ uiCallAs: vi.fn(async () => ({ ok: false, code: "not_found", message: "" })) }));

const board = { id: "b1", teamId: "t1" };
const status = { id: "c1", type: "status" } as unknown as Column;

/** An add row: reads its board's columns while rendering. */
function Probe({ known }: { known: { id: string; columns: Column[] }[] }) {
  const cols = useColumnsOf(useBoardColumns(known), board);
  return createElement("p", null, cols ? cols.map((c) => c.id).join(",") : "loading");
}

describe("useBoardColumns on the server", () => {
  beforeEach(() => vi.mocked(uiCallAs).mockClear());

  it("renders a board My Work doesn't know as loading, without calling the Server Function", async () => {
    expect(renderToString(createElement(Probe, { known: [] }))).toContain("loading");
    // Asking from a microtask queued while rendering made React's server stub throw outside the render.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(uiCallAs).not.toHaveBeenCalled();
  });

  it("renders the columns of a board My Work already has", () => {
    expect(renderToString(createElement(Probe, { known: [{ id: "b1", columns: [status] }] }))).toContain("c1");
    expect(uiCallAs).not.toHaveBeenCalled();
  });
});
