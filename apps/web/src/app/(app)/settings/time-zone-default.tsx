"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { uiCall } from "@/server/ui-call";

/** The first admin who opens Settings sets the team time zone to their browser's zone (until then it is UTC). */
export function TeamTimeZoneDefault() {
  const router = useRouter();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone) return;
    void uiCall("settings.setTimeZone", { timeZone }).then((res) => {
      if (res.ok) router.refresh();
    });
  }, [router]);
  return null;
}
