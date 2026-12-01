import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Blocks, ChevronDown, Eye, FolderUp, Newspaper, Upload, FileText, Globe, House, LayoutGrid, Library, MessageCircle, Plus, Search, Settings, SlidersHorizontal, SquarePen, StarOff, Table2, Trash2, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { Kbd } from '@retainnote/ui/kbd';
import { SPRING } from '@retainnote/ui/motion';
import { Tip } from '@retainnote/ui/tooltip';
import { showContextMenu } from '../common/context-menu';
import { toReview } from '../common/to-review';
import { useStore } from '../common/store';
import { ChatList } from './ChatList';
import { lookAhead } from './chat-look-ahead';
import { Inbox } from './Inbox';
import { ICON_BUTTON, Item, PluginIcon, ROW, functionMenu } from './SidebarButtons';
import { openCustom, pinnedKeys, sidebarLayout, sidebarPlugins } from './sidebar-layout';
import { ToReviewItem } from './ToReview';
import { useActions, useShell } from './shell-state';

/** A heading over a group of the left column (常用, the pages, the conversations); with ＋ to make one, where there is. */
function Heading({ title, add, label, onAdd, onSearch, hidden }: { title: string; add?: string; label?: string; onAdd?(): void; onSearch?(): void; hidden: boolean }) {
	return (
		<div className="flex min-h-8 items-center justify-between pt-2 pr-2 pl-4" hidden={hidden}>
			<h2 className="text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{title}</h2>
			<span className="flex items-center gap-0.5">
				{onSearch && (
					<Button id="search-chats" type="button" variant="ghost" size="icon-xs" className="text-muted-foreground hover:text-foreground" title={t('搜索对话')} aria-label={t('搜索对话')} onClick={onSearch}>
						<Search aria-hidden className="size-3.5" />
					</Button>
				)}
				{onAdd && (
					<Button id={add} type="button" variant="ghost" size="icon-xs" className="text-muted-foreground hover:text-foreground" title={label} aria-label={label} onClick={onAdd}>
						<Plus aria-hidden className="size-3.5" />
					</Button>
				)}
			</span>
		</div>
	);
}

/**
 * 常用: the pages starred, as rows like the page tree's, under their heading: each the page's own icon (a document's
 * for none) and its title; a click opens it, the right button unstars it, a row dragged to another's place moves it
 * (the order is kept). The one open is on. None starred: nothing.
 */
function Favorites() {
	const { favorites, slug } = useShell();
	const act = useActions();
	const [dragged, setDragged] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	if (!favorites.length) return null;
	const drop = (target: string) => {
		const from = favorites.findIndex((page) => page.slug === dragged);
		const to = favorites.findIndex((page) => page.slug === target);
		if (dragged && from >= 0 && to >= 0 && from !== to) act.moveFavorite(dragged, from < to ? (favorites[to + 1]?.slug ?? null) : target);
		setDragged(null);
		setOver(null);
	};
	return (
		<>
			<Heading title={t('常用')} hidden={false} />
			<div id="favorites" className="grid flex-none gap-px px-2 pb-1">
				{favorites.map((page) => (
					<Button
						key={page.slug}
						type="button"
						variant="ghost"
						data-slug={page.slug}
						aria-pressed={page.slug === slug}
						draggable
						className={cn(ROW, page.slug === dragged && 'opacity-40', over === page.slug && page.slug !== dragged && 'bg-accent')}
						title={page.title}
						onClick={() => act.openPage(page.slug)}
						onContextMenu={(event) => {
							event.preventDefault();
							showContextMenu([{ label: t('移出常用'), icon: StarOff, action: () => act.toggleFavorite(page.slug) }], { x: event.clientX, y: event.clientY });
						}}
						onDragStart={(event) => {
							event.dataTransfer.effectAllowed = 'move';
							event.dataTransfer.setData('text/plain', page.title);
							setDragged(page.slug);
						}}
						onDragOver={(event) => {
							if (!dragged) return;
							event.preventDefault();
							setOver(page.slug);
						}}
						onDrop={(event) => {
							event.preventDefault();
							drop(page.slug);
						}}
						onDragEnd={() => {
							setDragged(null);
							setOver(null);
						}}
					>
						{page.icon ? <span className="grid size-3.5 place-items-center text-(length:--retainnote-fs-body) leading-none">{page.icon}</span> : <FileText aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.75} />}
						<span className="min-w-0 flex-1 truncate text-left">{page.title}</span>
					</Button>
				))}
			</div>
		</>
	);
}

