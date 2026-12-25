"use client";

import { useRef, useState, type MouseEvent } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { resolveInlineEdit } from "./inline-edit-logic";

export function InlineInput({
  defaultValue = "", placeholder, ariaLabel, className, selectAll = false, submitUnchanged = false, onSubmit, onCancel,
}: {
  defaultValue?: string; placeholder?: string; ariaLabel?: string; className?: string; selectAll?: boolean;
  /** A suggested name (New goals' "Goals"): Enter keeps it instead of cancelling; leaving the field still cancels. */
  submitUnchanged?: boolean;
  onSubmit(value: string): void; onCancel(): void;
}) {
  const [draft, setDraft] = useState(defaultValue);
  const done = useRef(false);

  function finish(commit: boolean, enter = false) {
    if (done.current) return;
    done.current = true;
    const next = !commit ? null : submitUnchanged && enter ? draft.trim() || null : resolveInlineEdit(defaultValue, draft);
    if (next) onSubmit(next);
    else onCancel();
  }

  return (
    <Input
      autoFocus
      onFocus={selectAll ? (e) => e.currentTarget.select() : undefined}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      className={cn("h-7 px-2 py-0", className)}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          finish(true, true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}

export function InlineEdit({
  value, label, onSave, className, editOn = "doubleClick", editing: controlled, onEditingChange,
}: {
  value: string; label: string; onSave(value: string): void; className?: string;
  editOn?: "click" | "doubleClick"; editing?: boolean; onEditingChange?(editing: boolean): void;
}) {
  const [own, setOwn] = useState(false);
  const editing = controlled ?? own;
  const setEditing = (next: boolean) => {
    setOwn(next);
    onEditingChange?.(next);
  };

  if (editing) {
    return (
      <InlineInput
        defaultValue={value}
        ariaLabel={label}
        className={className}
        onSubmit={(next) => {
          setEditing(false);
          onSave(next);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  const start = (e: MouseEvent) => {
    e.stopPropagation();
    setEditing(true);
  };
  return (
    <span
      title={`${value} (${editOn === "click" ? "click" : "double-click"} to rename)`}
      className={cn("block min-w-0 cursor-text truncate", className)}
      onClick={editOn === "click" ? start : undefined}
      onDoubleClick={editOn === "doubleClick" ? start : undefined}
    >
      {value}
    </span>
  );
}
