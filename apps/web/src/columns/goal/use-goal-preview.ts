import type { GoalValue } from "@tuesday/core";
import { useEffect, useState } from "react";
import { useUiCall } from "@/lib/call-context";
import { buildGoal, goalErrors, previewDraft, type GoalDraft, type GoalErrors, type GoalPreview } from "./draft";

const WAIT_MS = 300;

/**
 * The draft's live numbers: goals.preview for previewDraft(draft), asked 300ms after the last change and only once
 * that draft is complete. `data` is null while it loads, while the draft is incomplete, and for the kinds that have
 * nothing to read. A refusal comes back as field errors, keyed as a save's are; an answer for an older draft is dropped.
 */
export function useGoalPreview(draft: GoalDraft | null): { data: GoalPreview | null; errors: GoalErrors } {
  const { call } = useUiCall();
  const asked = draft ? previewDraft(draft) : null;
  const built = asked ? buildGoal(asked) : null;
  const key = built?.ok ? JSON.stringify(built.value) : null;
  const [answer, setAnswer] = useState<{ key: string; data: GoalPreview | null; errors: GoalErrors } | null>(null);

  useEffect(() => {
    if (!key) return;
    const value = JSON.parse(key) as GoalValue;
    let live = true;
    const timer = setTimeout(() => {
      void call("goals.preview", { value }).then((res) => {
        if (!live) return;
        if (res.ok) return setAnswer({ key, data: res.data, errors: {} });
        let errors: GoalErrors = {};
        if (res.code === "invalid") errors = goalErrors(res, "value");
        else if (res.code === "not_found") {
          // A deleted board, group, item or column: say so under the board, where the person picks again.
          const e = goalErrors(res, "value");
          errors = { board: e.board ?? e.group ?? e.item ?? e.form };
        }
        setAnswer({ key, data: null, errors });
      });
    }, WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, call]);

  const current = answer && answer.key === key ? answer : null;
  return { data: current?.data ?? null, errors: current?.errors ?? {} };
}
