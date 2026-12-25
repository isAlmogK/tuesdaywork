"use client";

import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ItemLink } from "@/lib/types";
import type { Draft } from "./autosave";
import { uiCall } from "@/server/ui-call";
import { docMarkdown, fileBase } from "./export";
import { withAllLinks } from "./links";

/**
 * The doc's Export menu. Markdown is made here from what is on screen. PDF opens the doc's print page, where the
 * browser saves it as a PDF; that page reads the saved doc, so `flush` saves first and says whether it did.
 */
export function ExportMenu({ docId, links, draft, flush }: {
  docId: string; links: Record<string, ItemLink | null>; draft(): Draft; flush(): Promise<boolean>;
}) {
  async function markdown() {
    const { title, body } = draft();
    let all = links;
    try {
      all = await withAllLinks(body, links, async (itemIds) => {
        const res = await uiCall("docs.links", { itemIds });
        if (!res.ok) throw new Error(res.message);
        return res.data.links;
      });
    } catch {
      return void toast.error("Couldn't look up the items this doc links to. Try again.");
    }
    const url = URL.createObjectURL(new Blob([docMarkdown({ title, body, links: all, origin: window.location.origin })], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileBase(title)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function pdf() {
    // Opened before the save, while the browser still counts it as the click's.
    const tab = window.open("", "_blank");
    if (!tab) return void toast.error("Your browser blocked the new tab. Allow pop-ups for this site and try again.");
    if (!(await flush())) {
      tab.close();
      return void toast.error("This doc isn't saved yet, so there is no PDF. Try again once it says Saved.");
    }
    tab.location.href = `/docs/${docId}/print`;
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="pointer-coarse:h-11"><DownloadIcon /> Export</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void markdown()}>Markdown (.md)</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void pdf()}>PDF</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
