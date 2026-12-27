import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Ellipsis, ExternalLink, FileText, History, PanelLeft, PanelRight, Star, UsersRound } from '@blog/icons/index.ts';

import { locale, t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { showContextMenu } from '../common/context-menu';
import { timeAgo } from '../common/time-ago';
import { useActions, useShell, type ShellActions, type View, type VisitShown } from './shell-state';
import { PageStrip } from './PageStrip';
import { PageBreadcrumb } from './PageBreadcrumb';
import { APP_KEYS } from '../common/shortcuts';
import { toggleSidebar } from './sidebar-edge';
import { SIDEBAR_KEY } from './sidebar-sizes';
import { keyHint } from '@blog/editor-kit/key-hint.ts';

/** What the bar calls a view other than the article's. */
function viewName(view: Exclude<View, 'editor'>): string {
	const names: Record<Exclude<View, 'editor'>, string> = { drive: t('资料库'), table: t('全部页面'), chat: t('AI 问答'), apps: t('小程序') };
	return names[view];
}

/** `tip`, `keys`: what it does and its key, said beside it (Tips.tsx). */
function IconButton({ className, tip, keys, ...props }: ComponentProps<'button'> & { tip: string; keys?: string }) {
	return <Button type="button" variant="ghost" size="icon-sm" data-tip={tip} data-tip-keys={keys} aria-label={tip} className={cn('text-muted-foreground hover:text-foreground aria-pressed:text-foreground data-menu-open:text-foreground disabled:opacity-40', className)} {...props} />;
}

// From Kettu: src/renderer/src/features/shell/back-forward.tsx (adapted): ‹ and › step as they did; held down (as a
// browser's), right-clicked or ↓ on them, they list the pages they can go to, nearest first, then 全部历史….

/** How long ‹ or › is held before it lists its pages, as a browser's does. */
const HOLD_MS = 450;
/** How many pages its list names; 全部历史 has the rest. */
const MENU_PLACES = 12;

/** ‹'s or ›'s pages, under it: each its icon, its title as it is now, when it was left; then 全部历史…. */
function showPlaces(places: VisitShown[], act: ShellActions, anchor: HTMLElement): void {
	showContextMenu(
		[
			...places.slice(0, MENU_PLACES).map((place) => ({ label: place.title, icon: place.icon || FileText, hint: timeAgo(place.at), action: () => act.goToPlace(place) })),
			'separator' as const,
			{ label: t('全部历史…'), icon: History, action: act.showVisits },
		],
		anchor,
	);
}

/** ‹ or ›: a click steps; held, right-clicked or ↓, its pages listed. */
function HistoryButton({ direction }: { direction: 'back' | 'forward' }) {
	const { nav, visits } = useShell();
	const act = useActions();
	const hold = useRef<number | undefined>(undefined);
	/** Set when holding listed the pages, so that letting go does not step too. */
	const held = useRef(false);
	useEffect(() => () => window.clearTimeout(hold.current), []);
	const release = () => window.clearTimeout(hold.current);
	const back = direction === 'back';
	const label = back ? t('后退') : t('前进');
	const next = visits[direction][0];
	const keys = keyHint(back ? APP_KEYS.back : APP_KEYS.forward);
	return (
		<IconButton
			id={back ? 'go-back' : 'go-forward'}
			aria-label={label}
			aria-haspopup="menu"
			tip={next ? (back ? t('后退到「{title}」', { title: next.title }) : t('前进到「{title}」', { title: next.title })) : label}
			keys={keys}
			data-tip-more={t('按住或右键：最近去过的页面')}
			disabled={!nav[direction]}
			onPointerDown={(event) => {
				held.current = false;
				if (event.button !== 0) return;
				const anchor = event.currentTarget;
				release();
				hold.current = window.setTimeout(() => {
					held.current = true;
					showPlaces(visits[direction], act, anchor);
				}, HOLD_MS);
			}}
			onPointerUp={release}
			onPointerLeave={release}
			onClick={() => {
				if (held.current) held.current = false;
				else if (back) act.back();
				else act.forward();
			}}
			onContextMenu={(event) => {
				event.preventDefault();
				release();
				showPlaces(visits[direction], act, event.currentTarget);
			}}
			onKeyDown={(event) => {
				if (event.key !== 'ArrowDown') return;
				event.preventDefault();
				showPlaces(visits[direction], act, event.currentTarget);
			}}
		>
			{back ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />}
		</IconButton>
	);
}

/** Drawn again every `ms`, for what says how long ago something was. */
function useTicking(ms: number): void {
	const [, tick] = useState(0);
	useEffect(() => {
		const timer = window.setInterval(() => tick((count) => count + 1), ms);
		return () => window.clearInterval(timer);
	}, [ms]);
}

/** The bar above the middle: the sidebar's toggle, where one is, when the article was edited and saved, its menu, the right column's toggle. */
export function TopBar() {
	const { view, slug, sidebarCollapsed, title, status, edited, articleHref, panelOpen, toolsOpen, favorite, chatManage } = useShell();
	/** 对话管理 in place of the conversation: its name here, not the conversation's (nor its buttons). */
	const managing = view === 'chat' && Boolean(chatManage);
	const rightOpen = view === 'chat' && !managing ? toolsOpen || panelOpen : panelOpen;
	const act = useActions();
	useTicking(30_000);
	const article = view === 'editor';
	return (
		<>
			<div className="bar-navigation flex min-w-0 items-center gap-1 text-(length:--retainnote-fs-ui)">
				{/* At the window's own left corner, the column open or folded (workbench-nav.css): pressed twice, it is there both times. */}
				<div className="bar-start">
					<IconButton
						id="toggle-sidebar"
						tip={sidebarCollapsed ? t('展开侧边栏') : t('收起侧边栏')}
						keys={keyHint(SIDEBAR_KEY)}
						aria-pressed={sidebarCollapsed}
						onClick={toggleSidebar}
					>
						<PanelLeft aria-hidden />
					</IconButton>
					<HistoryButton direction="back" />
					<HistoryButton direction="forward" />
				</div>
				<PageStrip />
			</div>
			<div className="bar-path flex min-w-0 flex-1 items-center gap-1 text-(length:--retainnote-fs-ui)">
				{article && (
					<>
						<span id="breadcrumb-title" className="sr-only" aria-hidden>
							{title}
						</span>
						<PageBreadcrumb />
					</>
				)}
				{!article && view !== 'chat' && <strong className="truncate text-(length:--retainnote-fs-body) font-medium">{viewName(view)}</strong>}
				{managing && <strong id="chat-manager-title" className="truncate px-1 text-(length:--retainnote-fs-body) font-medium">{t('对话管理')}</strong>}
				{/* AI 问答: the conversation's title, put here by the AI panel (ai/panel/AiPanel.tsx): one bar, not two. */}
				<span id="chat-bar-title" className="chat-bar-title" data-host data-empty={viewName('chat')} hidden={view !== 'chat' || managing} />
			</div>
			<div className="flex flex-none items-center gap-1">
				<span id="edited-at" className="text-(length:--retainnote-fs-caption) whitespace-nowrap text-muted-foreground opacity-85" title={edited === null ? '' : new Date(edited).toLocaleString(locale())} hidden={!article}>
					{edited === null ? '' : t('编辑于{time}', { time: timeAgo(edited) })}
				</span>
				{/* Saved and saving are quiet; unsaved edits, reviews and save errors stay visible, including in narrow windows. */}
				<span
					id="save-status"
					className={cn('min-w-0 max-w-[230px] truncate text-(length:--retainnote-fs-caption) text-muted-foreground data-[state=dirty]:text-(--retainnote-attention) data-[state=error]:text-destructive max-[720px]:max-w-[130px]', status.tone === 'saved' || status.tone === 'saving' ? 'sr-only' : '')}
					data-state={status.tone}
					title={status.text || t('改动会自动保存，⌘S 立即保存')}
					aria-live="polite"
					hidden={!article}
				>
					{status.text}
				</span>
				<Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground max-[720px]:hidden">
					<a id="open-article" href={articleHref} target="_blank" hidden={!article} data-tip={t('在博客上打开')} aria-label={t('在博客上打开')}>
						<ExternalLink aria-hidden />
					</a>
				</Button>
				{article && slug && typeof location !== 'undefined' && location.protocol === 'http:' && (
					<Button id="share-page" variant="ghost" size="sm" aria-label={t('共享页面')} data-tip={t('共享页面')} aria-haspopup="dialog" onClick={() => act.sharePage()}>
						{/* The word alone, as Notion's; its icon where there is no room for the word. */}
						<UsersRound aria-hidden className="min-[721px]:hidden" /><span className="max-[720px]:hidden">{t('共享')}</span>
					</Button>
				)}
				<IconButton id="page-favorite" className="aria-pressed:text-(--warning) aria-pressed:hover:text-(--warning)" aria-pressed={favorite} tip={favorite ? t('移出常用') : t('加入常用')} hidden={!article} onClick={() => act.toggleFavorite()}>
					<Star aria-hidden className={favorite ? 'fill-current' : ''} />
				</IconButton>
				{/* AI 问答: the panel's 对话记录, 新对话 and ···, put here by it as its title is. */}
				<div id="chat-bar-actions" className="chat-bar-actions" data-host hidden={view !== 'chat' || managing} />
				<IconButton id="chat-split" hidden={view !== 'chat' || managing} tip={t('对话分屏')} aria-haspopup="menu">
					<Columns2 aria-hidden />
				</IconButton>
				{article && (
					<IconButton id="page-menu" tip={t('页面菜单')} aria-haspopup="menu" onClick={(event) => act.pageMenu(event.currentTarget)}>
						<Ellipsis aria-hidden />
					</IconButton>
				)}
				{/* At the window's right corner, as the left column's is at its left. In AI 问答, the tools beside the conversation. */}
				<IconButton id="toggle-side-panel" className="aria-pressed:bg-(--retainnote-pressed)" aria-pressed={rightOpen} tip={rightOpen ? t('收起右侧面板') : t('展开右侧面板')} onClick={act.togglePanel}>
					<PanelRight aria-hidden />
				</IconButton>
			</div>
		</>
	);
}
