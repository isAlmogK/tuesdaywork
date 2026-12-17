import type { ReactNode } from "react";

/**
 * The surface a form card sits on (the public page, the builder's canvas, Design and Preview): a step below the card in
 * both themes. Light: a faint grey under the white card. Dark: the page navy under the lighter card (raised layers are lighter).
 */
export const FORM_PAGE = "bg-muted/40 dark:bg-background";
/** The card surface, for the builder's canvas cards too. */
export const FORM_CARD = "border bg-card text-card-foreground";

/** The form's card, about 640px wide. The header band sits flush with its top edge (overflow-hidden clips its corners). */
export function FormCard({ children }: { children: ReactNode }) {
  return <div className={`w-full max-w-[640px] space-y-6 overflow-hidden rounded-xl p-6 sm:p-8 ${FORM_CARD}`}>{children}</div>;
}

/** The public form's page, outside the app shell: the card and the footer. */
export function FormShell({ children }: { children: ReactNode }) {
  return (
    <main className={`flex min-h-dvh flex-col items-center px-4 py-10 ${FORM_PAGE}`}>
      <FormCard>{children}</FormCard>
      <footer className="mt-6 text-xs text-muted-foreground">Made with Tuesday</footer>
    </main>
  );
}
