import { AppWindow, ArrowUpToLine, Bookmark, Bot, Brain, Calendar, ChevronRight, CircleDot, Ellipsis, File, FileText, Folder, Globe, Hash, History, ImageDown, Keyboard, MessageSquare, Plus, Quote, Search, Settings2, Space, SunMoon, Table2, Upload, type LucideIcon } from "../icons/index.ts"

import { cn } from "@retainnote/lib/utils"

/**
 * The glyphs the lists of the shell were given for icons (▤ a page, ▢ a file, ◇ an AI conversation…), drawn as lucide's
 * line icons, as Notion's lists have them (the glyphs of the type looked old, 2026-11-26). Anything else (a page's own
 * emoji) as it is.
 */
const GLYPHS: Record<string, LucideIcon> = {
  "▤": FileText,
  "▢": File,
  "▫": File,
  "▸": Folder,
  "◇": MessageSquare,
  "▦": Table2,
  "◷": Calendar,
  "⌕": Search,
  "⚑": Bookmark,
  "❝": Quote,
  "↺": History,
  "#": Hash,
  // ⌘K's commands (wiring/quick-commands.ts), and what its lists say of themselves.
  "›": ChevronRight,
  "＋": Plus,
  "⚙": Settings2,
  "⌨": Keyboard,
  "◎": Brain,
  "◐": SunMoon,
  "␣": Space,
  "▣": AppWindow,
  "◔": Bot,
  "◉": CircleDot,
  "⇪": Upload,
  "⇣": Globe,
  "⇩": ImageDown,
  "⇱": ArrowUpToLine,
  "…": Ellipsis,
}

function GlyphIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = GLYPHS[icon]
  return Icon ? <Icon aria-hidden strokeWidth={1.75} className={cn("inline-block size-4 align-[-3px]", className)} /> : <>{icon}</>
}

export { GlyphIcon, Table2 as DatabaseIcon, FileText as PageIcon }
