"use client";

import { ComputedCell, computedSort } from "../shared/computed-cell";
import type { ColumnUi } from "../types";

// Rollup: read-only, one subitem column summed up (or spanned, counted...) per item. See @tuesday/core/computed.
export const rollup: ColumnUi<null> = { Cell: ComputedCell, sortValue: computedSort };
