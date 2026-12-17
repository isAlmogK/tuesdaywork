/** A demo is a starting state and steps at fixed times (ms from the start). Pure, so each demo's story is unit-tested. */
export interface Step<S> { at: number; apply: (s: S) => S }

export function stateAt<S>(initial: S, steps: readonly Step<S>[], ms: number): S {
  return steps.filter((s) => s.at <= ms).reduce((acc, s) => s.apply(acc), initial);
}

export const finalState = <S,>(initial: S, steps: readonly Step<S>[]): S => stateAt(initial, steps, Number.POSITIVE_INFINITY);

export const lengthOf = (steps: readonly { at: number }[]): number => steps.reduce((m, s) => Math.max(m, s.at), 0);
