import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { AlarmClock, Blocks, ChevronDown, Ellipsis, Eye, Inbox, MessageCircleQuestion, ShieldCheck, FolderUp, Newspaper, Upload, FileText, Globe, House, LayoutGrid, LayoutTemplate, Library, Sparkles, Plus, Settings, SlidersHorizontal, SquareArrowOutUpRight, SquarePen, StarOff, Table2, Trash2 } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { Kbd } from '@retainnote/ui/kbd';
import { FADE_IN } from '@retainnote/ui/motion';
import { Tip } from '@retainnote/ui/tooltip';
import { showContextMenu } from '../common/context-menu';
import { APP_KEYS, shownKey } from '../common/shortcuts';
import { keep, kept } from '../common/kept';
import { toReview } from '../common/to-review';
import { useStore } from '../common/store';
import { GroupLinks, ListSwitch, useSidebarLists } from './SidebarLists';
import { ChatList } from './ChatList';
import { useStatusOf } from './chat-ui';
import { pendingRequests } from './chat-status';
import { lookAhead } from './chat-look-ahead';
import { AssistantMenuItems, FollowUps } from './AssistantRow';
import { inbox } from '../common/inbox';
import { ICON_BUTTON, Item, PluginIcon, ROW, functionMenu } from './SidebarButtons';
import { openCustom, pinnedKeys, sidebarLayout, sidebarPlugins } from './sidebar-layout';
import { ToReviewItem } from './ToReview';
import { DevicesHere } from './DevicesHere';
import { useActions, useShell } from './shell-state';

/** Remember the two sections independently. Keep the list hosts mounted so a
 * disclosure never resets the open page, draft, tree folds or scroll position. */
function useSection(id: 'favorites' | 'article-list') {
	const key = 'retainnote.sidebar.section.' + id;
	const [expanded, setExpanded] = useState(true);
	useEffect(() => setExpanded(kept(key, true, (value) => typeof value === 'boolean')), [key]);
	const change = (next: boolean) => {
		setExpanded(next);
		keep(key, next);
	};
	return { id, expanded, change };
}

function Heading({ title, section, add, label, onAdd, onAddMore, hidden, actions }: { title: string; section: ReturnType<typeof useSection>; add?: string; label?: string; onAdd?(): void; onAddMore?(): void; hidden: boolean; actions?: ReactNode }) {
	return (
		<div className="workspace-section" hidden={hidden}>
			<h2>
				<button type="button" aria-expanded={section.expanded} aria-controls={section.id}
					onClick={() => section.change(!section.expanded)}
					onKeyDown={(event) => {
						if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
						event.preventDefault();
						section.change(event.key === 'ArrowRight');
					}}>
					{title}
					<ChevronDown aria-hidden size={14} strokeWidth={1.75} />
				</button>
			</h2>
			<span className="workspace-section-tools flex items-center gap-0.5">
				{actions}
				{onAdd && (
					<Button
						id={add}
						type="button"
						variant="ghost"
						size="icon-xs"
						className="text-muted-foreground hover:text-foreground"
						title={label}
						aria-label={label}
						onClick={onAdd}
						onContextMenu={
							onAddMore &&
							((event) => {
								event.preventDefault();
								onAddMore();
							})
						}
					>
						<Plus aria-hidden className="size-3.5" />
					</Button>
				)}
			</span>
		</div>
	);
}

/**
 * 常用: the pages starred, as rows like the page tree's, under their heading: each the page's own icon (a document's
 * for none) and its title; a click opens it (the middle button: in a tab of its own), ⋯ or the right button has what
 * can be done to it, a row dragged to another's place moves it (a line where it will land; the order is kept). The one
 * open is on. None starred: nothing.
 */
