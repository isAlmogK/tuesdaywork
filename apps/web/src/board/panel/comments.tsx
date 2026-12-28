"use client";

import { FileIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { displayName, personColor } from "@/columns/people/value";
import { labelStyle } from "@/columns/shared/label-colors";
import { Markdown } from "@/components/markdown";
import { DropZone } from "@/files/drop-zone";
import { FileLink } from "@/files/file-link";
import { formatSize, uploadFile } from "@/files/upload";
import type { Comment, FileInfo, Member } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useUiCall } from "@/lib/call-context";
import { useBoardApi } from "../board-context";
import type { BoardApi } from "../use-board";
import {
  canPost, failureText, fileSummary, fitUploads, pastedImages, postedFileIds, splitAttachments, TOO_MANY_FILES, type Upload,
} from "./attachments";
import { filterMembers, insertMention, mentionQuery, mentionedIds, type MentionQuery } from "./mentions";
import { relativeTime, updateAuthor } from "./update-format";

/**
 * The item's updates, loaded when the item opens (oldest first, as comments.list returns them), and a posted one added.
 * An item still saving has none yet: pass null.
 */
export function useItemComments(itemId: string | null): { comments: Comment[] | null; add: (comment: Comment) => void } {
  const { call } = useUiCall();
  const [comments, setComments] = useState<Comment[] | null>(null);

  useEffect(() => {
    if (!itemId) return;
    let live = true;
    void call("comments.list", { itemId }).then((res) => {
      if (!live) return;
      if (res.ok) setComments(res.data.comments);
      else {
        toast.error(res.message);
        setComments([]);
      }
    });
    return () => {
      live = false;
    };
  }, [itemId, call]);

  const add = useCallback((comment: Comment) => setComments((list) => [...(list ?? []), comment]), []);
  return { comments, add };
}

/** The Updates tab: the composer, then the item's updates newest first. The panel loads them (useItemComments) to count them. */
export function Comments({ itemId, comments, onPosted }: { itemId: string; comments: Comment[] | null; onPosted: (comment: Comment) => void }) {
  const api = useBoardApi();

  return (
    <div className="space-y-4 pt-3">
      <CommentComposer itemId={itemId} members={api.members} onPost={api.postComment} onPosted={onPosted} />
      {comments === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No updates yet.</p>
      ) : (
        <ol aria-label="Updates" className="divide-y">
          {[...comments].reverse().map((c) => <Update key={c.id} comment={c} members={api.members} />)}
        </ol>
      )}
    </div>
  );
}

/** One update: a 32px initials avatar, the author's name and a muted time, then the body (markdown), then its files. */
function Update({ comment: c, members }: { comment: Comment; members: Member[] }) {
  const author = updateAuthor(members, c.authorId);
  return (
    <li className="flex gap-3 py-3 first:pt-0">
      <Avatar aria-hidden>
        {/* The author's own tint, as on every other avatar; an update with no person behind it stays neutral. */}
        <AvatarFallback className={cn("text-xs font-medium", !c.authorId && "text-foreground")} style={c.authorId ? labelStyle(personColor(c.authorId)) : undefined}>{author.initials}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold">{author.name}</span>
          <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()} className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {relativeTime(c.createdAt)}
          </time>
          {!c.body.trim() && c.files.length ? <span className="shrink-0 text-xs text-muted-foreground">{fileSummary(c.files.length)}</span> : null}
        </div>
        {c.body.trim() ? <Markdown source={c.body} breaks className="mt-0.5 text-sm! [&_h1]:text-base! [&_h2]:text-base! [&_h3]:text-sm!" /> : null}
        {c.files.length ? <Attachments files={c.files} /> : null}
      </div>
    </li>
  );
}

