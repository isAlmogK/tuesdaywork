"use client";

import type { TeamBoardShape } from "@tuesday/core/automation-text";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { Automation } from "@/lib/types";
import { uiCall } from "@/server/ui-call";

export interface AutomationsApi {
  rules: Automation[] | null;
  /** The last load's error, while no rules are loaded. */
  error: string | null;
  /** The team's boards and this board's forms, for cross-board and form blanks. Undefined until loaded. */
  boards: TeamBoardShape[] | undefined;
  forms: { id: string; title: string }[] | undefined;
  /** False: send_email runs fail until SMTP is set up on this server. */
  emailEnabled: boolean;
  /** The team's sender lookups, for the email trigger's lookup blank. Undefined until loaded. */
  lookupSources: { id: string; name: string; kind: string; status: string }[] | undefined;
  /** False: no active mailbox feeds this board, so an email rule would never start. */
  mailboxConnected: boolean;
  reload(): Promise<void>;
  setEnabled(automationId: string, enabled: boolean): Promise<void>;
  remove(automationId: string): Promise<void>;
}

export function useAutomations(boardId: string): AutomationsApi {
  const [rules, setRules] = useState<Automation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extras, setExtras] = useState<{
    boards: TeamBoardShape[]; forms: { id: string; title: string }[]; emailEnabled: boolean;
    lookupSources: { id: string; name: string; kind: string; status: string }[]; mailboxConnected: boolean;
  } | null>(null);
  const reload = useCallback(async () => {
    const res = await uiCall("automations.list", { boardId });
    if (!res.ok) {
      setError(res.message);
      return void toast.error(res.message);
    }
    setError(null);
    setRules(res.data.automations);
    setExtras({ boards: res.data.boards, forms: res.data.forms, emailEnabled: res.data.emailEnabled, lookupSources: res.data.lookupSources, mailboxConnected: res.data.mailboxConnected });
  }, [boardId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const setEnabled = useCallback(async (automationId: string, enabled: boolean) => {
    setRules((current) => current?.map((r) => (r.id === automationId ? { ...r, enabled } : r)) ?? current);
    const res = await uiCall("automations.setEnabled", { automationId, enabled });
    if (!res.ok) toast.error(res.message);
    await reload();
  }, [reload]);
  const remove = useCallback(async (automationId: string) => {
    const res = await uiCall("automations.delete", { automationId });
    if (!res.ok) return void toast.error(res.message);
    toast.success("Rule deleted");
    await reload();
  }, [reload]);
  return {
    rules, error, boards: extras?.boards, forms: extras?.forms, emailEnabled: extras?.emailEnabled ?? true,
    lookupSources: extras?.lookupSources, mailboxConnected: extras?.mailboxConnected ?? true, reload, setEnabled, remove,
  };
}
