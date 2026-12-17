"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { type Choice, moveRecipient, type Recipients } from "./email-recipients";

const named = (choices: Choice[], address: string) => {
  const name = choices.find((c) => c.address === address)?.name;
  return name ? `${name} · ${address}` : address;
};

/**
 * To and Cc: the chosen addresses as chips, each with a remove button, and a menu of the addresses that can be chosen. An
 * address is in one of the two, so choosing it in Cc takes it out of To. With a single address to choose there is no Cc.
 */
export function RecipientFields({ choices, value, onChange }: { choices: Choice[]; value: Recipients; onChange: (next: Recipients) => void }) {
  return (
    <div className="space-y-1.5">
      <RecipientField label="To" field="to" choices={choices} value={value} onChange={onChange} />
      {choices.length > 1 || value.cc.length > 0 ? <RecipientField label="Cc" field="cc" choices={choices} value={value} onChange={onChange} /> : null}
    </div>
  );
}

function RecipientField({ label, field, choices, value, onChange }: {
  label: string; field: keyof Recipients; choices: Choice[]; value: Recipients; onChange: (next: Recipients) => void;
}) {
  const id = useId();
  const chosen = value[field];
  const group = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return (
    // Takes the focus when the button that had it goes away (a removed chip, or Add once everyone is chosen).
    <div ref={group} tabIndex={-1} role="group" aria-labelledby={id} className="flex items-start gap-2 outline-none">
      <span id={id} className="w-6 shrink-0 pt-1 text-xs text-muted-foreground pointer-coarse:pt-3.5">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {chosen.map((address) => (
          <span key={address} className="flex min-h-6 max-w-full items-center rounded-md border pl-2 text-xs pointer-coarse:min-h-11">
            <span className="min-w-0 break-all py-0.5">{named(choices, address)}</span>
            <button type="button" aria-label={`Remove ${address} from ${label}`} onClick={() => { onChange(moveRecipient(value, field, address)); group.current?.focus(); }}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11">
              <XIcon aria-hidden className="size-3" />
            </button>
          </span>
        ))}
        {open || choices.some((c) => !chosen.includes(c.address)) ? (
          <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="ghost" aria-label={`Add to ${label}`} className="text-muted-foreground pointer-coarse:h-11"><PlusIcon aria-hidden />Add</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-80 max-w-[min(28rem,calc(100vw-2rem))] overflow-y-auto"
              // Add is gone when everyone is chosen, and the focus falls back to the page or the panel: take it, unless something else was clicked.
              onCloseAutoFocus={() => { if (document.activeElement?.contains(group.current)) group.current?.focus(); }}>
              {choices.map((c) => (
                <DropdownMenuCheckboxItem key={c.address} checked={chosen.includes(c.address)} className="pointer-coarse:min-h-11"
                  onSelect={(e) => e.preventDefault()} // keep the menu open to choose several
                  onCheckedChange={() => onChange(moveRecipient(value, field, c.address))}>
                  <span className="min-w-0 break-all">{named(choices, c.address)}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}