/**
 * 页面 or AI 问答: what the column lists, and the middle shows; two icon buttons under the search, as Notion's home
 * and chat: the chosen one on a gray square that slides to the other (the one `layoutId`).
 */
function Mode({ id, icon: Icon, label, selected, onClick }: { id: string; icon: LucideIcon; label: string; selected: boolean; onClick(): void }) {
	return (
		<Tip label={label} side="bottom">
			<button
				id={id}
				role="tab"
				type="button"
				aria-selected={selected}
				aria-label={label}
				className={cn('relative grid size-8 place-items-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', selected ? 'text-accent-foreground' : 'text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground')}
				onClick={onClick}
			>
				{selected && <motion.span layoutId="sidebar-mode-square" transition={SPRING} className="absolute inset-0 rounded-md bg-accent" />}
				<Icon aria-hidden className={cn('relative size-4', selected && 'fill-current')} strokeWidth={1.75} />
			</button>
		</Tip>
	);
}

/**
 * One of the two lists the middle of the column slides between (the pages, the conversations): it slides out to its
 * side as the other slides in. Both stay in the page; the one left is taken out of sight and of the keys when it has
 * gone (`hide`), as a hidden list was before.
 */
function Pane({ shown, from, hide, children }: { shown: boolean; from: 'left' | 'right'; hide: boolean; children: ReactNode }) {
	return (
		<motion.div initial={false} animate={{ x: shown ? '0%' : from === 'left' ? '-100%' : '100%', opacity: shown ? 1 : 0 }} transition={SPRING} inert={!shown} className={cn('absolute inset-0 flex flex-col', !shown && 'pointer-events-none', hide && 'invisible')}>
			{children}
		</motion.div>
	);
}

/**
 * Whether the lists have stopped sliding: false from a switch until it is over. The list left is hidden then (and
 * until then drawn, so that it can slide out).
 */
function useSettled(chatting: boolean): boolean {
	const [settled, setSettled] = useState(true);
	const first = useRef(true);
	useEffect(() => {
		if (first.current) {
			first.current = false;
			return;
		}
		setSettled(false);
		const timer = window.setTimeout(() => setSettled(true), 600);
		return () => window.clearTimeout(timer);
	}, [chatting]);
	return settled;
}

/**
 * A two-finger swipe along the lists (the trackpad's sideways wheel) goes to the other space, as Arc's: past a
 * distance, once for a gesture (its momentum is the same gesture), never while a page is dragged. A sideways swipe
 * over the lists is the column's, not the browser's (back and forward).
 */
function useSwipe(host: { current: HTMLElement | null }, chatting: boolean, go: (chatting: boolean) => void): void {
	const now = useRef({ chatting, go });
	now.current = { chatting, go };
	useEffect(() => {
		const element = host.current;
		if (!element) return;
		let moved = 0;
		let locked = false;
		let idle = 0;
		const onWheel = (event: WheelEvent) => {
			if (event.ctrlKey || Math.abs(event.deltaX) < Math.abs(event.deltaY) * 1.5) return;
			event.preventDefault();
			window.clearTimeout(idle);
			idle = window.setTimeout(() => {
				moved = 0;
				locked = false;
			}, 160);
			if (locked || element.querySelector('.is-dragging-page')) return;
			moved += event.deltaX;
			if (Math.abs(moved) < 60) return;
			locked = true;
			const toChats = moved > 0;
			moved = 0;
			if (toChats !== now.current.chatting) now.current.go(toChats);
		};
		element.addEventListener('wheel', onWheel, { passive: false });
		return () => {
			element.removeEventListener('wheel', onWheel);
			window.clearTimeout(idle);
		};
	}, [host]);
}

