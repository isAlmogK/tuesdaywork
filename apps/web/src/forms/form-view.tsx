"use client";

import { PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useBoardUrl } from "@/board/url-actions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { FormBuilderContext, type FormTab } from "./builder-context";
import { DesignTab } from "./design-tab";
import { EditTab } from "./edit-tab";
import { FormPreview } from "./form-preview";
import { FormTopBar, PUBLISHED_TOAST } from "./form-top-bar";
import { SettingsTab } from "./settings-tab";
import { useFormBuilder } from "./use-form-builder";

/** The board's Form tab (?view=form&form=<id>): fills the board area below the board header. */
export function FormView() {
  const url = useBoardUrl();
  const { forms, create, api } = useFormBuilder(url.form);
  const [tab, setTab] = useState<FormTab>("edit");
  const [preview, setPreview] = useState(false);
  // The "Form published" message belongs to the tab it appeared on: it goes on a tab change and when the view closes.
  const changeTab = (next: FormTab) => {
    if (next !== tab) toast.dismiss(PUBLISHED_TOAST);
    setTab(next);
  };
  useEffect(() => () => void toast.dismiss(PUBLISHED_TOAST), []);
  if (forms !== null && forms.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-sm space-y-3 text-center">
          <h2 className="text-lg font-semibold">Collect answers into this board</h2>
          <p className="text-sm text-muted-foreground">Share a form. Each answer becomes an item on this board.</p>
          <Button onClick={() => void create()}><PlusIcon /> New form</Button>
        </div>
      </div>
    );
  }
  if (!api) return <p className="p-6 text-sm text-muted-foreground">Loading forms…</p>;
  return (
    <FormBuilderContext.Provider value={api}>
      <Tabs value={tab} onValueChange={(v) => changeTab(v as FormTab)} className="flex min-h-0 flex-1 flex-col gap-0">
        <FormTopBar onTab={changeTab} onPreview={() => setPreview(true)} />
        <TabsContent value="edit" className="flex min-h-0 flex-1"><EditTab /></TabsContent>
        <TabsContent value="design" className="flex min-h-0 flex-1"><DesignTab /></TabsContent>
        <TabsContent value="settings" className="flex min-h-0 flex-1"><SettingsTab /></TabsContent>
      </Tabs>
      <FormPreview open={preview} onOpenChange={setPreview} />
    </FormBuilderContext.Provider>
  );
}
