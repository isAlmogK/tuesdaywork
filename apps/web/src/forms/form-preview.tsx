"use client";

import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useBuilder } from "./builder-context";
import { previewForm } from "./draft";
import { FORM_PAGE, FormCard } from "./form-shell";
import { PublicFormView } from "./public-form";

const WIDTHS = [
  { value: "desktop", label: "Desktop", Icon: MonitorIcon },
  { value: "mobile", label: "Mobile", Icon: SmartphoneIcon },
] as const;

/** The draft as respondents see it, at desktop or phone width. Submitting runs the browser checks only. */
export function FormPreview({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const b = useBuilder();
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Preview</DialogTitle>
          <DialogDescription>Preview doesn't send answers.</DialogDescription>
        </DialogHeader>
        <Tabs value={width} onValueChange={(v) => setWidth(v as "desktop" | "mobile")} className="gap-0">
          <TabsList aria-label="Preview width" className="w-full justify-start border-b">
            {WIDTHS.map(({ value, label, Icon }) => <TabsTrigger key={value} value={value}><Icon /> {label}</TabsTrigger>)}
          </TabsList>
          {WIDTHS.map(({ value }) => (
            <TabsContent key={value} value={value} className={cn("mt-4 flex justify-center rounded-lg p-4", FORM_PAGE)}>
              <div className={cn("flex justify-center", value === "mobile" ? "w-[375px] max-w-full" : "w-full")}>
                <FormCard>
                  {/* A fresh key per opening starts the preview empty. */}
                  <PublicFormView key={open ? "open" : "closed"} form={previewForm(b.content, b.columns)} started="" turnstileSiteKey={null} preview={b.content.afterSubmit} idPrefix={`preview-${value}`} />
                </FormCard>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
