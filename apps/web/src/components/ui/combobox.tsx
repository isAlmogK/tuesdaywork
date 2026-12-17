"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"
import { cn } from "cn"

import { solidColor } from "@/columns/shared/label-colors"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

// A searchable, grouped picker on shadcn's Popover and Command (cmdk). The trigger is an inline button the caller
// styles; the list is a menu-like layer with 32px rows, group headings and a check on the chosen row.

export interface ComboboxOption { value: string; label: string; group?: string; color?: string }

/** At this many options the list gets a search field (always when `custom` is set). */
const SEARCH_AT = 8

// cmdk identifies rows by their value and searches it, so a row's value is its label: search matches what people read.
// A repeated label gets an invisible suffix so the two rows stay distinct.
function keyed(options: ComboboxOption[]) {
  const seen = new Set<string>()
  return options.map((option, i) => {
    const key = seen.has(option.label) ? `${option.label}\u2063${i}` : option.label
    seen.add(option.label)
    return { option, key }
  })
}

function grouped(rows: ReturnType<typeof keyed>) {
  const groups: { heading: string | undefined; rows: typeof rows }[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && last.heading === row.option.group) last.rows.push(row)
    else groups.push({ heading: row.option.group, rows: [row] })
  }
  return groups
}

export function Combobox({
  label, value, options, placeholder, onChange, disabled, invalid, custom, searchPlaceholder = "Search…", triggerClassName,
}: {
  /** The trigger's aria-label. */
  label: string
  /** "" is empty, unless an option has the value "". */
  value: string
  options: ComboboxOption[]
  /** Shown while empty. */
  placeholder: string
  onChange(value: string): void
  disabled?: boolean
  invalid?: boolean
  /** Typed entry: a valid query becomes the first row, labelled `label(query)`. */
  custom?: { label(query: string): string; valid(query: string): boolean }
  searchPlaceholder?: string
  /** The trigger's look; the blank passes its underline classes. */
  triggerClassName?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const commandRef = React.useRef<HTMLDivElement>(null)

  const chosen = options.find((o) => o.value === value)
  // A value that isn't an option is a typed entry (an email address): it shows as itself.
  const typedValue = !chosen && value !== "" ? value : null
  const rows = keyed(options)
  const groups = grouped(rows)
  const headed = groups.length > 1
  const searchable = custom !== undefined || options.length >= SEARCH_AT
  const typed = query.trim()
  const offer = custom && typed && typed !== typedValue && custom.valid(typed) && !options.some((o) => o.label === typed) ? typed : null

  const setOpenAndReset = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery("")
  }
  const pick = (next: string) => {
    onChange(next)
    setOpenAndReset(false)
  }

  const row = (key: string, text: string, selected: boolean, onSelect: () => void, color?: string, forceMount?: boolean) => (
    <CommandItem
      key={key} value={key} forceMount={forceMount} data-checked={selected} onSelect={onSelect}
      className="h-8 gap-2 rounded-sm py-0 text-sm"
    >
      {color ? <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: solidColor(color) }} /> : null}
      <span className="min-w-0 truncate">{text}</span>
    </CommandItem>
  )

  const shown = chosen ? chosen.label : typedValue ?? placeholder

  return (
    <Popover open={open} onOpenChange={setOpenAndReset} modal>
      <PopoverTrigger asChild>
        <button
          type="button" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-label={`${label}: ${shown}`}
          aria-invalid={invalid ? true : undefined} disabled={disabled}
          className={cn("inline-flex max-w-full min-w-0 cursor-pointer items-baseline gap-1 text-left disabled:cursor-not-allowed", triggerClassName)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open) {
              e.preventDefault()
              setOpen(true)
            }
          }}
        >
          <span className="min-w-0 truncate">{shown}</span>
          <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto max-w-[min(22rem,calc(100vw-2rem))] min-w-64 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          // Without a search field, focus the list itself so the arrow keys and Enter work at once.
          if (!searchable) {
            e.preventDefault()
            commandRef.current?.focus()
          }
        }}
      >
        <Command ref={commandRef} tabIndex={-1} loop defaultValue={chosen ? rows.find((r) => r.option === chosen)?.key : undefined} className="outline-none">
          {searchable ? <CommandInput placeholder={searchPlaceholder} value={query} onValueChange={setQuery} /> : null}
          <CommandList className="max-h-80">
            {offer || typedValue ? (
              <>
                <CommandGroup forceMount={offer ? true : undefined}>
                  {offer && custom ? row(`\u2063custom:${offer}`, custom.label(offer), false, () => pick(offer), undefined, true) : null}
                  {typedValue ? row(typedValue, typedValue, true, () => pick(typedValue)) : null}
                </CommandGroup>
                <CommandSeparator />
              </>
            ) : null}
            {offer ? null : <CommandEmpty className="py-3 text-muted-foreground">No matches.</CommandEmpty>}
            {groups.map((group, i) => (
              <React.Fragment key={group.heading ?? `group-${i}`}>
                {i > 0 && headed ? <CommandSeparator /> : null}
                <CommandGroup heading={headed ? group.heading : undefined}>
                  {group.rows.map(({ option, key }) => row(key, option.label, option.value === value, () => pick(option.value), option.color))}
                </CommandGroup>
              </React.Fragment>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
