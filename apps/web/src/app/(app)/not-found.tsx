import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-2 p-8 text-center">
      <h1 className="text-xl font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">This page doesn't exist, or it isn't shared with your team.</p>
      <Link href="/my-work" className="text-sm underline underline-offset-4">Go to My Work</Link>
    </div>
  );
}
