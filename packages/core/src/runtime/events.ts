import type { TuesdayEvent } from "./types.ts";

export type Listener = (event: TuesdayEvent) => void | Promise<void>;
export interface EventBus { on(listener: Listener): () => void; emit(event: TuesdayEvent): Promise<void> }

export function createEventBus(): EventBus {
  const listeners = new Set<Listener>();
  return {
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async emit(event) {
      for (const listener of listeners) {
        try {
          await listener(event);
        } catch (err) {
          console.error(`[tuesday] event listener failed for ${event.type}`, err);
        }
      }
    },
  };
}
