"use client";

import { CheckIcon, PaperclipIcon, StarIcon, UploadIcon, XIcon } from "lucide-react";
import { useRef, useState, type ComponentProps, type DragEvent } from "react";
import { cn } from "@/lib/utils";

// Form controls drawn in the form's accent (accent.ts sets --form-accent and --form-accent-on on the form). Each keeps a
// real input underneath, so the submission's FormData reads them as before (render.ts parseSubmission).

/** The accent focus ring, for text inputs and the select's trigger. Written out in full for Tailwind. */
export const ACCENT_FOCUS =
  "focus-visible:border-[var(--form-accent,var(--ring))] focus-visible:ring-[color-mix(in_oklab,var(--form-accent,var(--ring))_35%,transparent)]";

/** A bordered row that holds a checkbox and its text; the border takes the accent once checked. */
export const OPTION_ROW =
  "flex cursor-pointer items-center gap-2.5 rounded-md border border-input px-3 py-2 text-sm transition-colors hover:bg-muted/50 " +
  "pointer-coarse:min-h-11 has-[:checked]:border-[var(--form-accent,var(--primary))] " +
  "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-[color-mix(in_oklab,var(--form-accent,var(--ring))_35%,transparent)]";

/** A native checkbox drawn as a rounded box that fills with the accent and shows a check. */
export function CheckMark(props: Omit<ComponentProps<"input">, "type" | "className">) {
  return (
    <span className="relative flex size-4 shrink-0">
      <input
        type="checkbox"
        className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-input bg-background outline-none transition-colors checked:border-[var(--form-accent,var(--primary))] checked:bg-[var(--form-accent,var(--primary))] dark:bg-input/30"
        {...props}
      />
      <CheckIcon aria-hidden strokeWidth={3} className="pointer-events-none absolute inset-0 m-auto hidden size-3 text-[var(--form-accent-on,var(--primary-foreground))] peer-checked:block" />
    </span>
  );
}

/** A rating as a row of stars: one radio per star, filled up to the one hovered or picked. */
export function RatingStars({ name, max, labelledBy, describedBy, invalid }: {
  name: string; max: number; labelledBy: string; describedBy?: string; invalid?: boolean;
}) {
  const [picked, setPicked] = useState(0);
  const [hover, setHover] = useState(0);
  const shown = hover || picked;
  return (
    <div className="flex items-center gap-2">
      <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} aria-invalid={invalid || undefined}
        className="flex" onPointerLeave={() => setHover(0)}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <label key={n} className="flex size-9 cursor-pointer items-center justify-center rounded-md pointer-coarse:size-11 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-[color-mix(in_oklab,var(--form-accent,var(--ring))_35%,transparent)]"
            onPointerEnter={() => setHover(n)}>
            <input type="radio" name={name} value={String(n)} checked={picked === n} onChange={() => setPicked(n)} className="sr-only" aria-label={`${n} of ${max}`} />
            <StarIcon aria-hidden className={cn("size-6 transition-colors",
              n <= shown ? "fill-[var(--form-accent,var(--primary))] text-[var(--form-accent,var(--primary))]" : "text-muted-foreground/50")} />
          </label>
        ))}
      </div>
      {picked ? (
        <button type="button" onClick={() => setPicked(0)} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground pointer-coarse:min-h-11">
          Clear
        </button>
      ) : null}
    </div>
  );
}

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** A files question: a drop zone over a hidden file input, listing the picked files with a remove button on each. */
export function FileDrop({ id, name, describedBy, invalid, required }: {
  id: string; name: string; describedBy?: string; invalid?: boolean; required?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  // The input holds the files the form sends; picking, dropping and removing all rewrite its list.
  function keep(next: File[]) {
    if (!input.current) return;
    const list = new DataTransfer();
    for (const f of next) list.items.add(f);
    input.current.files = list.files;
    setFiles(next);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    keep([...files, ...Array.from(e.dataTransfer.files)]);
  }
  return (
    <div className="space-y-2">
      <label
        htmlFor={id}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-input px-4 py-5 text-center text-sm transition-colors hover:bg-muted/50",
          "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-[color-mix(in_oklab,var(--form-accent,var(--ring))_35%,transparent)]",
          over && "border-[var(--form-accent,var(--primary))] bg-muted/50",
          invalid && "border-destructive",
        )}
      >
        <UploadIcon aria-hidden className="size-5 text-muted-foreground" />
        <span>Drop files here or <span className="font-medium text-[var(--form-accent,var(--primary))] underline underline-offset-4">browse</span></span>
        <input
          ref={input} id={id} name={name} type="file" multiple className="sr-only"
          aria-describedby={describedBy} aria-invalid={invalid || undefined} aria-required={required || undefined}
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            keep([...files, ...picked]);
          }}
        />
      </label>
      {files.length ? (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-sm">
              <PaperclipIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{size(f.size)}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => keep(files.filter((_, j) => j !== i))}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11">
                <XIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
