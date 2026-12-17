// The ⌘K palette's commands, in the order it lists them. My Work answers /my-work?do=new | plan | shutdown.
import {
  HomeIcon, ImportIcon, InboxIcon, KeyboardIcon, LifeBuoyIcon, ListChecksIcon, LogOutIcon, PlugIcon, PlusIcon, PowerIcon, SettingsIcon, SunMoonIcon,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "@/lib/sign-out";
import { OPEN_SUPPORT } from "./support-info";

export interface PaletteCommand {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Other words people may type for it. */
  keywords: string;
  run(ctx: { push(href: string): void; toggleTheme(): void }): void;
}

const SHORTCUTS_BUTTON = 'button[aria-label="Keyboard shortcuts"]';

/** The page's own keyboard button (ShortcutsButton), if it has one on screen. */
function shortcutsButton(): HTMLButtonElement | undefined {
  if (typeof document === "undefined") return undefined;
  return [...document.querySelectorAll<HTMLButtonElement>(SHORTCUTS_BUTTON)].find((b) => b.getClientRects().length > 0);
}

/** Whether this page lists its keyboard shortcuts (the palette's command and Help's row show only then). */
export const pageHasShortcuts = () => shortcutsButton() !== undefined;
/** Opens the page's shortcuts list, if it has one. */
export const openPageShortcuts = () => shortcutsButton()?.click();

export const PALETTE_COMMANDS: PaletteCommand[] = [
  { id: "new-task", title: "New task", icon: PlusIcon, keywords: "add create item todo", run: ({ push }) => push("/my-work?do=new") },
  { id: "plan", title: "Plan my day", icon: ListChecksIcon, keywords: "today focus morning", run: ({ push }) => push("/my-work?do=plan") },
  { id: "shutdown", title: "Shut down", icon: PowerIcon, keywords: "end of day wrap up evening", run: ({ push }) => push("/my-work?do=shutdown") },
  { id: "my-work", title: "Go to My Work", icon: HomeIcon, keywords: "home tasks", run: ({ push }) => push("/my-work") },
  { id: "inbox", title: "Go to Inbox", icon: InboxIcon, keywords: "notifications mentions", run: ({ push }) => push("/inbox") },
  { id: "settings", title: "Go to Settings", icon: SettingsIcon, keywords: "preferences team members billing", run: ({ push }) => push("/settings") },
  { id: "connect-ai", title: "Connected apps", icon: PlugIcon, keywords: "connect ai agent mcp claude chatgpt cursor", run: ({ push }) => push("/settings/connect") },
  { id: "import", title: "Import a board", icon: ImportIcon, keywords: "monday csv excel copy", run: ({ push }) => push("/settings/import") },
  { id: "shortcuts", title: "Show keyboard shortcuts", icon: KeyboardIcon, keywords: "keyboard shortcuts keys hotkeys help", run: () => openPageShortcuts() },
  {
    id: "support", title: "Contact support", icon: LifeBuoyIcon, keywords: "help support question problem bug feedback contact",
    run: () => window.dispatchEvent(new Event(OPEN_SUPPORT)),
  },
  { id: "theme", title: "Switch theme", icon: SunMoonIcon, keywords: "dark light mode appearance", run: ({ toggleTheme }) => toggleTheme() },
  { id: "sign-out", title: "Sign out", icon: LogOutIcon, keywords: "log out logout", run: () => void signOut() },
];

/** The commands this page can run: Show keyboard shortcuts only where the page has that button. */
export function availableCommands(): PaletteCommand[] {
  const hasShortcuts = pageHasShortcuts();
  return PALETTE_COMMANDS.filter((c) => c.id !== "shortcuts" || hasShortcuts);
}
