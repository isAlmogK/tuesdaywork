/** The frame a page shows while its data loads: a title bar and hairline rows. No shimmer and no fade (DESIGN.md). */
export function PageSkeleton({ rows = 8, wide = false }: { rows?: number; wide?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className={wide ? "h-full px-4 py-6 md:px-8" : "mx-auto h-full max-w-3xl px-4 py-8 sm:px-6"}>
      <div className="h-7 w-40 rounded-sm bg-muted" />
      <div className="mt-4 h-9 border-y border-grid-line bg-header-bg" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-4 border-b border-grid-line px-2">
          <div className="h-3 rounded-sm bg-muted" style={{ width: `${30 + ((i * 17) % 35)}%` }} />
          <div className="ml-auto h-3 w-16 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
