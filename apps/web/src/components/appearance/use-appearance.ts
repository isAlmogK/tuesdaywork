"use client";

import type { AppearanceColor, AppearanceIcon } from "@tuesday/core/appearance";
import { useEffect, useState } from "react";

export type AppearancePatch = { icon?: AppearanceIcon; color?: AppearanceColor };
interface Look { icon: string; color: string }

/** Shows a change at once and puts the old look back if saving fails. Follows the props after a refresh. */
export function useAppearance(current: Look, save: (patch: AppearancePatch) => Promise<boolean>): [Look, (patch: AppearancePatch) => void] {
  const [look, setLook] = useState<Look>({ icon: current.icon, color: current.color });
  useEffect(() => {
    setLook({ icon: current.icon, color: current.color });
  }, [current.icon, current.color]);
  function change(patch: AppearancePatch) {
    const before = look;
    setLook({ ...look, ...patch });
    void save(patch).then((ok) => {
      if (!ok) setLook(before);
    });
  }
  return [look, change];
}
