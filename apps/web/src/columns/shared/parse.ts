export type Parsed<V> = { ok: true; value: V | null } | { ok: false; error: string };

export const ok = <V>(value: V | null): Parsed<V> => ({ ok: true, value });
export const fail = <V>(error: string): Parsed<V> => ({ ok: false, error });
