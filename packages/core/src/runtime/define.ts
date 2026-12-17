import type { z } from "zod";
import type { ActionDef } from "./types.ts";

export function defineAction<const N extends string, I extends z.ZodType, O extends z.ZodType>(
  def: ActionDef<I, O> & { name: N },
): ActionDef<I, O> & { name: N } {
  return def;
}
