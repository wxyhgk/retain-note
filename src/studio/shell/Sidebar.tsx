import type { ComponentProps, ReactNode } from 'react';
import { ArrowLeft, Blocks, ChevronDown, FolderUp, Library, MessageCircle, Newspaper, PanelLeft, Plus, Search, Settings, SquarePen, StarOff, Sun, Table2, Trash2, Upload, Globe, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@studio/ui/dropdown-menu';
import { Kbd } from '@studio/ui/kbd';
import { showContextMenu } from '../common/context-menu';
import { ChatList } from './ChatList';
import { ChromeButton } from './ChromeButton';
import { TreePeek } from './TreePeek';
import { useActions, useShell } from './shell-state';

/*
 * The left column, on the window's gray ground (the chrome), after ArcMD's (sidebar.go, favorites.go; MIT, Copyright (c)
 * 2026 ArcMD contributors; its numbers mostly Cra's, MIT): a row level with the bar above the card (search, a new page,
 * folding it away); tiles (今天, AI 问答, the pages starred); the page tree, a new page at its end; at the foot the other
 * views and the workspace's menu. AI 问答 lists the conversations in place of the pages, with a way back.
 */

/** A page's mark on a tile: its emoji, or the first letter of its title (ArcMD's letter tiles, in gray). */
function PageMark({ icon, title }: { icon?: string; title: string }) {
	if (icon) return <span className="text-[18px] leading-none">{icon}</span>;
	return <span aria-hidden className="tile-letter grid size-5 place-items-center rounded-[5px] bg-foreground/[0.07] text-[12px] font-semibold text-foreground/80" data-letter={[...title.trim()][0] ?? '·'} />;
}

/** A tile: 47px high, round 13 (favorites.go). */
const TILE =
	'grid h-[47px] min-w-0 place-items-center rounded-[13px] bg-[var(--studio-tile)] text-foreground/75 outline-none transition-colors hover:bg-[var(--studio-tile-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-[var(--studio-glass)] aria-selected:text-foreground aria-selected:shadow-[var(--studio-glass-edge)]';

/** 今天 and AI 问答: two tiles a row wide, what the card shows. */
function ModeTile({ id, icon: Icon, label, selected, onClick }: { id: string; icon: LucideIcon; label: string; selected: boolean; onClick(): void }) {
	return (
		<button id={id} role="tab" type="button" aria-selected={selected} title={label} className={cn(TILE, 'col-span-2 flex items-center justify-center gap-2 px-2')} onClick={onClick}>
			<Icon aria-hidden className="size-4 flex-none" />
			<span className="min-w-0 truncate text-[13px] font-medium">{label}</span>
		</button>
	);
}

/** The pages starred (☆ in the address, a page's menu), as tiles: opened with a click; its menu (the right button) to unstar it. */
function Favorites() {
	const { favorites } = useShell();
	const act = useActions();
	if (!favorites.length) return null;
	return (
		<div id="favorites" className="contents">
			{favorites.map((page) => (
				<button
					key={page.slug}
					type="button"
					data-slug={page.slug}
					data-sidebar-go
					className={TILE}
					title={page.title}
					onClick={() => act.openPage(page.slug)}
					onContextMenu={(event) => {
						event.preventDefault();
						showContextMenu([{ label: t('移出常用'), icon: StarOff, action: () => act.toggleFavorite(page.slug) }], { x: event.clientX, y: event.clientY });
					}}
				>
					<PageMark icon={page.icon} title={page.title} />
					<span className="sr-only">{page.title}</span>
				</button>
			))}
		</div>
	);
}

/** A view of the foot (全部页面, 资料库, 小程序): its icon, its name on hover. */
function FootButton({ icon: Icon, label, ...props }: { icon: LucideIcon; label: string } & ComponentProps<'button'>) {
	return (
		<ChromeButton title={label} aria-label={label} {...props}>
			<Icon aria-hidden />
		</ChromeButton>
	);
}

/** The workspace's menu, as Notion's: importing, the trash, the blog, the settings. */
function WorkspaceMenu({ siteTitle }: { siteTitle: string }) {
	const act = useActions();
	const item = 'gap-2.5 text-xs [&_svg]:size-[15px] [&_svg]:text-muted-foreground';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					id="workspace-menu"
					type="button"
					className="flex h-[34px] w-full min-w-0 items-center gap-2 rounded-[9px] px-2 text-[13px] text-foreground outline-none transition-colors hover:bg-[var(--studio-chrome-hover)] focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-[var(--studio-chrome-hover)]"
				>
					<span className="grid size-5 flex-none place-items-center rounded-[5px] bg-primary text-[10px] font-extrabold text-primary-foreground">C</span>
					<strong className="min-w-0 truncate font-semibold">{siteTitle}</strong>
					<ChevronDown aria-hidden className="size-3.5 flex-none text-muted-foreground" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="start" className="w-56">
				<DropdownMenuItem id="import-markdown-files" className={item} onSelect={() => act.importMarkdown('files')}>
					<Upload aria-hidden />
					{t('导入 Markdown 文件…')}
				</DropdownMenuItem>
				<DropdownMenuItem id="import-markdown-folder" className={item} onSelect={() => act.importMarkdown('folder')}>
					<FolderUp aria-hidden />
					{t('导入 Markdown 文件夹…')}
				</DropdownMenuItem>
				<DropdownMenuItem id="import-notion" className={item} onSelect={act.importNotion}>
					<Upload aria-hidden />
					{t('从 Notion 导入…')}
				</DropdownMenuItem>
				<DropdownMenuItem id="clip-web" className={item} onSelect={act.clipWeb}>
					<Newspaper aria-hidden />
					{t('剪藏网页…')}
				</DropdownMenuItem>
				<DropdownMenuItem id="open-trash" className={item} onSelect={act.openTrash}>
					<Trash2 aria-hidden />
					{t('回收站')}
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem asChild className={item}>
					<a href="/blog/">
						<Globe aria-hidden />
						{t('博客首页')}
					</a>
				</DropdownMenuItem>
				<DropdownMenuItem id="open-settings" className={item} onSelect={act.openSettings}>
					<Settings aria-hidden />
					{t('设置')}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The hairline between the tiles and the list (ArcMD's divider: 18px high, inset). */
function Divider() {
	return (
		<div aria-hidden className="flex h-[18px] flex-none items-center px-3">
			<span className="h-px w-full bg-[var(--studio-chrome-line)]" />
		</div>
	);
}

/** AI 问答's list, in place of the pages: back to them (← or Esc), the conversations, searching them, a new one. */
function Conversations({ children }: { children: ReactNode }) {
	const act = useActions();
	return (
		<>
			<div className="flex h-[34px] flex-none items-center gap-0.5 pt-1 pr-2 pl-2">
				<ChromeButton id="sidebar-pages" title={t('返回页面（Esc）')} aria-label={t('返回页面')} onClick={() => act.showView('editor')}>
					<ArrowLeft aria-hidden />
				</ChromeButton>
				<h2 className="min-w-0 flex-1 truncate pl-1 text-[13px] font-semibold text-foreground">{t('对话')}</h2>
				<ChromeButton id="search-chats" title={t('搜索对话')} aria-label={t('搜索对话')} onClick={act.searchChats}>
					<Search aria-hidden />
				</ChromeButton>
				<ChromeButton id="new-chat" title={t('新建对话')} aria-label={t('新建对话')} onClick={act.newChat}>
					<Plus aria-hidden />
				</ChromeButton>
			</div>
			{children}
		</>
	);
}

/** The page tree's element (article-list.ts draws in it), for the cards on hover. */
const pageTree = () => document.getElementById('article-list');

export function Sidebar({ siteTitle }: { siteTitle: string }) {
	const { view, chats, chat, chatLibrary, count, indexing } = useShell();
	const act = useActions();
	const chatting = view === 'chat';
	const toggle = (to: 'drive' | 'table') => () => act.showView(view === to ? 'editor' : to);
	return (
		<div
			className="sidebar-inner flex h-full min-h-0 w-[var(--studio-sidebar-width)] flex-col"
			onKeyDown={(event) => {
				// Esc in the conversations' list: back to the pages (not what a field of it, a menu, takes first).
				if (event.key === 'Escape' && chatting && !event.defaultPrevented && !(event.target as Element).closest('input, textarea')) {
					event.preventDefault();
					act.showView('editor');
				}
			}}
		>
			{/* Level with the bar above the card: room for the window's buttons (Studio.app, when it draws them over the page), search, a new page, folding the column away. */}
			<div className="sidebar-top flex h-[var(--studio-toolbar-height)] flex-none items-center gap-0.5 pr-2 pl-[calc(8px+var(--studio-window-buttons,0px))]">
				{/* Looks like a search box, as Notion's: opens ⌘K. */}
				<button
					id="open-search"
					type="button"
					className="mr-1 flex h-[30px] min-w-0 flex-1 items-center gap-2 rounded-[8px] px-2 text-[13px] text-muted-foreground outline-none transition-colors hover:bg-[var(--studio-chrome-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					onClick={act.search}
				>
					<Search aria-hidden className="size-4 flex-none" />
					<span className="flex-1 truncate text-left">{t('搜索')}</span>
					<Kbd className="h-[18px] rounded-[5px] bg-[var(--studio-glass)] px-1.5 text-xs text-muted-foreground">⌘K</Kbd>
				</button>
				<ChromeButton id="new-article-secondary" title={t('新建页面')} aria-label={t('新建页面')} onClick={act.newPage}>
					<SquarePen aria-hidden />
				</ChromeButton>
				<ChromeButton id="toggle-sidebar" title={t('收起侧边栏（⌘\\）')} aria-label={t('收起侧边栏')} onClick={act.toggleSidebar}>
					<PanelLeft aria-hidden />
				</ChromeButton>
			</div>
			{/* 按意思搜 indexing in the background (semantic-index.mjs): under the search it is for, while it goes on. */}
			{indexing && (
				<div id="semantic-index-progress" className="flex items-center gap-2 px-3 pb-1.5 text-xs text-muted-foreground" title={t('按意思搜正在给笔记、资料库和 AI 对话建立索引')}>
					<span className="h-[3px] flex-1 overflow-hidden rounded-full bg-foreground/10">
						<span className="block h-full rounded-full bg-muted-foreground/50 transition-[width]" style={{ width: `${indexing.total ? Math.round((indexing.done / indexing.total) * 100) : 0}%` }} />
					</span>
					<span className="tabular-nums">{t('建立索引 {done}/{total}', { done: indexing.done, total: indexing.total })}</span>
				</div>
			)}
			<div className="sidebar-tiles grid flex-none grid-cols-4 gap-2 px-2 pt-1 pb-1">
				<div role="tablist" aria-label={t('侧边栏')} className="contents">
					<ModeTile id="sidebar-today" icon={Sun} label={t('今天')} selected={view === 'today'} onClick={() => act.showView('today')} />
					<ModeTile id="sidebar-chats" icon={MessageCircle} label={t('AI 问答')} selected={chatting} onClick={() => act.showView('chat')} />
				</div>
				<Favorites />
			</div>
			{chatting ? (
				<Conversations>
					<nav id="chat-list" aria-label={t('对话列表')} className="min-h-0 flex-1 overflow-y-auto px-2 pt-px pb-8">
						<ChatList chats={chats} chosen={chat} library={chatLibrary} />
					</nav>
				</Conversations>
			) : (
				<Divider />
			)}
			{/* The pages, as a tree (article-list.ts draws it), and a new page at their end; kept while AI 问答 lists the conversations. */}
			<div className="sidebar-scroll flex min-h-0 flex-1 flex-col overflow-y-auto" hidden={chatting}>
				<nav id="article-list" aria-label={t('页面列表')} data-host />
				<TreePeek root={pageTree} />
				<div className="flex-none px-2 pt-1 pb-6">
					<button
						id="new-article"
						type="button"
						className="flex h-[34px] w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[var(--studio-chrome-dash)] text-[13px] text-muted-foreground outline-none transition-colors hover:bg-[var(--studio-chrome-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						onClick={act.newPage}
					>
						<Plus aria-hidden className="size-3.5" />
						{t('新建页面')}
					</button>
				</div>
			</div>
			<div className="sidebar-foot flex-none px-2 pt-1 pb-2">
				<div className="flex items-center gap-0.5 pb-1">
					<FootButton id="open-table" icon={Table2} label={count ? t('全部页面（{count}）', { count }) : t('全部页面')} aria-pressed={view === 'table'} onClick={toggle('table')} />
					<FootButton id="open-drive" icon={Library} label={t('资料库')} aria-pressed={view === 'drive'} onClick={toggle('drive')} />
					{/* The 小程序 page: their list, or the one open there (mini-apps.ts). Not a toggle: from elsewhere to the app left open there, and there to their list. */}
					<FootButton id="open-apps" icon={Blocks} label={t('小程序')} aria-pressed={view === 'apps'} onClick={() => act.showView('apps')} />
					{/* The plugins' commands (ctx.commands, places: ['sidebar']): plugin-ui.ts draws them. */}
					<div id="plugin-commands" className="plugin-commands" data-host hidden />
				</div>
				<WorkspaceMenu siteTitle={siteTitle} />
			</div>
		</div>
	);
}