/** A posted update's files: images as thumbnails, then other files as chips. Each opens in the file viewer. */
export function Attachments({ files }: { files: FileInfo[] }) {
  const { images, others } = splitAttachments(files);
  return (
    <div className="mt-2 space-y-2">
      {images.length ? (
        <div className="flex flex-wrap gap-2">
          {images.map((f) => (
            <FileLink key={f.id} fileId={f.id} title={f.name} className="block rounded-md">
              <img src={`${f.downloadPath}?inline=1`} alt={f.name} className="max-h-40 max-w-full rounded-md border object-contain" />
            </FileLink>
          ))}
        </div>
      ) : null}
      {others.length ? (
        <ul className="flex flex-wrap gap-2">
          {others.map((f) => (
            <li key={f.id} className="min-w-0 max-w-full">
              <FileLink fileId={f.id} title={f.name} className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border px-2 text-xs hover:bg-muted pointer-coarse:h-11">
                <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{formatSize(f.size)}</span>
              </FileLink>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A picked file under the box: uploading, uploaded (a draft until the update is posted) or failed with Retry. */
function UploadChip({ upload, onRemove, onRetry }: { upload: Upload; onRemove(): void; onRetry(): void }) {
  const { file, status } = upload;
  return (
    <li className="flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-md border py-0.5 pl-2 pr-0.5 text-xs">
      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate" title={file.name}>{file.name}</span>
      {status === "failed" ? (
        <>
          <span role="alert" className="shrink-0 text-destructive">{upload.message}</span>
          {upload.retry ? <Button size="xs" variant="ghost" className="pointer-coarse:h-11" onClick={onRetry}>Retry</Button> : null}
        </>
      ) : (
        <span className="shrink-0 tabular-nums text-muted-foreground">{status === "uploading" ? "Uploading…" : formatSize(file.size)}</span>
      )}
      <Button size="icon-xs" variant="ghost" aria-label={`Remove ${file.name}`} className="shrink-0 pointer-coarse:size-11" onClick={onRemove}>
        <XIcon />
      </Button>
    </li>
  );
}

function CommentComposer({ itemId, members, onPost, onPosted }: {
  itemId: string; members: Member[]; onPost: BoardApi["postComment"]; onPosted(comment: Comment): void;
}) {
  const { call, otherTeam } = useUiCall();
  const ref = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  // Chips removed while still uploading: their draft is deleted once it lands.
  const removed = useRef(new Set<string>());
  const nextKey = useRef(0);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<{ userId: string; name: string }[]>([]);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const matches = mention ? filterMembers(members, mention.query).slice(0, 6) : [];

  function onChange(e: ChangeEvent<HTMLTextAreaElement>) {
    setText(e.target.value);
    setMention(mentionQuery(e.target.value, e.target.selectionStart));
    setActive(0);
  }

  function pick(member: Member) {
    if (!mention) return;
    const caret = ref.current?.selectionStart ?? text.length;
    const name = displayName(member);
    const next = insertMention(text, mention.start, caret, name);
    setText(next.text);
    setPicked((p) => [...p, { userId: member.userId, name }]);
    setMention(null);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.caret, next.caret);
    });
  }

  const patch = (key: string, change: Partial<Upload>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  async function send(key: string, file: File) {
    const res = await uploadFile(file, { itemId, forUpdate: true });
    if (removed.current.has(key)) {
      removed.current.delete(key);
      if (res.ok) void call("files.delete", { fileId: res.data.file.id });
      return;
    }
    if (res.ok) patch(key, { status: "done", fileId: res.data.file.id, message: undefined, retry: undefined });
    else patch(key, { status: "failed", ...failureText(file.name, res) });
  }

  // Uploads go to the active team, so another team's item (My Work's side sheet) can't take files here.
  function refused() {
    if (!otherTeam) return false;
    toast.error(`Open this item on its board in ${otherTeam} to add files.`);
    return true;
  }

  function attach(files: File[]) {
    if (!files.length || refused()) return;
    const { take, tooMany } = fitUploads(uploads.length, files);
    if (tooMany) toast.error(TOO_MANY_FILES);
    const added = take.map((file): Upload => ({ key: `u${nextKey.current++}`, file, status: "uploading" }));
    if (!added.length) return;
    setUploads((list) => [...list, ...added]);
    for (const u of added) void send(u.key, u.file);
  }

  function remove(upload: Upload) {
    setUploads((list) => list.filter((u) => u.key !== upload.key));
    if (upload.status === "uploading") removed.current.add(upload.key);
    if (upload.status === "done" && upload.fileId) {
      void call("files.delete", { fileId: upload.fileId }).then((res) => { if (!res.ok) toast.error(res.message); });
    }
  }

  function retry(upload: Upload) {
    patch(upload.key, { status: "uploading", message: undefined, retry: undefined });
    void send(upload.key, upload.file);
  }

  async function submit() {
    if (busy || !canPost(text, uploads)) return;
    const body = text.trim();
    const fileIds = postedFileIds(uploads);
    setBusy(true);
    // Through the board, so the row's comment bubble counts it at once.
    const posted = await onPost({ itemId, body, mentions: mentionedIds(body, picked), ...(fileIds.length ? { fileIds } : {}) });
    setBusy(false);
    if (!posted) return;
    onPosted(posted);
    setText("");
    setPicked([]);
    setUploads([]);
  }

  return (
    <DropZone onFiles={attach} className="relative rounded-md">
      <Textarea
        ref={ref}
        rows={3}
        value={text}
        onChange={onChange}
        onPaste={(e) => {
          const images = pastedImages(Array.from(e.clipboardData.files));
          if (!images.length) return;
          e.preventDefault();
          attach(images);
        }}
        aria-label="Write an update"
        placeholder="Write an update. Type @ to mention someone."
        onKeyDown={(e) => {
          if (matches.length > 0) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(matches[active] ?? matches[0]!);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setMention(null);
              return;
            }
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {matches.length > 0 ? (
        <ul role="listbox" aria-label="Mention someone" className="absolute left-0 top-full z-50 mt-1 w-72 rounded-md border bg-popover p-1 shadow-md">
          {matches.map((m, i) => (
            <li
              key={m.userId}
              role="option"
              aria-selected={i === active}
              className={cn("flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-sm", i === active && "bg-accent")}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(m);
              }}
            >
              <span className="truncate">{displayName(m)}</span>
              <span className="truncate text-xs text-muted-foreground">{m.email}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {uploads.length ? (
        <ul aria-label="Files to attach" className="mt-2 flex flex-wrap gap-2">
          {uploads.map((u) => <UploadChip key={u.key} upload={u} onRemove={() => remove(u)} onRetry={() => retry(u)} />)}
        </ul>
      ) : null}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              attach(files);
            }}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Attach files" className="text-muted-foreground pointer-coarse:size-11"
                onClick={() => { if (!refused()) picker.current?.click(); }}>
                <PaperclipIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Attach files</TooltipContent>
          </Tooltip>
          <span className="text-xs text-muted-foreground">⌘ Enter to post</span>
        </div>
        <Button size="sm" disabled={busy || !canPost(text, uploads)} onClick={() => void submit()}>Post update</Button>
      </div>
    </DropZone>
  );
}
