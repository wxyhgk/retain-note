import { Bookmark, Calendar, File, FileText, Folder, Hash, History, MessageSquare, Quote, Search, Table2, type LucideIcon } from "../icons/index.ts"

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
  "▦": Calendar,
  "⌕": Search,
  "⚑": Bookmark,
  "❝": Quote,
  "↺": History,
  "#": Hash,
}

function GlyphIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = GLYPHS[icon]
  return Icon ? <Icon aria-hidden strokeWidth={1.75} className={cn("inline-block size-4 align-[-3px]", className)} /> : <>{icon}</>
}

export { GlyphIcon, Table2 as DatabaseIcon, FileText as PageIcon }
