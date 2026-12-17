// Next calls register() once when the server starts. The Node.js check comes first so the edge bundle never loads
// the worker (or the database it reaches through lib/core).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { shouldStartWorker, startWorker } = await import("./server/worker");
  if (shouldStartWorker(process.env)) await startWorker();
}
