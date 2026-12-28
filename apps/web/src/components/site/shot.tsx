import Image from "next/image";
import { cn } from "@/lib/utils";
import boardShot from "../../../public/site/board.webp";
import phoneBoardShot from "../../../public/site/phone-board.webp";
import tableShot from "../../../public/site/table.webp";
import kanbanShot from "../../../public/site/kanban.webp";
import subitemsShot from "../../../public/site/subitems.webp";
import itemShot from "../../../public/site/item.webp";
import activityShot from "../../../public/site/activity.webp";
import fileViewerShot from "../../../public/site/file-viewer.webp";
import filesShot from "../../../public/site/files.webp";
import myWorkShot from "../../../public/site/my-work.webp";
import inboxShot from "../../../public/site/inbox.webp";
import automationsShot from "../../../public/site/automations.webp";
import ruleBuilderShot from "../../../public/site/rule-builder.webp";
import runHistoryShot from "../../../public/site/run-history.webp";
import formBuilderShot from "../../../public/site/form-builder.webp";
import formShot from "../../../public/site/form.webp";
import docsShot from "../../../public/site/docs.webp";
import connectShot from "../../../public/site/connect.webp";
import importShot from "../../../public/site/import.webp";
import formulasShot from "../../../public/site/formulas.webp";
import emailNotificationsShot from "../../../public/site/email-notifications.webp";
import workspaceShot from "../../../public/site/workspace.webp";
import repliesShot from "../../../public/site/replies.webp";
import replyThreadShot from "../../../public/site/reply-thread.webp";
import leadRuleShot from "../../../public/site/lead-rule.webp";
import replySummaryShot from "../../../public/site/reply-summary.webp";
import mailboxBoardsShot from "../../../public/site/mailbox-boards.webp";

/**
 * The screenshots in public/site (scripts/capture-screens.mjs), at their real pixel sizes (2x captures). Imported, not
 * named by path: the address then changes with the picture, so a retaken one is never served from an image cache.
 */
export const SHOTS = {
  board: { src: boardShot.src, width: 2880, height: 1800 },
  phoneBoard: { src: phoneBoardShot.src, width: 780, height: 1688 },
  // What's in the box (box-features.tsx): 1280×1024, the stage's 5:4.
  table: { src: tableShot.src, width: 2560, height: 2048 },
  kanban: { src: kanbanShot.src, width: 2560, height: 2048 },
  subitems: { src: subitemsShot.src, width: 2560, height: 2048 },
  item: { src: itemShot.src, width: 2560, height: 2048 },
  activity: { src: activityShot.src, width: 2560, height: 2048 },
  files: { src: filesShot.src, width: 2560, height: 2048 },
  "file-viewer": { src: fileViewerShot.src, width: 2560, height: 2048 },
  "my-work": { src: myWorkShot.src, width: 2560, height: 2048 },
  inbox: { src: inboxShot.src, width: 2560, height: 2048 },
  automations: { src: automationsShot.src, width: 2560, height: 2048 },
  "rule-builder": { src: ruleBuilderShot.src, width: 2560, height: 2048 },
  "run-history": { src: runHistoryShot.src, width: 2560, height: 2048 },
  "form-builder": { src: formBuilderShot.src, width: 2560, height: 2048 },
  form: { src: formShot.src, width: 2560, height: 2048 },
  docs: { src: docsShot.src, width: 2560, height: 2048 },
  connect: { src: connectShot.src, width: 2560, height: 2048 },
  import: { src: importShot.src, width: 2560, height: 2048 },
  formulas: { src: formulasShot.src, width: 2560, height: 2048 },
  "email-notifications": { src: emailNotificationsShot.src, width: 2560, height: 2048 },
  workspace: { src: workspaceShot.src, width: 2560, height: 2048 },
  // Sales email (the Sales section and the box's sales group): also 1280×1024.
  replies: { src: repliesShot.src, width: 2560, height: 2048 },
  "reply-thread": { src: replyThreadShot.src, width: 2560, height: 2048 },
  "lead-rule": { src: leadRuleShot.src, width: 2560, height: 2048 },
  "reply-summary": { src: replySummaryShot.src, width: 2560, height: 2048 },
  "mailbox-boards": { src: mailboxBoardsShot.src, width: 2560, height: 2048 },
} as const;
export type ShotName = keyof typeof SHOTS;
type Shot = (typeof SHOTS)[ShotName];

/**
 * A window onto part of a screenshot, in the shot's own pixels. The wrapper keeps the crop's aspect ratio and the
 * image is scaled and shifted inside it, so one capture serves several details. `maxWidth` (CSS px) sizes the request.
 * `eager` is for a picture on the first screen: it loads with the page instead of on scroll.
 */
export function Crop({ shot, x, y, w, h, alt, maxWidth, eager = false, className }: {
  shot: Shot; x: number; y: number; w: number; h: number; alt: string; maxWidth: number; eager?: boolean; className?: string;
}) {
  const scale = shot.width / w;
  return (
    <div className={cn("relative w-full overflow-hidden rounded-lg border bg-background", className)} style={{ aspectRatio: `${w} / ${h}`, maxWidth }}>
      <Image
        src={shot.src} width={shot.width} height={shot.height} alt={alt}
        loading={eager ? "eager" : "lazy"} decoding={eager ? "sync" : "async"}
        sizes={`(min-width: 768px) ${Math.round(maxWidth * scale)}px, ${Math.round(100 * scale)}vw`}
        className="absolute h-auto max-w-none select-none"
        style={{ width: `${scale * 100}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%` }}
      />
    </div>
  );
}
