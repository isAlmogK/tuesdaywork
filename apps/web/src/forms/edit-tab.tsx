"use client";

import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useBuilder } from "./builder-context";
import { FormCanvas } from "./form-canvas";
import { FORM_PAGE } from "./form-shell";
import { QuestionPanel } from "./question-panel";

/** lg and up: the panel sits on the right. Narrower: it opens as a sheet when a question is selected. */
function useWide(): boolean {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

export function EditTab() {
  const b = useBuilder();
  const wide = useWide();
  return (
    <div className="flex min-h-0 flex-1">
      <div className={`min-w-0 flex-1 overflow-y-auto ${FORM_PAGE}`} onClick={() => b.select(null)}>
        <FormCanvas />
      </div>
      {wide ? (
        <aside aria-label="Question settings" className="w-80 shrink-0 overflow-y-auto border-l bg-background p-4">
          <QuestionPanel />
        </aside>
      ) : (
        <Sheet open={b.selected !== null} onOpenChange={(open) => { if (!open) b.select(null); }}>
          <SheetContent side="right" aria-label="Question settings" className="w-full overflow-y-auto sm:max-w-sm">
            <SheetHeader><SheetTitle>Question settings</SheetTitle></SheetHeader>
            <div className="px-4 pb-4"><QuestionPanel /></div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
