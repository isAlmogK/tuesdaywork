import type { ActionInfo } from "@tuesday/core";

export type { ActionInfo };

export interface Progress { progress: number; total?: number; message?: string }

export interface ExecuteOptions {
  /** Report progress for long actions. Sent to the client only when it asked for progress. */
  onProgress?: (progress: Progress) => Promise<void>;
  signal?: AbortSignal;
}

/** Runs one action and returns its output, or throws TuesdayError. In-process it wraps runAction; in the CLI it calls REST. */
export type Execute = (name: string, input: unknown, opts?: ExecuteOptions) => Promise<unknown>;
