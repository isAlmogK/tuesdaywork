"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <h2 className="text-xl font-semibold">Something went wrong</h2>
      <p className="text-sm text-muted-foreground">Try again. If it keeps happening, reload the page.</p>
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}
