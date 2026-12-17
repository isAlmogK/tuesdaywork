"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { uiCall } from "@/server/ui-call";

const SELECT = "h-9 w-full max-w-sm";
// Radix Select has no empty value: "None" for the default board is this one.
const NONE = "__none";

export function PrefsForm({ initial, boards }: { initial: { timeZone: string | null; defaultBoardId: string | null }; boards: { id: string; name: string }[] }) {
  const [prefs, setPrefs] = useState(initial);
  const current = prefs.timeZone ?? "UTC";
  // Built after mount so server and client lists can't mismatch. The list omits UTC and aliases, so add them.
  const [supported, setSupported] = useState<string[]>([]);
  useEffect(() => {
    setSupported(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []);
  }, []);
  const zones = [...new Set(["UTC", current, ...supported])];
  async function save(patch: { timeZone?: string | null; defaultBoardId?: string | null }) {
    const res = await uiCall("prefs.update", patch);
    if (!res.ok) return void toast.error(res.message);
    setPrefs(res.data);
    toast.success("Saved");
  }
  return (
    <div className="space-y-4">
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Time zone</span>
        <Select value={current} onValueChange={(v) => void save({ timeZone: v })}>
          <SelectTrigger aria-label="Time zone" className={SELECT}><SelectValue /></SelectTrigger>
          <SelectContent>{zones.map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}</SelectContent>
        </Select>
        <span className="block text-muted-foreground">My Work's days, snoozes and Plan my day follow this zone.</span>
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Default board for quick add</span>
        <Select value={prefs.defaultBoardId ?? NONE} onValueChange={(v) => void save({ defaultBoardId: v === NONE ? null : v })}>
          <SelectTrigger aria-label="Default board" className={SELECT}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None</SelectItem>
            {boards.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </label>
    </div>
  );
}
