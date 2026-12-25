import type { ColumnType } from "@tuesday/core";
import { checkbox } from "./checkbox";
import { created } from "./created";
import { date } from "./date";
import { doc } from "./doc";
import { dropdown } from "./dropdown";
import { email } from "./email";
import { files } from "./files";
import { formula } from "./formula";
import { goal } from "./goal";
import { itemId } from "./item_id";
import { lastUpdated } from "./last_updated";
import { link } from "./link";
import { location } from "./location";
import { longText } from "./long_text";
import { isKnownColumnType } from "./meta";
import { numbers } from "./numbers";
import { people } from "./people";
import { phone } from "./phone";
import { priority } from "./priority";
import { progress } from "./progress";
import { rating } from "./rating";
import { rollup } from "./rollup";
import { status } from "./status";
import { tags } from "./tags";
import { text } from "./text";
import { timeline } from "./timeline";
import type { ColumnUi } from "./types";

// Record<ColumnType, …> makes the compiler reject a missing type when core adds one.
// `any` because each entry has its own value type.
export const columnUi: Record<ColumnType, ColumnUi<any>> = {
  status, priority, dropdown, tags, text, long_text: longText, link, email, phone,
  numbers, rating, progress, date, timeline, people, checkbox, item_id: itemId, files, doc, location,
  rollup, formula, created, last_updated: lastUpdated, goal,
};

export function uiFor(type: string): ColumnUi<any> | undefined {
  return isKnownColumnType(type) ? columnUi[type] : undefined;
}
