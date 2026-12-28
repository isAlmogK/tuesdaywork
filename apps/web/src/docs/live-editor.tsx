"use client";

import { Extension } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { PluginKey } from "@tiptap/pm/state";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps, useEditor } from "@tiptap/react";
import { exitSuggestion, Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { createContext, type MouseEvent, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { UiCaller } from "@/lib/call-context";
import type { Item, ItemLink } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import { placeBelow } from "./caret";
import { ItemChip } from "./item-chip";
import { docExtensions, ItemLinkNode, pickedItemLink } from "./live-markdown";

const PICKER_WIDTH = 288; // w-72
const OPTION_HEIGHT = 28;
const TOO_LONG = "This is too long to save. Remove some text.";

const LinksContext = createContext<Record<string, ItemLink | null>>({});

/** Clicking a link while editing doesn't follow it; Cmd/Ctrl-click still does. */
function guardClick(e: { metaKey: boolean; ctrlKey: boolean; preventDefault: () => void }) {
  if (!e.metaKey && !e.ctrlKey) e.preventDefault();
}

function ItemLinkView({ node }: ReactNodeViewProps) {
  const links = useContext(LinksContext);
  const id = node.attrs.id as string;
  return (
    <NodeViewWrapper as="span" onClickCapture={(e: MouseEvent) => guardClick(e)}>
      <ItemChip link={Object.hasOwn(links, id) ? links[id] : undefined} />
    </NodeViewWrapper>
  );
}

const ItemLinkChip = ItemLinkNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ItemLinkView, { as: "span" });
  },
});

const pickerKey = new PluginKey("itemPicker");

interface PickerOptions {
  call: UiCaller;
  render: () => {
    onStart: (p: SuggestionProps<Item, Item>) => void;
    onUpdate: (p: SuggestionProps<Item, Item>) => void;
    onExit: () => void;
    onKeyDown: (p: SuggestionKeyDownProps) => boolean;
  };
}

/** `@` + text searches items; picking one inserts an item link and a space. */
const ItemPicker = Extension.create<PickerOptions>({
  name: "itemPicker",
  addOptions() {
    return { call: uiCall, render: () => ({ onStart: () => {}, onUpdate: () => {}, onExit: () => {}, onKeyDown: () => false }) };
  },
  addProseMirrorPlugins() {
    const { call } = this.options;
    return [
      Suggestion<Item, Item>({
        editor: this.editor,
        pluginKey: pickerKey,
        char: "@",
        minQueryLength: 1,
        debounce: 150,
        items: async ({ query }) => {
          const res = await call("items.search", { query, limit: 8 });
          return res.ok ? res.data.items : [];
        },
        command: ({ editor, range, props: item }) => {
          editor.chain().focus().insertContentAt(range, [
            { type: "itemLink", attrs: pickedItemLink(item) },
            { type: "text", text: " " },
          ]).run();
        },
        render: this.options.render,
      }),
    ];
  },
});

interface Picker {
  items: Item[];
  active: number;
  top: number;
  left: number;
  pick: (item: Item) => void;
}

/**
 * The live doc body: type and see formatting, stored as markdown. `body` is read once, when it mounts (remount it
 * with a new key to load other markdown). Every change calls `onChange` with the new markdown, unless it's over
 * `maxLength`: then `onTooLong(true)`, and `onTooLong(false)` once it fits again. `call` is the team whose items `@` finds.
 */
