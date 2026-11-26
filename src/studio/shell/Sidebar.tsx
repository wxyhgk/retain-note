import type { ComponentProps, ReactNode } from 'react';
import { motion } from 'motion/react';
import { Blocks, ChevronDown, FolderUp, Newspaper, Upload, FileText, Globe, Library, Plus, Search, Settings, SquarePen, StarOff, Table2, Trash2, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import { Button } from '@studio/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@studio/ui/dropdown-menu';
import { Kbd } from '@studio/ui/kbd';
import { SPRING } from '@studio/ui/motion';
import { showContextMenu } from '../common/context-menu';
import { ChatList } from './ChatList';
import { Inbox } from './Inbox';
import { Tile } from './Tile';
import { ToReviewItem } from './ToReview';
import { useActions, useShell } from './shell-state';

/**
 * A line of the left column, as Notion's: an icon, what it does, what is at its end (`end`: a key, shown on
 * hover); `href` makes it a link. 30px high, 6px round, its icon a quiet gray.
 */
const ROW = 'group/row h-[30px] w-full justify-start gap-2 rounded-md px-2 has-[>svg]:px-2 text-[14px] font-normal text-foreground hover:bg-[var(--studio-fill)] aria-pressed:bg-[var(--studio-fill-2)] aria-selected:bg-[var(--studio-fill-2)] aria-selected:text-[rgb(var(--black))]';

function Item({ icon: Icon, href, end, children, className, ...props }: { icon: LucideIcon; href?: string; end?: ReactNode; children: ReactNode } & ComponentProps<'button'>) {
	const look = cn(ROW, className);
	const inside = (
		<>
			<Icon aria-hidden className="size-[18px] text-muted-foreground" strokeWidth={1.75} />
			<span className="min-w-0 flex-1 truncate text-left">{children}</span>
			{end}
		</>
	);
	if (href)
		return (
			<Button asChild variant="ghost" className={look}>
				<a href={href}>{inside}</a>
			</Button>
		);
	return (
		<Button type="button" variant="ghost" className={look} {...props}>
			{inside}
		</Button>
	);
}

/** A heading over a group of the left column (常用, the pages, the conversations); with ＋ to make one, where there is. */
function Heading({ title, add, label, onAdd, onSearch, hidden }: { title: string; add?: string; label?: string; onAdd?(): void; onSearch?(): void; hidden: boolean }) {
	return (
		<div className="flex min-h-8 items-center justify-between pt-2 pr-[11px] pl-[15px]" hidden={hidden}>
			<h2 className="text-[12px] font-medium text-muted-foreground">{title}</h2>
			<span className="flex items-center gap-0.5">
				{onSearch && (
					<Button id="search-chats" type="button" variant="ghost" size="icon-xs" className="text-muted-foreground hover:text-foreground" title={t('搜索对话')} aria-label={t('搜索对话')} onClick={onSearch}>
						<Search aria-hidden className="size-3.5" />
					</Button>
				)}
				{onAdd && (
					<Button id={add} type="button" variant="ghost" size="icon-xs" className="text-muted-foreground hover:text-foreground" title={label} aria-label={label} onClick={onAdd}>
						<Plus aria-hidden className="size-4" />
					</Button>
				)}
			</span>
		</div>
	);
}

/** 常用: the pages starred, each opened with a click; its menu (the right button) to unstar it. */
function Favorites({ hidden }: { hidden: boolean }) {
	const { favorites } = useShell();
	const act = useActions();
	if (!favorites.length) return null;
	return (
		<>
			<Heading title={t('常用')} hidden={hidden} />
			<div id="favorites" className="grid gap-px px-[7px] pb-1" hidden={hidden}>
				{favorites.map((page) => (
					<Button
						key={page.slug}
						type="button"
						variant="ghost"
						data-slug={page.slug}
						className="h-8 w-full justify-start gap-2.5 rounded-lg px-2 has-[>svg]:px-2 text-[14px] font-normal text-foreground hover:bg-[var(--studio-fill)]"
						title={page.title}
						onClick={() => act.openPage(page.slug)}
						onContextMenu={(event) => {
							event.preventDefault();
							showContextMenu([{ label: t('移出常用'), icon: StarOff, action: () => act.toggleFavorite(page.slug) }], { x: event.clientX, y: event.clientY });
						}}
					>
						{page.icon ? <span className="grid size-4 place-items-center text-[15px] leading-none">{page.icon}</span> : <FileText aria-hidden className="size-4 text-muted-foreground" />}
						<span className="min-w-0 flex-1 truncate text-left">{page.title}</span>
					</Button>
				))}
			</div>
		</>
	);
}

/**
 * 页面 or AI 问答: what the column lists, and the middle shows; one segment of a two-segment switch, the chosen one a
 * raised pill that slides to the other (the one `layoutId`).
 */
function Mode({ id, label, selected, onClick }: { id: string; label: string; selected: boolean; onClick(): void }) {
	return (
		<button
			id={id}
			role="tab"
			type="button"
			aria-selected={selected}
			aria-label={label}
			className={cn('relative h-7 min-w-0 flex-1 rounded-[7px] text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', selected ? 'font-medium text-[rgb(var(--black))]' : 'font-normal text-muted-foreground hover:text-foreground')}
			onClick={onClick}
		>
			{selected && <motion.span layoutId="sidebar-mode-pill" transition={SPRING} className="absolute inset-0 rounded-[7px] bg-[var(--surface)] shadow-[var(--studio-shadow-sm)] dark:bg-[var(--studio-fill-3)]" />}
			<span className="relative truncate">{label}</span>
		</button>
	);
}

/** The foot of the column, as Notion's workspace: the blog, the trash, the plugins and the settings, in a menu. */
function WorkspaceMenu({ siteTitle }: { siteTitle: string }) {
	const act = useActions();
	const item = 'gap-2.5 text-xs [&_svg]:size-[15px] [&_svg]:text-muted-foreground';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button id="workspace-menu" type="button" variant="ghost" className="h-9 w-full justify-start gap-2 rounded-lg px-2 has-[>svg]:px-2 text-[14px] font-normal text-foreground hover:bg-[var(--studio-fill)]">
					<span className="grid size-5 flex-none place-items-center rounded-[5px] bg-primary text-[10px] font-extrabold text-primary-foreground">C</span>
					<strong className="min-w-0 truncate font-semibold">{siteTitle}</strong>
					<ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
				</Button>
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

/**
 * The left column, as Notion's: search and the other views at the top; the pages (the tree, article-list.ts draws it)
 * or the conversations of AI 问答; the workspace's menu (the blog, the trash, the plugins, the settings) at the foot.
 */
export function Sidebar({ siteTitle }: { siteTitle: string }) {
	const { view, chats, chat, chatLibrary, chatUndo, count, indexing } = useShell();
	const act = useActions();
	const chatting = view === 'chat';
	const toggle = (to: 'drive' | 'table') => () => act.showView(view === to ? 'editor' : to);
	return (
		<>
			<div className="flex items-center gap-1 px-[7px] pt-2 pb-px">
				{/* 搜索, a line as Notion's: opens ⌘K (its key shown on hover). */}
				<Item id="open-search" icon={Search} className="flex-1" onClick={act.search} end={<Kbd className="h-[18px] rounded-[5px] px-1.5 text-xs text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100">⌘K</Kbd>}>
					{t('搜索')}
				</Item>
				<Button id="new-article-secondary" type="button" variant="ghost" size="icon-sm" className="size-[30px] flex-none rounded-md text-muted-foreground hover:bg-[var(--studio-fill)] hover:text-foreground" title={t('新建页面')} aria-label={t('新建页面')} onClick={act.newPage}>
					<SquarePen aria-hidden className="size-[18px]" strokeWidth={1.75} />
				</Button>
			</div>
			{/* 按意思搜 indexing in the background (semantic-index.mjs): under the search it is for, while it goes on. */}
			{indexing && (
				<div id="semantic-index-progress" className="flex items-center gap-2 px-[15px] pb-1.5 text-xs text-muted-foreground" title={t('按意思搜正在给笔记、资料库和 AI 对话建立索引')}>
					<span className="h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--studio-fill-2)]">
						<span className="block h-full rounded-full bg-muted-foreground/50 transition-[width]" style={{ width: `${indexing.total ? Math.round((indexing.done / indexing.total) * 100) : 0}%` }} />
					</span>
					<span className="tabular-nums">{t('建立索引 {done}/{total}', { done: indexing.done, total: indexing.total })}</span>
				</div>
			)}
			{/* The other views, as tiles (Arc's pinned ones); the plugins' commands and 待看 join them. */}
			<div className="grid grid-cols-[repeat(auto-fit,minmax(40px,1fr))] gap-1 px-[7px] pt-1.5">
				{/* How many pages, said on hover, not a badge: a badge is for what is new to look at (消息, 待看). */}
				<Tile id="open-table" icon={Table2} name={t('全部页面')} tip={count ? t('全部页面 · {count} 页', { count }) : undefined} aria-pressed={view === 'table'} onClick={toggle('table')} />
				<Tile id="open-drive" icon={Library} name={t('资料库')} aria-pressed={view === 'drive'} onClick={toggle('drive')} />
				{/* The 小程序 page: their list, or the one open there (mini-apps.ts). */}
				{/* Not a toggle: from elsewhere to the app left open there, and there to their list. */}
				<Tile id="open-apps" icon={Blocks} name={t('小程序')} aria-pressed={view === 'apps'} onClick={() => act.showView('apps')} />
				{/* 消息: what the Studio told the author of (common/inbox.ts), as Notion's 收件箱. */}
				<Inbox />
				{/* 待看: the pages an AI made or changed, not yet looked at (common/to-review.ts); there while there is one. */}
				<ToReviewItem />
				{/* The plugins' commands (ctx.commands, places: ['sidebar']): plugin-ui.ts draws them, as tiles of this grid. */}
				<div id="plugin-commands" className="plugin-commands" data-host hidden />
			</div>
			{/* 页面 / AI 问答: a two-segment switch. */}
			<div className="px-[7px] pt-2 pb-1">
				<div className="flex gap-0.5 rounded-[9px] bg-[var(--studio-fill)] p-0.5" role="tablist" aria-orientation="horizontal" aria-label={t('侧边栏')}>
					<Mode id="sidebar-pages" label={t('页面')} selected={!chatting} onClick={() => act.showView('editor')} />
					<Mode id="sidebar-chats" label={t('AI 问答')} selected={chatting} onClick={() => act.showView('chat')} />
				</div>
			</div>
			<Favorites hidden={chatting} />
			<Heading title={t('页面')} add="new-article" label={t('新建页面')} onAdd={act.newPage} hidden={chatting} />
			{/* The pages, as a tree: article-list.ts draws it. */}
			<nav id="article-list" aria-label={t('页面列表')} data-host hidden={chatting} />
			<Heading title={t('对话')} add="new-chat" label={t('新建对话')} onAdd={act.newChat} onSearch={act.searchChats} hidden={!chatting} />
			<nav id="chat-list" aria-label={t('对话列表')} className="min-h-0 flex-1 overflow-y-auto px-[7px] pt-px pb-8" hidden={!chatting}>
				<ChatList chats={chats} chosen={chat} library={chatLibrary} />
			</nav>
			{/* What was just done to a conversation (deleted, archived), undoable a while: under the list, never over it. */}
			{chatting && chatUndo && (
				<div className="chat-undo mx-[7px] mt-1 flex h-8 flex-none items-center gap-2 rounded-md bg-[var(--studio-fill)] pr-1 pl-2.5 text-xs text-muted-foreground" role="status">
					<span className="min-w-0 flex-1 truncate">{chatUndo.text}</span>
					<button type="button" className="chat-undo-button flex-none rounded px-1.5 py-0.5 font-medium text-foreground hover:bg-[var(--studio-fill-3)]" onClick={chatUndo.undo}>
						{t('撤销')}
					</button>
				</div>
			)}
			<div className="px-[7px] py-1.5">
				<WorkspaceMenu siteTitle={siteTitle} />
			</div>
		</>
	);
}
