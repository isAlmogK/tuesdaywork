import type { ReactNode } from "react";

export function AuthCard({ title, description, lead, children }: { title: string; description?: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-sm rounded-lg border bg-card p-6">
        <p className="mb-6 text-sm font-semibold tracking-tight">Tuesday</p>
        {lead}
        <h1 className="text-xl font-semibold text-balance">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