/** The foot of the column, as Notion's workspace: the blog, the trash and the settings, in a menu. */
function WorkspaceMenu({ siteTitle }: { siteTitle: string }) {
	const act = useActions();
	const item = 'gap-2.5 [&_svg]:size-3.5 [&_svg]:text-muted-foreground';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button id="workspace-menu" type="button" variant="ghost" className="h-8 min-w-0 flex-1 justify-start gap-2 rounded-md px-2 has-[>svg]:px-2 text-(length:--retainnote-fs-body) font-normal text-foreground hover:bg-(--retainnote-hover)">
					<span className="grid size-5 flex-none place-items-center rounded-xs bg-primary text-(length:--retainnote-fs-caption) leading-none font-semibold text-primary-foreground">C</span>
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

/** What a count says at the end of a menu line. */
const Count = ({ n }: { n: number }) => (n > 0 ? <span className="ml-auto text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{n}</span> : null);

/**
 * ⊞ at the foot, as Notion's apps button: the functions that are not pinned as rows (全部页面, 资料库, 小程序, 待看
 * while there is one, the plugins' commands) in a menu; a dot on it while 待看 has something.
 */
function MoreMenu() {
	const act = useActions();
	const { view, count } = useShell();
	const { pages } = useStore(toReview);
	const layout = useStore(sidebarLayout);
	const { list } = useStore(sidebarPlugins);
	const pinned = pinnedKeys(layout, list.map((entry) => entry.key));
	const item = 'gap-2.5 [&_svg]:size-3.5 [&_svg]:text-muted-foreground';
	// 待看 opens a popover over the foot: once the menu has closed and given the keys back, not while it does.
	const after = useRef<(() => void) | null>(null);
	const plugins = list.filter((entry) => !pinned.includes(entry.key));
	return (
		<DropdownMenu>
			<Tip label={t('更多功能')} side="top">
				<DropdownMenuTrigger asChild>
					<button id="open-apps-menu" type="button" aria-label={t('更多功能')} className={ICON_BUTTON}>
						<LayoutGrid aria-hidden className="size-4" strokeWidth={1.75} />
						{pages.length > 0 && <span aria-hidden className="absolute top-0.5 right-0.5 size-[7px] rounded-full bg-foreground ring-2 ring-(--retainnote-sidebar)" />}
					</button>
				</DropdownMenuTrigger>
			</Tip>
			<DropdownMenuContent
				side="top"
				align="end"
				className="w-52"
				onCloseAutoFocus={(event) => {
					if (!after.current) return;
					event.preventDefault();
					after.current();
					after.current = null;
				}}
			>
				{!pinned.includes('table') && (
					<DropdownMenuItem id="open-table" className={item} onSelect={() => act.showView(view === 'table' ? 'editor' : 'table')}>
						<Table2 aria-hidden />
						{t('全部页面')}
						<Count n={count} />
					</DropdownMenuItem>
				)}
				{!pinned.includes('drive') && (
					<DropdownMenuItem id="open-drive" className={item} onSelect={() => act.showView(view === 'drive' ? 'editor' : 'drive')}>
						<Library aria-hidden />
						{t('资料库')}
					</DropdownMenuItem>
				)}
				{!pinned.includes('apps') && (
					<DropdownMenuItem id="open-apps" className={item} onSelect={() => act.showView('apps')}>
						<Blocks aria-hidden />
						{t('小程序')}
					</DropdownMenuItem>
				)}
				{pages.length > 0 && !pinned.includes('review') && (
					<DropdownMenuItem
						id="open-to-review"
						className={item}
						onSelect={() => {
							after.current = () => toReview.set({ open: true });
						}}
					>
						<Eye aria-hidden />
						{t('待看')}
						<Count n={pages.length} />
					</DropdownMenuItem>
				)}
				{plugins.length > 0 && <DropdownMenuSeparator />}
				{plugins.map((command) => (
					<DropdownMenuItem key={command.key} data-command={command.key} className={item} onSelect={command.run}>
						<PluginIcon icon={command.icon} className="size-3.5 text-muted-foreground" />
						{command.label}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The functions pinned under the two tabs (自定义侧栏), Notion-style rows in the author's order; the right button takes one off. */
function PinnedRows() {
	const act = useActions();
	const { view, count } = useShell();
	const layout = useStore(sidebarLayout);
	const { list } = useStore(sidebarPlugins);
	const keys = pinnedKeys(layout, list.map((entry) => entry.key));
	const toggle = (to: 'drive' | 'table') => () => act.showView(view === to ? 'editor' : to);
	const menu = (key: string) => ({ onContextMenu: (event: MouseEvent) => functionMenu(key, event) });
	return (
		<div id="sidebar-pinned" className="grid gap-px px-2 pt-1" hidden={!keys.length}>
			{keys.map((key) => {
				if (key === 'table')
					return (
						<Item key={key} id="open-table" icon={Table2} count={count} aria-pressed={view === 'table'} onClick={toggle('table')} {...menu(key)}>
							{t('全部页面')}
						</Item>
					);
				if (key === 'drive')
					return (
						<Item key={key} id="open-drive" icon={Library} aria-pressed={view === 'drive'} onClick={toggle('drive')} {...menu(key)}>
							{t('资料库')}
						</Item>
					);
				if (key === 'apps')
					return (
						// Not a toggle: from elsewhere to the app left open there, and there to their list (mini-apps.ts).
						<Item key={key} id="open-apps" icon={Blocks} aria-pressed={view === 'apps'} onClick={() => act.showView('apps')} {...menu(key)}>
							{t('小程序')}
						</Item>
					);
				if (key === 'review') return <ToReviewItem key={key} pinned />;
				const command = list.find((entry) => entry.key === key);
				if (!command) return null;
				return (
					<Button key={key} type="button" variant="ghost" data-command={key} className={ROW} onClick={command.run} {...menu(key)}>
						<PluginIcon icon={command.icon} className="size-3.5 text-muted-foreground" />
						<span className="min-w-0 flex-1 truncate text-left">{command.label}</span>
					</Button>
				);
			})}
		</div>
	);
}

/**
 * The left column, as Notion's: the inbox and 新建页面 at the top, the search box, the two icon tabs (页面, AI 问答);
 * what the author pinned (自定义侧栏), the pages starred, then the pages (the tree, article-list.ts draws it) or the
 * conversations of AI 问答; 自定义侧栏, and at the foot the workspace's menu and ⊞ (the other functions).
 */
export function Sidebar({ siteTitle }: { siteTitle: string }) {
	const { view, chats, chat, chatLibrary, chatUndo, indexing } = useShell();
	const act = useActions();
	const chatting = view === 'chat';
	const settled = useSettled(chatting);
	const lists = useRef<HTMLDivElement>(null);
	useSwipe(lists, chatting, (toChats) => act.showView(toChats ? 'chat' : 'editor'));
	// The conversation the pointer rests on read ahead: opened at once when clicked.
	const [looking] = useState(() => lookAhead((id) => act.prefetchChat(id)));
	const layout = useStore(sidebarLayout);
	const { list } = useStore(sidebarPlugins);
	const pinnedReview = pinnedKeys(layout, list.map((entry) => entry.key)).includes('review');
	return (
		<>
			{/* The top row: 消息 (common/inbox.ts) and 新建页面, at its right, as Notion's. */}
			<div className="flex items-center justify-end gap-0.5 px-2 pt-2">
				<Inbox />
				<Tip label={t('新建页面')} side="bottom">
					<button id="new-article-secondary" type="button" className={ICON_BUTTON} aria-label={t('新建页面')} onClick={act.newPage}>
						<SquarePen aria-hidden className="size-4" strokeWidth={1.75} />
					</button>
				</Tip>
			</div>
			{/* 搜索, a box as Notion's: opens ⌘K. */}
			<div className="px-2 pt-1.5">
				<button id="open-search" type="button" aria-label={t('搜索')} className="flex h-8 w-full items-center gap-2 rounded-md border border-border bg-background pr-1.5 pl-2.5 text-left text-(length:--retainnote-fs-body) text-muted-foreground outline-none transition-colors hover:bg-(--retainnote-hover) focus-visible:ring-2 focus-visible:ring-ring/40" onClick={act.search}>
					<span className="min-w-0 flex-1 truncate">{t('搜索或提问')}</span>
					<Kbd className="h-5 rounded-xs bg-(--retainnote-hover) px-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">⌘K</Kbd>
				</button>
			</div>
			{/* 按意思搜 indexing in the background (semantic-index.mjs): under the search it is for, while it goes on. */}
			{indexing && (
				<div id="semantic-index-progress" className="flex items-center gap-2 px-4 pt-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground" title={t('按意思搜正在给笔记、资料库和 AI 对话建立索引')}>
					<span className="h-[3px] flex-1 overflow-hidden rounded-full bg-accent">
						<span className="block h-full rounded-full bg-muted-foreground/50 transition-[width]" style={{ width: `${indexing.total ? Math.round((indexing.done / indexing.total) * 100) : 0}%` }} />
					</span>
					<span className="tabular-nums">{t('建立索引 {done}/{total}', { done: indexing.done, total: indexing.total })}</span>
				</div>
			)}
			{/* 页面 / AI 问答: the two spaces. */}
			<div className="flex gap-0.5 px-2 pt-2" role="tablist" aria-orientation="horizontal" aria-label={t('侧边栏')}>
				<Mode id="sidebar-pages" icon={House} label={t('页面')} selected={!chatting} onClick={() => act.showView('editor')} />
				<Mode id="sidebar-chats" icon={MessageCircle} label={t('AI 问答')} selected={chatting} onClick={() => act.showView('chat')} />
			</div>
			<PinnedRows />
			{/* The pages and the conversations: two lists side by side that slide; a swipe along them goes from one to the other. */}
			<div ref={lists} className="relative mt-1 min-h-0 flex-1 overflow-hidden">
				<Pane shown={!chatting} from="left" hide={chatting && settled}>
					<Favorites />
					<Heading title={t('页面')} add="new-article" label={t('新建页面')} onAdd={act.newPage} hidden={chatting && settled} />
					{/* The pages, as a tree: article-list.ts draws it. */}
					<nav id="article-list" aria-label={t('页面列表')} data-host hidden={chatting && settled} />
				</Pane>
				<Pane shown={chatting} from="right" hide={!chatting && settled}>
					<Heading title={t('对话')} add="new-chat" label={t('新建对话')} onAdd={act.newChat} onSearch={act.searchChats} hidden={!chatting && settled} />
					<nav id="chat-list" aria-label={t('对话列表')} className="min-h-0 flex-1 overflow-y-auto px-2 pt-px pb-8" hidden={!chatting && settled} {...looking}>
						<ChatList chats={chats} chosen={chat} library={chatLibrary} />
					</nav>
					{/* What was just done to a conversation (deleted, archived), undoable a while: under the list, never over it. */}
					{chatting && chatUndo && (
						<div className="chat-undo mx-2 mt-1 flex h-8 flex-none items-center gap-2 rounded-sm bg-(--retainnote-hover) pr-1 pl-2.5 text-(length:--retainnote-fs-caption) text-muted-foreground" role="status">
							<span className="min-w-0 flex-1 truncate">{chatUndo.text}</span>
							<button type="button" className="chat-undo-button flex-none rounded-xs px-1.5 py-0.5 font-medium text-foreground hover:bg-(--retainnote-pressed)" onClick={chatUndo.undo}>
								{t('撤销')}
							</button>
						</div>
					)}
				</Pane>
			</div>
			{/* 自定义侧栏, as Notion's: which functions are pinned here, and in what order. */}
			<div className="px-2 pb-1">
				<Item id="open-sidebar-custom" icon={SlidersHorizontal} className="text-muted-foreground" onClick={openCustom}>
					{t('自定义侧栏')}
				</Item>
			</div>
			<div className="relative flex items-center gap-1 border-t border-border px-2 py-1.5">
				<WorkspaceMenu siteTitle={siteTitle} />
				<MoreMenu />
				{/* 待看 opened from the ⊞ menu (or ⌘K) opens over this foot; pinned, it opens at its row. */}
				{!pinnedReview && <ToReviewItem pinned={false} />}
			</div>
		</>
	);
}