export function LiveEditor({ body, links, maxLength, onChange, onTooLong, readOnly = false, call = uiCall, label = "Doc body" }: {
  body: string;
  links: Record<string, ItemLink | null>;
  maxLength: number;
  onChange: (body: string) => void;
  onTooLong?: (tooLong: boolean) => void;
  readOnly?: boolean;
  call?: UiCaller;
  label?: string;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const pickerRef = useRef<Picker | null>(null);
  const onChangeRef = useRef(onChange);
  const onTooLongRef = useRef(onTooLong);
  const last = useRef(body); // the markdown last sent, or loaded
  const tooLong = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
    onTooLongRef.current = onTooLong;
  }, [onChange, onTooLong]);

  function showPicker(next: Picker | null) {
    pickerRef.current = next;
    setPicker(next);
  }

  // Items from the suggestion, placed under the "@query" (kept while the next search loads).
  function update(p: SuggestionProps<Item, Item>) {
    const items = p.loading ? (pickerRef.current?.items ?? []) : p.items;
    const rect = p.clientRect?.();
    const box = pane.current;
    if (!items.length || !rect || !box) return showPicker(null);
    const paneRect = box.getBoundingClientRect();
    const at = placeBelow(
      { top: rect.top - paneRect.top, left: rect.left - paneRect.left, height: rect.height },
      { width: PICKER_WIDTH, height: items.length * OPTION_HEIGHT + 10 },
      { width: box.clientWidth, height: box.clientHeight },
    );
    const same = pickerRef.current?.items === items;
    showPicker({ items, active: same ? pickerRef.current!.active : 0, top: at.top + box.scrollTop, left: at.left, pick: p.command });
  }

  function keyDown({ event }: SuggestionKeyDownProps): boolean {
    const current = pickerRef.current;
    if (!current) return false;
    const { items, active } = current;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      showPicker({ ...current, active: next });
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      current.pick(items[active] ?? items[0]!);
      return true;
    }
    if (event.key === "Escape") {
      showPicker(null);
      return true;
    }
    return false;
  }

  const handlers = useRef({ update, keyDown, showPicker });
  handlers.current = { update, keyDown, showPicker };

  const [extensions] = useState(() => [
    ...docExtensions({ itemLink: ItemLinkChip }),
    Placeholder.configure({ placeholder: "Write here. Type @ to link an item." }),
    ItemPicker.configure({
      call,
      render: () => ({
        onStart: (p) => handlers.current.update(p),
        onUpdate: (p) => handlers.current.update(p),
        onExit: () => handlers.current.showPicker(null),
        onKeyDown: (p) => handlers.current.keyDown(p),
      }),
    }),
  ]);

  const editor = useEditor({
    extensions,
    content: body,
    contentType: "markdown",
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        class: "markdown min-h-64 outline-none",
      },
      handleDOMEvents: {
        click: (_view, event) => {
          if ((event.target as Element | null)?.closest?.("a")) guardClick(event);
          return false;
        },
      },
    },
    onUpdate: ({ editor: ed }) => {
      const md = ed.getMarkdown();
      if (md === last.current) return;
      last.current = md;
      if (md.length > maxLength) {
        if (!tooLong.current) toast.error(TOO_LONG);
        tooLong.current = true;
        onTooLongRef.current?.(true);
        return;
      }
      if (tooLong.current) onTooLongRef.current?.(false);
      tooLong.current = false;
      onChangeRef.current(md);
    },
    onBlur: ({ editor: ed }) => {
      if (pickerRef.current) exitSuggestion(ed.view, pickerKey);
    },
  }, []);
  useEffect(() => {
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  return (
    <div ref={pane} className="relative h-full min-h-0 overflow-y-auto">
      <LinksContext value={links}>
        <EditorContent editor={editor} className="mx-auto max-w-3xl px-4 py-4 sm:px-6" />
      </LinksContext>
      {picker ? (
        <ul
          role="listbox"
          aria-label="Link an item"
          className="absolute z-50 w-72 rounded-md border bg-popover p-1 shadow-md"
          style={{ top: picker.top, left: picker.left }}
        >
          {picker.items.map((m, i) => (
            <li
              key={m.id}
              role="option"
              aria-selected={i === picker.active}
              className={cn("cursor-pointer truncate rounded px-2 py-1 text-sm", i === picker.active && "bg-accent")}
              onMouseDown={(e) => {
                e.preventDefault();
                picker.pick(m);
              }}
            >
              {m.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
