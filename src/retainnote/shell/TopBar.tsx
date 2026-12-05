import { useEffect, useState, type ComponentProps } from 'react';
import { ChevronLeft, ChevronRight, Ellipsis, ExternalLink, FileText, PanelLeft, PanelRight, Star } from 'lucide-react';

import { locale, t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { showContextMenu } from '../common/context-menu';
import { timeAgo } from '../common/time-ago';
import { useActions, useShell, type View } from './shell-state';
import { toggleSidebar } from './sidebar-edge';
import { SIDEBAR_KEY } from './sidebar-sizes';
import { keyHint } from '@blog/editor-kit/key-hint.ts';

/** What the bar calls a view other than the article's. */
function viewName(view: Exclude<View, 'editor'>): string {
	const names: Record<Exclude<View, 'editor'>, string> = { drive: t('资料库'), table: t('全部页面'), chat: t('AI 问答'), apps: t('小程序') };
	return names[view];
}

function IconButton({ className, ...props }: ComponentProps<'button'>) {
	return <Button type="button" variant="ghost" size="icon-sm" className={cn('size-7 text-muted-foreground hover:text-foreground aria-pressed:text-foreground [&_svg]:size-4', className)} {...props} />;
}

/** A page's icon in the bar: its emoji, or a page drawn. */
function PageIcon({ icon }: { icon?: string }) {
	return icon ? <span className="grid size-4 flex-none place-items-center text-(length:--retainnote-fs-body) leading-none">{icon}</span> : <FileText aria-hidden className="size-4 flex-none text-muted-foreground" />;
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
export function TopBar({ siteTitle }: { siteTitle: string }) {
	const { view, sidebarCollapsed, title, icon, status, edited, articleHref, panelOpen, nav, path, favorite, chatManage } = useShell();
	/** 对话管理 in place of the conversation: its name here, not the conversation's (nor its buttons). */
	const managing = view === 'chat' && Boolean(chatManage);
	const act = useActions();
	useTicking(30_000);
	const article = view === 'editor';
	return (
		<>
			<div className="flex min-w-0 items-center gap-1 text-(length:--retainnote-fs-ui)">
				<IconButton
					id="toggle-sidebar"
					aria-label={sidebarCollapsed ? t('展开侧边栏') : t('收起侧边栏')}
					title={`${sidebarCollapsed ? t('展开侧边栏') : t('收起侧边栏')} (${keyHint(SIDEBAR_KEY)})`}
					aria-pressed={sidebarCollapsed}
					onClick={toggleSidebar}
				>
					<PanelLeft aria-hidden />
				</IconButton>
				<IconButton id="go-back" aria-label={t('后退')} title={t('后退')} disabled={!nav.back} onClick={act.back}>
					<ChevronLeft aria-hidden />
				</IconButton>
				<IconButton id="go-forward" aria-label={t('前进')} title={t('前进')} disabled={!nav.forward} onClick={act.forward} className="mr-1">
					<ChevronRight aria-hidden />
				</IconButton>
				{/* The pages the open one is under, as Notion's path, each with its icon; the › after each, a menu of the pages under it (as SiYuan's). */}
				{article &&
					path.map((page) => [
						<button key={`${page.slug}:link`} type="button" className="page-path-link flex h-7 max-w-[180px] min-w-0 items-center gap-1.5 rounded-md px-1.5 text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground max-[720px]:hidden" onClick={() => act.openPage(page.slug)}>
							<PageIcon icon={page.icon} />
							<span className="truncate">{page.title}</span>
						</button>,
						<button
							key={`${page.slug}:under`}
							type="button"
							className="page-path-separator grid h-7 w-4 place-items-center rounded-md text-muted-foreground/70 hover:bg-(--retainnote-hover) hover:text-foreground max-[720px]:hidden"
							aria-label={t('「{title}」下面的页面', { title: page.title })}
							onClick={(event) => showContextMenu(act.pagesUnder(page.slug).map((child) => ({ label: child.title, icon: FileText, action: () => act.openPage(child.slug) })), event.currentTarget)}
						>
							<ChevronRight aria-hidden className="size-3.5" />
						</button>,
					])}
				{article && (
					<span className="flex min-w-0 items-center gap-1.5 px-1">
						<PageIcon icon={icon} />
						{/* When it was edited said on hover of its title (not written in the bar all the while: fewer words). */}
						<strong id="breadcrumb-title" className="max-w-[340px] truncate font-semibold max-[720px]:max-w-[150px]" title={edited === null ? title : `${title}\n${t('编辑于{time}', { time: timeAgo(edited) })} · ${new Date(edited).toLocaleString(locale())}`}>
							{title}
						</strong>
					</span>
				)}
				{!article && view !== 'chat' && <strong className="truncate font-semibold">{viewName(view)}</strong>}
				{managing && <strong id="chat-manager-title" className="truncate px-1 font-semibold">{t('对话管理')}</strong>}
				{/* AI 问答: the conversation's title, put here by the AI panel (ai/panel/AiPanel.tsx): one bar, not two. */}
				<span id="chat-bar-title" className="chat-bar-title" data-host data-empty={viewName('chat')} hidden={view !== 'chat' || managing} />
			</div>
			<div className="flex flex-none items-center gap-2">
				<span id="edited-at" className="text-(length:--retainnote-fs-caption) whitespace-nowrap text-muted-foreground opacity-85" title={edited === null ? '' : new Date(edited).toLocaleString(locale())} hidden={!article}>
					{edited === null ? '' : t('编辑于{time}', { time: timeAgo(edited) })}
				</span>
				{/* Saved and saving are quiet; unsaved edits, reviews and save errors stay visible, including in narrow windows. */}
				<span
					id="save-status"
					className={cn('min-w-0 max-w-[230px] truncate text-(length:--retainnote-fs-caption) text-muted-foreground data-[state=dirty]:text-amber-700 data-[state=error]:text-destructive max-[720px]:max-w-[130px]', status.tone === 'saved' || status.tone === 'saving' ? 'sr-only' : '')}
					data-state={status.tone}
					title={status.text || t('改动会自动保存，⌘S 立即保存')}
					aria-live="polite"
					hidden={!article}
				>
					{status.text}
				</span>
				<Button asChild variant="ghost" size="icon-sm" className="size-7 text-muted-foreground hover:text-foreground max-[720px]:hidden [&_svg]:size-4">
					<a id="open-article" href={articleHref} target="_blank" hidden={!article} title={t('在博客上打开')} aria-label={t('在博客上打开')}>
						<ExternalLink aria-hidden />
					</a>
				</Button>
				<IconButton id="page-favorite" aria-pressed={favorite} aria-label={favorite ? t('移出常用') : t('加入常用')} title={favorite ? t('移出常用') : t('加入常用')} hidden={!article} onClick={() => act.toggleFavorite()}>
					<Star aria-hidden className={favorite ? 'fill-current' : ''} />
				</IconButton>
				<IconButton id="page-menu" aria-label={t('页面菜单')} title={t('页面菜单')} hidden={!article} onClick={(event) => act.pageMenu(event.currentTarget)}>
					<Ellipsis aria-hidden />
				</IconButton>
				{/* AI 问答: the panel's 对话记录, 新对话 and ···, put here by it as its title is. */}
				<div id="chat-bar-actions" className="chat-bar-actions" data-host hidden={view !== 'chat' || managing} />
				<IconButton id="toggle-side-panel" aria-pressed={panelOpen} aria-label={panelOpen ? t('收起右侧面板') : t('展开右侧面板')} title={t('文件与终端')} onClick={act.togglePanel}>
					<PanelRight aria-hidden />
				</IconButton>
			</div>
		</>
	);
}
