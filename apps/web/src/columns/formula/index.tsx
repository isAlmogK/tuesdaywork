"use client";

import { ComputedCell, computedSort } from "../shared/computed-cell";
import type { ColumnUi } from "../types";

// Formula: read-only, worked out from the item's other columns. See @tuesday/core/computed.
export const formula: ColumnUi<null> = { Cell: ComputedCell, sortValue: computedSort };
