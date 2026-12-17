"use client";

import { createContext, useContext, type ComponentProps } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ItemChip } from "@/docs/item-chip";
import { itemIdFromHref, linkBareItemRefs, urlTransform } from "@/docs/item-links";
import type { ItemLink } from "@/lib/types";
import { cn } from "@/lib/utils";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;
const isWeb = (url: string) => /^https?:/i.test(url);

const LinksContext = createContext<Record<string, ItemLink | null>>({});

function Anchor({ node: _node, href, children, ...rest }: ComponentProps<"a"> & ExtraProps) {
  const links = useContext(LinksContext);
  const itemId = itemIdFromHref(href);
  if (itemId) return <ItemChip link={Object.hasOwn(links, itemId) ? links[itemId] : undefined} />;
  if (!href) return <>{children}</>; // urlTransform emptied an unsafe URL
  return <a {...rest} href={href} {...(isWeb(href) ? NEW_TAB : {})}>{children}</a>;
}

/** Images aren't loaded from other sites: they show as a link to the image, or as their alt text. */
function Image({ src, alt }: ComponentProps<"img"> & ExtraProps) {
  const href = typeof src === "string" ? src : "";
  if (!isWeb(href)) return <>{alt}</>;
  return <a href={href} {...NEW_TAB}>{alt || href}</a>;
}

const components: Components = { a: Anchor, img: Image };

type MdNode = { type: string; value?: string; children?: MdNode[] };

function splitBreaks(node: MdNode) {
  if (!node.children) return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== "text" || !child.value?.includes("\n")) {
      splitBreaks(child);
      return [child];
    }
    return child.value.split(/\r?\n/).flatMap((part, i) => [
      ...(i > 0 ? [{ type: "break" }] : []),
      ...(part ? [{ type: "text", value: part }] : []),
    ]);
  });
}

/** A remark plugin: a single line break inside a paragraph stays a line break, as typed (comments, not docs). */
export const softBreaks = () => (tree: MdNode) => splitBreaks(tree);

/**
 * The app's one markdown renderer: GitHub-flavoured markdown, no raw HTML. tuesday://item links are item chips.
 * With breaks, single line breaks show as typed (updates, where people paste emails and signatures).
 */
export function Markdown({ source, links = {}, className, breaks = false }: {
  source: string; links?: Record<string, ItemLink | null>; className?: string; breaks?: boolean;
}) {
  return (
    <div className={cn("markdown", className)}>
      <LinksContext value={links}>
        <ReactMarkdown remarkPlugins={breaks ? [remarkGfm, softBreaks] : [remarkGfm]} urlTransform={urlTransform} components={components}>
          {linkBareItemRefs(source)}
        </ReactMarkdown>
      </LinksContext>
    </div>
  );
}
