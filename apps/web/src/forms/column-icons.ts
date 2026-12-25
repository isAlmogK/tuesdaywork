import {
  AlignLeftIcon, CalendarIcon, CalendarPlusIcon, ChartGanttIcon, CircleDotIcon, FileTextIcon, FlagIcon, HashIcon, HistoryIcon, IdCardIcon, LinkIcon,
  ListChecksIcon, ListTreeIcon, type LucideIcon, MailIcon, MapPinIcon, PaperclipIcon, PercentIcon, PhoneIcon, SigmaIcon, SquareCheckIcon, StarIcon, TagIcon,
  TargetIcon, TextIcon, TypeIcon, UsersIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  name: TypeIcon, text: TypeIcon, long_text: AlignLeftIcon, email: MailIcon, phone: PhoneIcon, link: LinkIcon, numbers: HashIcon, rating: StarIcon,
  date: CalendarIcon, status: CircleDotIcon, priority: FlagIcon, dropdown: ListChecksIcon, tags: TagIcon, checkbox: SquareCheckIcon, files: PaperclipIcon,
  doc: FileTextIcon, location: MapPinIcon, people: UsersIcon, timeline: ChartGanttIcon,
  progress: PercentIcon, formula: SigmaIcon, rollup: ListTreeIcon, created: CalendarPlusIcon, last_updated: HistoryIcon, item_id: IdCardIcon,
  goal: TargetIcon,
};

/** The icon beside a column's title in the "+" menu, the tray, the panel and the board's Add column menu. */
export const columnIcon = (type: string): LucideIcon => ICONS[type] ?? TextIcon;
