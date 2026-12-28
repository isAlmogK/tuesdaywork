"use client";

import type { FileKind } from "@tuesday/core/file-kind";
import { useMemo, useState, type ReactNode } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import type { FileInfo, ItemLink } from "@/lib/types";
import { usePhone } from "@/lib/use-phone";
import { parseCsv } from "./csv";
import { readable } from "./markdown-file";

/** The header row and the rows under it. */
const MAX_ROWS = 1001;

export interface FileText { text: string; truncated: boolean; editable: boolean; links: Record<string, ItemLink | null> }

export function Notice({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">{children}</div>;
}

const Cut = ({ children }: { children: ReactNode }) => <p className="shrink-0 border-t px-4 py-2 text-xs text-muted-foreground">{children}</p>;

function CsvTable({ text, truncated }: { text: string; truncated: boolean }) {
  const { header, rows, more } = useMemo(() => {
    const parsed = parseCsv(text, MAX_ROWS);
    // Cut at 1 MB, the last row may be half a row.
    const all = truncated && !parsed.more ? parsed.rows.slice(0, -1) : parsed.rows;
    return { header: all[0] ?? [], rows: all.slice(1), more: parsed.more || truncated };
  }, [text, truncated]);
  return (
    <>
      <div tabIndex={0} role="region" aria-label="Table" className="min-h-0 flex-1 overflow-auto outline-none">
        <table className="min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {header.map((cell, i) => (
                <th key={i} scope="col" className="sticky top-0 border-r border-b border-grid-line bg-muted px-3 py-1.5 text-left font-medium whitespace-nowrap last:border-r-0">{cell}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td key={i} className="border-r border-b border-grid-line px-3 py-1.5 align-top last:border-r-0">
                    <div className="max-w-96 min-w-max whitespace-pre-wrap [overflow-wrap:anywhere]">{cell}</div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more ? <Cut>Showing the first {rows.length.toLocaleString("en-US")} rows. Download the file to see the rest.</Cut> : null}
    </>
  );
}

function TextBody({ kind, stored }: { kind: FileKind; stored: FileText }) {
  if (kind === "csv") return <CsvTable text={stored.text} truncated={stored.truncated} />;
  return (
    <>
      <div tabIndex={0} role="region" aria-label="File content" className="min-h-0 flex-1 overflow-auto outline-none">
        {kind === "markdown"
          ? <Markdown source={readable(stored.text)} links={stored.links} className="mx-auto max-w-3xl px-4 py-6 sm:px-6" />
          : <pre className="px-4 py-4 font-mono text-sm whitespace-pre-wrap [overflow-wrap:anywhere] sm:px-6">{stored.text}</pre>}
      </div>
      {stored.truncated ? <Cut>Showing the first 1 MB. Download the file to see the rest.</Cut> : null}
    </>
  );
}

export function FileBody({ file, kind, stored, otherTeam }: { file: FileInfo; kind: FileKind; stored: FileText | null; otherTeam: string | null }) {
  const phone = usePhone();
  const [broken, setBroken] = useState(false);
  if (stored) return <TextBody kind={kind} stored={stored} />;
  // The bytes come from the active team's address (/api/files), which doesn't know another team's file.
  if (otherTeam) return <Notice>Switch to {otherTeam} to see this file.</Notice>;
  const inline = `${file.downloadPath}?inline=1`;
  if (kind === "image" && !broken) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/50 p-4">
        <img src={inline} alt={file.name} onError={() => setBroken(true)} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }
  if (kind === "pdf") {
    // Phone browsers show only a PDF's first page inside another page, or nothing.
    if (phone || navigator.pdfViewerEnabled === false) {
      return <Notice><Button asChild><a href={inline} target="_blank" rel="noreferrer">Open PDF</a></Button></Notice>;
    }
    return <iframe src={inline} title={file.name} className="min-h-0 w-full flex-1 border-0" />;
  }
  return (
    <Notice>
      <p>No preview for this file.</p>
      <Button asChild variant="outline"><a href={file.downloadPath}>Download</a></Button>
    </Notice>
  );
}
