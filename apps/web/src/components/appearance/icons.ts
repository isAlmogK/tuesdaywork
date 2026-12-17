import type { AppearanceIcon } from "@tuesday/core/appearance";
import {
  ActivityIcon, ArchiveIcon, AwardIcon, BadgeDollarSignIcon, BanknoteIcon, BellIcon, BookOpenIcon, BotIcon, BoxIcon,
  BriefcaseIcon, BrushIcon, BugIcon, BuildingIcon, CalculatorIcon, CalendarCheckIcon, CalendarIcon, CameraIcon,
  CarIcon, ChartColumnIcon, ChartLineIcon, ChartPieIcon, ClipboardCheckIcon, ClipboardListIcon, ClockIcon, CloudIcon,
  CodeIcon, CoffeeIcon, CompassIcon, CpuIcon, CreditCardIcon, DatabaseIcon, DollarSignIcon, DumbbellIcon, FactoryIcon,
  FileTextIcon, FlagIcon, FlameIcon, FlaskConicalIcon, FolderIcon, GaugeIcon, GavelIcon, GiftIcon, GitBranchIcon,
  GitPullRequestIcon, GlobeIcon, GraduationCapIcon, HammerIcon, HandshakeIcon, HardHatIcon, HeadsetIcon, HeartIcon,
  HourglassIcon, HouseIcon, IdCardIcon, ImageIcon, InboxIcon, KanbanIcon, LandmarkIcon, LayersIcon,
  LayoutDashboardIcon, LayoutGridIcon, LeafIcon, LifeBuoyIcon, LightbulbIcon, ListChecksIcon, LockIcon, MailIcon,
  MapIcon, MapPinIcon, MedalIcon, MegaphoneIcon, MessageCircleIcon, MessageSquareIcon, MicIcon, MonitorIcon,
  NewspaperIcon, NotebookPenIcon, PackageIcon, PaletteIcon, PartyPopperIcon, PawPrintIcon, PenLineIcon, PenToolIcon,
  PhoneIcon, PiggyBankIcon, PlaneIcon, PresentationIcon, PuzzleIcon, ReceiptIcon, RocketIcon, ScaleIcon, SendIcon,
  ServerIcon, SettingsIcon, ShieldIcon, ShoppingCartIcon, SignatureIcon, SmartphoneIcon, SparklesIcon, StarIcon,
  StoreIcon, SunIcon, TagIcon, TargetIcon, TerminalIcon, TicketIcon, TimerIcon, TrendingUpIcon, TrophyIcon, TruckIcon,
  UserIcon, UserPlusIcon, UsersIcon, UtensilsIcon, VideoIcon, WalletIcon, WarehouseIcon, WorkflowIcon, WrenchIcon,
  ZapIcon, type LucideIcon,
} from "lucide-react";

// A static map: the bundle holds these 120 icons and nothing else from Lucide.
export const APPEARANCE_ICON_COMPONENTS: Record<AppearanceIcon, LucideIcon> = {
  folder: FolderIcon, "layout-grid": LayoutGridIcon, briefcase: BriefcaseIcon, rocket: RocketIcon, target: TargetIcon,
  flag: FlagIcon, calendar: CalendarIcon, "clipboard-list": ClipboardListIcon, "list-checks": ListChecksIcon,
  kanban: KanbanIcon, "chart-column": ChartColumnIcon, "trending-up": TrendingUpIcon, users: UsersIcon,
  user: UserIcon, building: BuildingIcon, house: HouseIcon, globe: GlobeIcon, megaphone: MegaphoneIcon,
  mail: MailIcon, "message-square": MessageSquareIcon, phone: PhoneIcon, "shopping-cart": ShoppingCartIcon,
  package: PackageIcon, truck: TruckIcon, wrench: WrenchIcon, settings: SettingsIcon, code: CodeIcon, bug: BugIcon,
  database: DatabaseIcon, cloud: CloudIcon, shield: ShieldIcon, lock: LockIcon, lightbulb: LightbulbIcon,
  star: StarIcon, heart: HeartIcon, "book-open": BookOpenIcon, "graduation-cap": GraduationCapIcon,
  palette: PaletteIcon, camera: CameraIcon, image: ImageIcon, "file-text": FileTextIcon,
  "notebook-pen": NotebookPenIcon, inbox: InboxIcon, archive: ArchiveIcon, bell: BellIcon, clock: ClockIcon,
  "dollar-sign": DollarSignIcon, "credit-card": CreditCardIcon, wallet: WalletIcon, zap: ZapIcon, flame: FlameIcon,
  sparkles: SparklesIcon, trophy: TrophyIcon, gift: GiftIcon, coffee: CoffeeIcon, plane: PlaneIcon, map: MapIcon,
  compass: CompassIcon, leaf: LeafIcon, sun: SunIcon, handshake: HandshakeIcon,
  "badge-dollar-sign": BadgeDollarSignIcon, receipt: ReceiptIcon, "piggy-bank": PiggyBankIcon, banknote: BanknoteIcon,
  calculator: CalculatorIcon, "chart-pie": ChartPieIcon, "chart-line": ChartLineIcon, landmark: LandmarkIcon,
  store: StoreIcon, presentation: PresentationIcon, newspaper: NewspaperIcon, send: SendIcon, video: VideoIcon,
  mic: MicIcon, "pen-line": PenLineIcon, tag: TagIcon, scale: ScaleIcon, gavel: GavelIcon, signature: SignatureIcon,
  "pen-tool": PenToolIcon, brush: BrushIcon, layers: LayersIcon, monitor: MonitorIcon, smartphone: SmartphoneIcon,
  server: ServerIcon, cpu: CpuIcon, terminal: TerminalIcon, "git-branch": GitBranchIcon,
  "git-pull-request": GitPullRequestIcon, bot: BotIcon, workflow: WorkflowIcon, "flask-conical": FlaskConicalIcon,
  puzzle: PuzzleIcon, "layout-dashboard": LayoutDashboardIcon, gauge: GaugeIcon, activity: ActivityIcon,
  "user-plus": UserPlusIcon, "id-card": IdCardIcon, award: AwardIcon, medal: MedalIcon, headset: HeadsetIcon,
  "life-buoy": LifeBuoyIcon, "message-circle": MessageCircleIcon, box: BoxIcon, warehouse: WarehouseIcon,
  factory: FactoryIcon, hammer: HammerIcon, "hard-hat": HardHatIcon, "clipboard-check": ClipboardCheckIcon,
  "calendar-check": CalendarCheckIcon, timer: TimerIcon, hourglass: HourglassIcon, "party-popper": PartyPopperIcon,
  ticket: TicketIcon, dumbbell: DumbbellIcon, utensils: UtensilsIcon, car: CarIcon, "map-pin": MapPinIcon,
  "paw-print": PawPrintIcon,
};

/** The component for a stored icon name; unknown names (older data) show the board default. */
export function iconFor(name: string): LucideIcon {
  return (APPEARANCE_ICON_COMPONENTS as Record<string, LucideIcon>)[name] ?? LayoutGridIcon;
}
