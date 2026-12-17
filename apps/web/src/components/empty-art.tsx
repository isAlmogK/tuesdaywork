import type { CSSProperties } from "react";
import { solidColor, solidLabelStyle } from "@/columns/shared/label-colors";

/**
 * Small pictures for full-page empty states (DESIGN.md: empty states). Drawn in tokens, one accent from
 * label-colors.ts, no gradients. Each plays once on mount (`.empty-*` keyframes in globals.css, transform and
 * opacity only, fill-mode both); reduced motion shortens them to nothing, so the end state shows.
 */
const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 120 80" width={144} height={96} aria-hidden focusable="false" className="empty-art">
      {children}
    </svg>
  );
}

function Check({ cx, cy, r, style }: { cx: number; cy: number; r: number; style?: CSSProperties }) {
  const s = r / 9;
  const green = solidLabelStyle("green");
  return (
    <g className="empty-pop" style={style}>
      <circle cx={cx} cy={cy} r={r} fill={green.backgroundColor} />
      <path d={`M${cx - 4 * s} ${cy} l${3 * s} ${3 * s} l${5.5 * s} ${-6 * s}`} fill="none" stroke={green.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** Two entries drop into a tray, their unread dots go out, and a check appears: all caught up. */
export function InboxArt() {
  return (
    <Frame>
      <g className="empty-drop" style={delay(0)}>
        <rect x={38} y={22} width={44} height={13} rx={3} fill="var(--card)" stroke="var(--muted-foreground)" strokeOpacity={0.4} />
        <rect x={50} y={27} width={24} height={3} rx={1.5} fill="var(--muted-foreground)" opacity={0.45} />
        <circle className="empty-out" style={delay(650)} cx={44} cy={28.5} r={2.5} fill={solidColor("blue")} />
      </g>
      <g className="empty-drop" style={delay(150)}>
        <rect x={32} y={33} width={56} height={14} rx={3} fill="var(--card)" stroke="var(--muted-foreground)" strokeOpacity={0.4} />
        <rect x={44} y={38.5} width={32} height={3} rx={1.5} fill="var(--muted-foreground)" opacity={0.45} />
        <circle className="empty-out" style={delay(750)} cx={38} cy={40} r={2.5} fill={solidColor("blue")} />
      </g>
      <path
        d="M20 44h20l4 7h32l4-7h20v19a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z"
        fill="var(--muted)"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.4}
        strokeLinejoin="round"
      />
      <Check cx={96} cy={18} r={9} style={delay(850)} />
    </Frame>
  );
}

/** A short list whose circles fill in one by one: nothing left to do. */
export function MyWorkArt() {
  return (
    <Frame>
      {[14, 34, 54].map((y, i) => (
        <g key={y}>
          <circle cx={30} cy={y + 6} r={6} fill="var(--card)" stroke="var(--muted-foreground)" strokeOpacity={0.4} />
          <rect className="empty-grow" style={delay(i * 120)} x={44} y={y + 4} width={i === 1 ? 40 : 52} height={4} rx={2} fill="var(--muted)" />
          <Check cx={30} cy={y + 6} r={6.5} style={delay(450 + i * 180)} />
        </g>
      ))}
    </Frame>
  );
}

/** Three short lines draw in, one after another, each ending in a check: today's work is done (My Work's Today). */
export function ClearArt() {
  return (
    <Frame>
      {[18, 36, 54].map((y, i) => (
        <g key={y}>
          <rect className="empty-grow" style={delay(i * 180)} x={22} y={y + 4} width={i === 1 ? 46 : 58} height={4} rx={2} fill="var(--muted)" stroke="var(--muted-foreground)" strokeOpacity={0.3} strokeWidth={0.75} />
          <Check cx={92} cy={y + 6} r={6.5} style={delay(200 + i * 180)} />
        </g>
      ))}
    </Frame>
  );
}

/** A group with its colour bar and title, and rows that draw in: a board waiting for its first items. */
export function BoardArt() {
  return (
    <Frame>
      <rect x={14} y={12} width={4} height={56} rx={2} fill={solidColor("blue")} />
      <rect className="empty-grow" x={24} y={12} width={36} height={6} rx={3} fill={solidColor("blue")} opacity={0.85} />
      {[26, 40, 54].map((y, i) => (
        <rect key={y} className="empty-grow" style={delay(150 + i * 120)} x={24} y={y} width={82} height={10} rx={2} fill="var(--muted)" stroke="var(--muted-foreground)" strokeOpacity={0.3} strokeWidth={0.75} />
      ))}
    </Frame>
  );
}

/** Three board rows drop in, the first with its blue square, and their status bars draw in: a workspace waiting for
 *  its boards. */
export function WorkspaceArt() {
  return (
    <Frame>
      {[16, 34, 52].map((y, i) => (
        <g key={y} className="empty-drop" style={delay(i * 120)}>
          <rect x={14} y={y} width={92} height={13} rx={3} fill="var(--card)" stroke="var(--muted-foreground)" strokeOpacity={0.4} />
          <rect x={19} y={y + 3.5} width={6} height={6} rx={1.5} fill={i === 0 ? solidColor("blue") : "var(--muted)"} />
          <rect x={30} y={y + 5} width={28} height={3} rx={1.5} fill="var(--muted-foreground)" opacity={0.45} />
          <rect className="empty-grow" style={delay(300 + i * 120)} x={72} y={y + 5} width={28} height={3} rx={1.5} fill="var(--muted)" stroke="var(--muted-foreground)" strokeOpacity={0.3} strokeWidth={0.75} />
        </g>
      ))}
    </Frame>
  );
}
