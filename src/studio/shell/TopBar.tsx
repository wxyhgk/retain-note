import { useEffect, useState } from 'react';
import { Blocks, ChevronLeft, ChevronRight, Ellipsis, FileText, Library, MessageCircle, Minimize2, PanelLeft, PanelRight, Search, Star, Sun, Table2, type LucideIcon } from 'lucide-react';

import { locale, t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import { showContextMenu } from '../common/context-menu';
import { timeAgo } from '../common/time-ago';
import { ChromeButton } from './ChromeButton';
import { useActions, useShell, type View } from './shell-state';

/*
 * The bar above the card, on the chrome, after ArcMD's toolbar (view.go; MIT, Copyright (c) 2026 ArcMD contributors;
 * its numbers mostly Cra's, MIT): 46px; ‹ › as a browser's; the address field (the page's path, ⌘K on a click, whether it
 * is saved at its right end, ☆); how many words; the page's menu; the right column's toggle. In 专注模式, only the title
 * and the way out, shown while the pointer is near.
 */

/** What the address field calls a view other than the article's, and its mark. */
const VIEWS: Record<Exclude<View, 'editor'>, { name: () => string; icon: LucideIcon }> = {
	today: { name: () => t('今天'), icon: Sun },
	drive: { name: () => t('资料库'), icon: Library },
	table: { name: () => t('全部页面'), icon: Table2 },
	chat: { name: () => t('AI 问答'), icon: MessageCircle },
	apps: { name: () => t('小程序'), icon: Blocks },
};

/** A page's icon in the address: its emoji, or a page drawn. */
function PageIcon({ icon }: { icon?: string }) {
	return icon ? <span className="grid size-4 flex-none place-items-center text-[14px] leading-none">{icon}</span> : <FileText aria-hidden className="size-4 flex-none text-muted-foreground" />;
}

/** Drawn again every `ms`, for what says how long ago something was. */
function useTicking(ms: number): void {
	const [, tick] = useState(0);
	useEffect(() => {
		const timer = window.setInterval(() => tick((count) => count + 1), ms);
		return () => window.clearInterval(timer);
	}, [ms]);
}

/**
 * Whether it is saved, in a word at the address's end (ArcMD's: nothing once saved, 已修改 while not yet, an error in
 * red, whole on hover); the full sentence for screen readers and the tests (#save-status).
 */
function SaveState({ text, tone }: { text: string; tone: string }) {
	const word = tone === 'dirty' || tone === 'saving' ? t('已修改') : tone === 'review' ? t('改动待审阅') : tone === 'error' ? text : '';
	return (
		<>
			{word && (
				<span className="address-state max-w-[260px] flex-none truncate text-xs text-muted-foreground data-[state=error]:text-destructive" data-state={tone} title={tone === 'error' ? text : t('改动会自动保存，⌘S 立即保存')}>
					{word}
				</span>
			)}
			<span id="save-status" className="sr-only" data-state={tone} aria-live="polite">
				{text}
			</span>
		</>
	);
}

/** The address field: where the page is (its path, each part a link with the pages under it after it), ⌘K on a click. */
function Address() {
	const { view, title, icon, status, edited, path, favorite } = useShell();
	const act = useActions();
	const article = view === 'editor';
	const shown = article ? null : VIEWS[view];
	return (
		<div
			className="address-field flex h-8 min-w-0 flex-1 cursor-text items-center gap-2 rounded-[9px] bg-[var(--studio-field)] px-3 text-[13px] transition-colors hover:bg-[var(--studio-field-hover)]"
			onClick={(event) => {
				if (!(event.target as Element).closest('button, a')) act.search();
			}}
		>
			{article ? <PageIcon icon={icon} /> : shown && <shown.icon aria-hidden className="size-4 flex-none text-muted-foreground" />}
			{/* The pages the open one is under, as ArcMD's path (parents muted); the / after each, a menu of the pages under it (as SiYuan's). */}
			{article && path.length > 0 && (
				<span className="flex min-w-0 shrink items-center overflow-hidden">
					{path.map((page) => [
						<button key={`${page.slug}:link`} type="button" className="page-path-link flex h-6 max-w-[160px] min-w-0 items-center gap-1 rounded-[6px] px-1 text-muted-foreground hover:bg-[var(--studio-chrome-hover)] hover:text-foreground" onClick={() => act.openPage(page.slug)}>
							{page.icon && <span className="text-[13px] leading-none">{page.icon}</span>}
							<span className="truncate">{page.title}</span>
						</button>,
						<button
							key={`${page.slug}:under`}
							type="button"
							className="page-path-separator grid h-6 w-3.5 flex-none place-items-center rounded-[5px] text-muted-foreground/70 hover:bg-[var(--studio-chrome-hover)] hover:text-foreground"
							aria-label={t('「{title}」下面的页面', { title: page.title })}
							onClick={(event) => showContextMenu(act.pagesUnder(page.slug).map((child) => ({ label: child.title, icon: FileText, action: () => act.openPage(child.slug) })), event.currentTarget)}
						>
							/
						</button>,
					])}
				</span>
			)}
			{/* The page's title (or the view's name): a click searches, as an address bar's. When it was edited said on hover. */}
			<button
				type="button"
				className="address-open flex h-full min-w-[48px] flex-1 items-center text-left outline-none"
				aria-label={t('搜索或打开页面（⌘K）')}
				title={article && edited !== null ? `${title}\n${t('编辑于{time}', { time: timeAgo(edited) })} · ${new Date(edited).toLocaleString(locale())}` : t('搜索或打开页面（⌘K）')}
				onClick={act.search}
			>
				{article ? (
					<strong id="breadcrumb-title" className="min-w-0 truncate font-medium text-foreground">
						{title}
					</strong>
				) : (
					<strong className="min-w-0 truncate font-medium text-foreground">{shown?.name()}</strong>
				)}
				{!article && <Search aria-hidden className="ml-auto size-3.5 text-muted-foreground/70" />}
			</button>
			{article && <SaveState text={status.text} tone={status.tone} />}
			{!article && (
				<span id="save-status" className="sr-only" data-state={status.tone} hidden>
					{status.text}
				</span>
			)}
			{article && (
				<button
					id="page-favorite"
					type="button"
					aria-pressed={favorite}
					aria-label={favorite ? t('移出常用') : t('加入常用')}
					title={favorite ? t('移出常用') : t('加入常用')}
					className="-mr-1.5 grid size-6 flex-none place-items-center rounded-[6px] text-muted-foreground/80 hover:bg-[var(--studio-chrome-hover)] hover:text-foreground aria-pressed:text-foreground"
					onClick={() => act.toggleFavorite()}
				>
					<Star aria-hidden className={cn('size-3.5', favorite && 'fill-current')} />
				</button>
			)}
		</div>
	);
}

/** The bar above the card. */
export function TopBar(_props: { siteTitle: string }) {
	const { view, sidebarCollapsed, title, edited, panelOpen, nav, focus, words } = useShell();
	const act = useActions();
	useTicking(30_000);
	const article = view === 'editor';
	if (focus)
		return (
			<div className="focus-bar flex h-full w-full items-center justify-center gap-2 px-2">
				<span className="min-w-0 truncate text-xs text-muted-foreground">{title}</span>
				<ChromeButton id="leave-focus" className="absolute right-2" title={t('退出专注模式（Esc）')} aria-label={t('退出专注模式')} onClick={act.leaveFocus}>
					<Minimize2 aria-hidden />
				</ChromeButton>
			</div>
		);
	return (
		<div className="flex h-full w-full min-w-0 items-center gap-0.5 pr-2">
			{sidebarCollapsed && (
				<ChromeButton id="show-sidebar" title={t('展开侧边栏（⌘\\）')} aria-label={t('展开侧边栏')} onClick={act.toggleSidebar}>
					<PanelLeft aria-hidden />
				</ChromeButton>
			)}
			<ChromeButton id="go-back" aria-label={t('后退')} title={t('后退（⌘[）')} disabled={!nav.back} onClick={act.back}>
				<ChevronLeft aria-hidden />
			</ChromeButton>
			<ChromeButton id="go-forward" aria-label={t('前进')} title={t('前进（⌘]）')} disabled={!nav.forward} onClick={act.forward}>
				<ChevronRight aria-hidden />
			</ChromeButton>
			<span className="w-1.5 flex-none" />
			<Address />
			<span className="w-1.5 flex-none" />
			{/* When it was edited: in the title's hover (not written in the bar all the while: fewer words); here for what reads it. */}
			<span id="edited-at" hidden title={edited === null ? '' : new Date(edited).toLocaleString(locale())}>
				{edited === null ? '' : t('编辑于{time}', { time: timeAgo(edited) })}
			</span>
			{article && words !== null && (
				<button
					id="word-count"
					type="button"
					className="h-[30px] flex-none rounded-[8px] px-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums transition-colors hover:bg-[var(--studio-chrome-hover)] hover:text-foreground max-[720px]:hidden"
					title={t('字数统计')}
					onClick={act.showWords}
				>
					{t('{count} 字', { count: words.toLocaleString('en-US') })}
				</button>
			)}
			<ChromeButton id="page-menu" aria-label={t('页面菜单')} title={t('页面菜单')} hidden={!article} onClick={(event) => act.pageMenu(event.currentTarget)}>
				<Ellipsis aria-hidden />
			</ChromeButton>
			<ChromeButton id="toggle-side-panel" aria-pressed={panelOpen} aria-label={panelOpen ? t('收起右侧面板') : t('展开右侧面板')} title={t('AI、文件与终端（⇧⌘J）')} onClick={act.togglePanel}>
				<PanelRight aria-hidden />
			</ChromeButton>
		</div>
	);
}