function Favorites() {
	const { favorites, slug } = useShell();
	const act = useActions();
	const [dragged, setDragged] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	const section = useSection('favorites');
	if (!favorites.length) return null;
	const place = (slug: string | null) => favorites.findIndex((page) => page.slug === slug);
	const menu = (slug: string, at: { x: number; y: number } | HTMLElement) => showContextMenu([
		{ label: t('在新标签页打开'), icon: SquareArrowOutUpRight, action: () => void act.openPage(slug, true) },
		'separator',
		{ label: t('移出常用'), icon: StarOff, action: () => act.toggleFavorite(slug) },
	], at);
	const drop = (target: string) => {
		const from = place(dragged);
		const to = place(target);
		if (dragged && from >= 0 && to >= 0 && from !== to) act.moveFavorite(dragged, from < to ? (favorites[to + 1]?.slug ?? null) : target);
		setDragged(null);
		setOver(null);
	};
	return (
		<>
			<Heading title={t('常用')} section={section} hidden={false} />
			<div id="favorites" hidden={!section.expanded}>
				{favorites.map((page) => (
					<div
						key={page.slug}
						className="favorite-item"
						data-slug={page.slug}
						data-dragged={page.slug === dragged || undefined}
						data-drop={dragged && over === page.slug && page.slug !== dragged ? (place(dragged) < place(page.slug) ? 'after' : 'before') : undefined}
						draggable
						onContextMenu={(event) => {
							event.preventDefault();
							menu(page.slug, { x: event.clientX, y: event.clientY });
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
						<button
							type="button"
							className="favorite-row"
							aria-pressed={page.slug === slug}
							title={page.title}
							onClick={() => act.openPage(page.slug)}
							onMouseDown={(event) => event.button === 1 && event.preventDefault()}
							onAuxClick={(event) => event.button === 1 && void act.openPage(page.slug, true)}
						>
							{page.icon ? <span aria-hidden className="favorite-icon">{page.icon}</span> : <FileText aria-hidden className="favorite-icon" />}
							<span className="favorite-title">{page.title}</span>
						</button>
						<button type="button" className="favorite-more" title={t('更多操作')} aria-label={t('{title} 的更多操作', { title: page.title })} onClick={(event) => menu(page.slug, event.currentTarget)}>
							<Ellipsis aria-hidden />
						</button>
					</div>
				))}
			</div>
		</>
	);
}

/** A shortcut to the original prompt, never an approval outside its context. */
function RequestInbox() {
	const { chats } = useShell();
	const act = useActions();
	const pending = useMemo(() => pendingRequests(chats ?? []), [chats]);
	if (!pending.length) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button id="request-inbox" type="button" className={ICON_BUTTON}
					title={t('待处理请求')} aria-label={t('待处理请求（{count}）', { count: pending.length })}>
					<Inbox aria-hidden size={16} strokeWidth={1.75} />
					<span aria-hidden className="request-count">{pending.length > 99 ? '99+' : pending.length}</span>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" aria-label={t('待处理请求')} className="w-72 max-w-[90vw]">
				{pending.map(chat => {
					const permission = chat.waiting === 'permission';
					const Icon = permission ? ShieldCheck : MessageCircleQuestion;
					const title = chat.title || t('新对话');
					return (
						<DropdownMenuItem key={chat.id} onSelect={() => act.openChat(chat.id)} title={title}>
							<Icon aria-hidden />
							<span className="min-w-0 flex-1 truncate">{title}</span>
							<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{permission ? t('等你批准') : t('等你回答')}</span>
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * One of the two lists in the middle of the column (the pages, the conversations). Switching goes straight to the
 * other list, no slide across: a slide over a long list takes as long as the list is long, repainting it all the way.
 * The one left is out of sight and of the keys at once; the one come to fades up in a moment (FADE_IN), so the
 * switch lands without a hard cut. Both stay in the page.
 */
function Pane({ id, label, shown, children }: { id: string; label: string; shown: boolean; children: ReactNode }) {
	return (
		<motion.div
			id={id}
			role="region"
			aria-label={label}
			initial={false}
			animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
			transition={FADE_IN}
			inert={!shown}
			className={cn('absolute inset-0 flex flex-col', !shown && 'pointer-events-none invisible')}
		>
			{children}
		</motion.div>
	);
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

/** Workspace menu at the foot of the sidebar. */
function WorkspaceMenu({ siteTitle, show }: { siteTitle: string; show(list: string): void }) {
	const { view, chats, chat } = useShell();
	const chatting = view === 'chat';
	const { statusOf, marks } = useStatusOf(chat);
	const notice = useMemo(() => !chatting && chats?.some((each) => {
		const status = statusOf(each);
		return status === 'failed' || status === 'unseen';
	}), [chatting, chats, chat, marks]);
	const { unread } = useStore(inbox);
	// Open the modal only once the menu has released focus and the Escape key.
	const after = useRef<(() => void) | null>(null);
	const act = useActions();
	const item = 'gap-2.5 [&_svg]:size-3.5 [&_svg]:text-muted-foreground';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button id="workspace-menu" type="button" variant="ghost" aria-label={siteTitle} aria-description={unread ? t('{count} 条未读', { count: unread }) : notice ? t('有待处理的对话') : undefined} title={siteTitle} className="h-8 min-w-0 flex-1 justify-start gap-2 rounded-md px-2 has-[>svg]:px-2 text-(length:--retainnote-fs-body) font-normal text-foreground hover:bg-(--retainnote-hover)">
					<img src="/favicon.svg" width={20} height={20} alt="" className="size-5 flex-none" />
					<strong className="min-w-0 truncate font-semibold">{siteTitle}</strong>
					<ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
					{unread > 0 ? <span id="assistant-unread" aria-hidden className="text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{unread > 99 ? '99+' : unread}</span> : notice && <span aria-hidden className="workspace-nav-notice" />}
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				side="top" align="start" className="w-56"
				onCloseAutoFocus={(event) => {
					if (!after.current) return;
					event.preventDefault();
					const launch = after.current;
					after.current = null;
					launch();
				}}
			>
				<DropdownMenuItem id="sidebar-pages" className={item} aria-controls="sidebar-pane-pages" aria-current={view === 'editor' ? 'page' : undefined} onSelect={() => { show('pages'); act.showView('editor'); }}>
					<House aria-hidden />
					{t('页面')}
				</DropdownMenuItem>
				<DropdownMenuItem id="sidebar-chats" className={item} aria-controls="sidebar-pane-chats" aria-current={chatting ? 'page' : undefined} aria-description={notice ? t('有待处理的对话') : undefined} onSelect={() => { show('chats'); act.showView('chat'); }}>
					<Sparkles aria-hidden />
					{t('AI 问答')}
				</DropdownMenuItem>
				<AssistantMenuItems className={item} />
				<DropdownMenuItem id="sidebar-automations" className={item} onSelect={() => { after.current = act.openAutomations; }}>
					<AlarmClock aria-hidden />
					{t('定时任务')}
				</DropdownMenuItem>
				<DropdownMenuSeparator />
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

/** The functions explicitly pinned above the lists (自定义侧栏), in the author's order; the right button takes one off. */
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

/** Keep navigation and both lists in a single resizable column. */
export function Sidebar({ siteTitle }: { siteTitle: string }) {
	const { chats, chat, chatLibrary, indexing } = useShell();
	const act = useActions();
	const sidebar = useSidebarLists();
	const chatting = sidebar.selected === 'chats';
	const searchKey = shownKey(APP_KEYS.find[0]);
	const searchShortcut = searchKey.replace(/^⌘/u, 'Meta+').replace(/^Ctrl\+/u, 'Control+');
	const pages = useSection('article-list');
	const lists = useRef<HTMLDivElement>(null);
	useSwipe(lists, chatting, (toChats) => sidebar.select(toChats ? 'chats' : 'pages'));
	// The conversation the pointer rests on read ahead: opened at once when clicked.
	const [looking] = useState(() => lookAhead((id) => act.prefetchChat(id)));
	const layout = useStore(sidebarLayout);
	const { list } = useStore(sidebarPlugins);
	const pinned = pinnedKeys(layout, list.map((entry) => entry.key));
	return (
		<div className="workbench-column">
			<div className="workspace-heading">
				<img alt="" className="mx-2 size-4 rounded-xs" src="/favicon.svg" />
				<div className="flex-1" />
				<RequestInbox />
				<Tip label={t('新建页面')} side="bottom">
					<button id="new-article-secondary" type="button" className={ICON_BUTTON} aria-label={t('新建页面')}
						onClick={act.newPage} onContextMenu={(event) => { event.preventDefault(); act.newFromTemplate(); }}>
						<SquarePen aria-hidden size={17} strokeWidth={1.8} />
					</button>
				</Tip>
			</div>
			<button id="open-search" type="button" aria-haspopup="dialog" aria-keyshortcuts={searchShortcut} aria-label={t('搜索或提问 {key}', { key: searchKey })} onClick={act.search}>
				<span className="truncate">{t('搜索或提问')}</span>
				<Kbd aria-hidden>{searchKey}</Kbd>
			</button>
			<ListSwitch lists={sidebar} />
			<FollowUps />
			{indexing && (
				<div id="semantic-index-progress" className="flex items-center gap-2 px-4 pt-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground" title={t('按意思搜正在给笔记、资料库和 AI 对话建立索引')}>
					<span className="h-[3px] flex-1 overflow-hidden rounded-full bg-accent">
						<span className="block h-full rounded-full bg-muted-foreground/50 transition-[width]" style={{ width: `${indexing.total ? Math.round((indexing.done / indexing.total) * 100) : 0}%` }} />
					</span>
					<span className="tabular-nums">{t('建立索引 {done}/{total}', { done: indexing.done, total: indexing.total })}</span>
				</div>
			)}
			<PinnedRows />
			{/* The pages and the conversations: two lists over each other, switching straight; a swipe along them goes from one to the other. */}
			<div ref={lists} className="relative mt-1 min-h-0 flex-1 overflow-hidden">
				<Pane id="sidebar-pane-pages" label={t('页面')} shown={sidebar.selected === 'pages'}>
					<Favorites />
					<Heading
						title={t('工作区')}
						section={pages}
						add="new-article"
						label={t('新建页面')}
						onAdd={() => { pages.change(true); act.newPage(); }}
						onAddMore={act.newFromTemplate}
						hidden={sidebar.selected !== 'pages'}
						actions={
							<>
								<Tip label={t('从模板新建')} side="bottom">
									<button id="new-from-template" type="button" className={ICON_BUTTON} aria-label={t('从模板新建')} onClick={act.newFromTemplate}>
										<LayoutTemplate aria-hidden className="size-3.5" strokeWidth={1.75} />
									</button>
								</Tip>
							</>
						}
					/>
					{/* The pages, as a tree: article-list.ts draws it. */}
					<nav id="article-list" aria-label={t('页面列表')} data-host hidden={sidebar.selected !== 'pages' || !pages.expanded} />
				</Pane>
				<Pane id="sidebar-pane-chats" label={t('AI 问答')} shown={chatting}>
					{/* The filter, 要你处理, 置顶, 课题, 最近, the undo bar and 「对话管理」 at the foot. */}
					<ChatList chats={chats} chosen={chat} library={chatLibrary} hidden={!chatting} looking={looking} />
				</Pane>
				<GroupLinks lists={sidebar} />
			</div>
			{/* The others with the RetainNote open (another device, another window): what each looks at, opened here on a click. */}
			<DevicesHere />
			{/* 自定义侧栏, as Notion's: which functions are pinned here, and in what order. */}
			<button type="button" id="open-sidebar-custom" onClick={openCustom}>
				<SlidersHorizontal aria-hidden size={16} strokeWidth={1.75} />
				{t('自定义侧栏')}
			</button>
			<div className="workspace-footer">
				<WorkspaceMenu siteTitle={siteTitle} show={sidebar.select} />
				<Tip label={t('设置')} side="top">
					<button type="button" id="sidebar-settings" className={ICON_BUTTON} aria-label={t('设置')} onClick={act.openSettings}>
						<Settings aria-hidden size={16} />
					</button>
				</Tip>
				<MoreMenu />
				{/* 待看 opened from the ⊞ menu (or ⌘K) opens over this foot; pinned, it opens at its row. */}
				{!pinned.includes('review') && <ToReviewItem pinned={false} />}
			</div>
		</div>
	);
}
