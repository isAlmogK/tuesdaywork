"use client";

import { UploadIcon } from "lucide-react";
import { useId, useState, type DragEvent, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/** Calls onFiles with files dropped on it, and outlines itself while files are dragged over. */
export function DropZone({ onFiles, children, className }: { onFiles(files: File[]): void; children: ReactNode; className?: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn(className, over && "outline-2 -outline-offset-4 outline-dashed outline-primary")}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {children}
    </div>
  );
}

/** A button-looking label for a hidden file input, so the input is named by `label` (getByLabel finds it). */
export function UploadButton({ label, onFiles, accept, multiple = true }: { label: string; onFiles(files: File[]): void; accept?: string; multiple?: boolean }) {
  const id = useId();
  return (
    <span className="inline-flex">
      <input
        id={id}
        type="file"
        multiple={multiple}
        accept={accept}
        className="peer sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <label htmlFor={id} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring")}>
        <UploadIcon />
        {label}
      </label>
    </span>
  );
}
