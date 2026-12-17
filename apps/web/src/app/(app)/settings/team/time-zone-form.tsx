"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { zoneList } from "@/lib/time-zones";
import { uiCall } from "@/server/ui-call";

export function TimeZoneForm({ initial }: { initial: string }) {
  const [zone, setZone] = useState(initial);
  // Built after mount so server and client lists can't mismatch.
  const [supported, setSupported] = useState<string[]>([]);
  useEffect(() => {
    setSupported(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []);
  }, []);
  async function save(timeZone: string) {
    const res = await uiCall("settings.setTimeZone", { timeZone });
    if (!res.ok) return void toast.error(res.message);
    setZone(res.data.effective);
    toast.success("Saved");
  }
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">Team time zone</span>
      <Select value={zone} onValueChange={(v) => void save(v)}>
        <SelectTrigger aria-label="Team time zone" className="h-9 w-full max-w-sm"><SelectValue /></SelectTrigger>
        <SelectContent>{zoneList(zone, supported).map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}</SelectContent>
      </Select>
      <span className="block text-muted-foreground">Automation schedules and date triggers run in this zone.</span>
    </label>
  );
}
