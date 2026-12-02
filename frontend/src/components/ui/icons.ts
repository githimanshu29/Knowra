// Semantic Lucide icon registry enforcing 1.5 stroke weight and currentColor discipline
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Building2,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Library,
  LogIn,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  SquarePen,
  Sun,
  Trash2,
  TriangleAlert,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';

// Primary navigation & workbench domain icons
export const AskIcon: LucideIcon = MessageSquareText;
export const DocumentsIcon: LucideIcon = Library;
export const SecurityIcon: LucideIcon = ShieldCheck;
export const EvaluationIcon: LucideIcon = ChartNoAxesColumn;

// Core actions
export const SendIcon: LucideIcon = ArrowUp;
export const NewChatIcon: LucideIcon = SquarePen;
export const UploadIcon: LucideIcon = Upload;
export const DeleteIcon: LucideIcon = Trash2;
export const CopyIcon: LucideIcon = Copy;
export const RetryIcon: LucideIcon = RotateCcw;
export const RefreshIcon: LucideIcon = RefreshCw;
export const SearchIcon: LucideIcon = Search;
export const SettingsIcon: LucideIcon = SlidersHorizontal;

// Domain entities
export const TenantIcon: LucideIcon = Building2;
export const PermissionsIcon: LucideIcon = KeyRound;

// Semantic verification & security verdicts
export const GroundedIcon: LucideIcon = BadgeCheck;
export const CautionIcon: LucideIcon = TriangleAlert;
export const BlockedIcon: LucideIcon = ShieldAlert;

// File format icons
export const FileTextIcon: LucideIcon = FileText;
export const FileSpreadsheetIcon: LucideIcon = FileSpreadsheet;

// Password reveal strictly for auth password inputs
export const PasswordShowIcon: LucideIcon = Eye;
export const PasswordHideIcon: LucideIcon = EyeOff;

// Shell chrome & utility icons
export const ThemeLightIcon: LucideIcon = Sun;
export const ThemeDarkIcon: LucideIcon = Moon;
export const MenuIcon: LucideIcon = Menu;
export const CloseIcon: LucideIcon = X;
export const SignOutIcon: LucideIcon = LogOut;
export const SignInIcon: LucideIcon = LogIn;
export const ChevronDownIcon: LucideIcon = ChevronDown;
export const ChevronLeftIcon: LucideIcon = ChevronLeft;
export const ChevronRightIcon: LucideIcon = ChevronRight;
export const ArrowRightIcon: LucideIcon = ArrowRight;
export const CheckIcon: LucideIcon = Check;
export const SidebarToggleIcon: LucideIcon = PanelLeft;

// Standard stroke width constant for every Lucide glyph
export const ICON_STROKE = 1.5;
