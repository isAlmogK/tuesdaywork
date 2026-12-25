"use client";

import { ZapIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { useBoardApi } from "@/board/board-context";
import { setBoardUrl } from "@/board/url-actions";
import { Button } from "@/components/ui/button";
import { AutomationsCenter } from "./automations-center";
import { centerPatch, readCenterUrl } from "./center-url";
import { boardShapeOf } from "./options";
import { enabledCount } from "./run-format";
import { useAutomations } from "./use-automations";

/**
 * The board header's Automate button, with the number of rules that are on. It opens the center through the URL.
 * `onlyWithRules` hides the button on a board without rules (a goals board: the rules are about items and columns,
 * not goals); a board that already has some keeps it.
 */
export function AutomateButton({ onlyWithRules = false }: { onlyWithRules?: boolean }) {
  const api = useBoardApi();
  const params = useSearchParams();
  const center = useMemo(() => readCenterUrl(params), [params]);
  const automations = useAutomations(api.board.id);
  const board = useMemo(
    () => boardShapeOf(api.board, api.members, { boards: automations.boards, forms: automations.forms, lookupSources: automations.lookupSources }),
    [api.board, api.members, automations.boards, automations.forms, automations.lookupSources],
  );
  const on = automations.rules ? enabledCount(automations.rules) : 0;
  return (
    <>
      {onlyWithRules && !automations.rules?.length ? null : (
        <Button size="sm" variant="ghost" aria-label={`Automate (${on} on)`} onClick={() => setBoardUrl(centerPatch("rules"), "push")}>
          <ZapIcon /> Automate
          {on > 0 ? <span className="rounded-sm bg-muted px-1.5 text-xs tabular-nums text-foreground">{on}</span> : null}
        </Button>
      )}
      {center ? <AutomationsCenter url={center} boardId={api.board.id} boardName={api.board.name} board={board} me={api.me} automations={automations} /> : null}
    </>
  );
}
