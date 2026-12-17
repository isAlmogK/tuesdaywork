import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import type { Rival } from "./compare";
import { h3Class } from "./section";

const cell = "block py-1 align-top md:table-cell md:py-4 md:pr-6";
const tag = "block text-[0.8125rem] text-muted-foreground md:hidden";

/**
 * Tuesday and one rival, row by row. Each rival fact ends in a link to the page it came from. From md it's a
 * three-column table; below md each row stacks into a block with the column names inline. Plain text, no icons. The
 * source link keeps the line's height and gets its 44px target from a transparent ::after.
 */
export function CompareTable({ rival }: { rival: Rival }) {
  return (
    <table className="block w-full border-collapse text-left md:table">
      <caption className={cn(h3Class, "mb-4 block text-left md:table-caption")}>
        Tuesday and {rival.name}
      </caption>
      <thead className="hidden md:table-header-group">
        <tr className="border-b text-[0.8125rem] text-muted-foreground">
          <th scope="col" className="w-[22%] pb-3 font-medium">Feature</th>
          <th scope="col" className="w-[36%] pb-3 font-medium">Tuesday</th>
          <th scope="col" className="pb-3 font-medium">{rival.name}</th>
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {rival.rows.map((row) => (
          <tr key={row.label} className="block border-t py-4 first:border-t-0 md:table-row md:py-0 md:first:border-t">
            <th scope="row" className={cn(cell, "pb-2 text-base font-semibold")}>{row.label}</th>
            <td className={cn(cell, "text-base tabular-nums")}>
              <span className={tag}>Tuesday</span>
              {row.tuesday}
            </td>
            <td className={cn(cell, "text-base tabular-nums")}>
              <span className={tag}>{rival.name}</span>
              {row.them}{" "}
              <a
                href={row.source} {...newTab(row.source)} aria-label={`source for ${row.label}`}
                className="relative rounded-sm text-[0.8125rem] whitespace-nowrap text-muted-foreground underline underline-offset-4 outline-none after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                source
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
