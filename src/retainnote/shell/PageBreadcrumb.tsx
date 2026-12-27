import { Ellipsis } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { showContextMenu } from '../common/context-menu';
import { pageMark, pageMenu } from '../pages/page-menu';
import { CurrentPage, PathIcon } from './CurrentPage';
import { useActions, useShell } from './shell-state';

/**
 * Keep the parent next to the current page. The ellipsis reaches the complete
 * path on small screens and in deep trees. The slash opens the sibling list.
 * A name in it has its page's menu (the right button, ⇧F10).
 */
export function PageBreadcrumb() {
	const { view, slug, path, title, icon, pageIndex } = useShell();
	const act = useActions();
	if (view !== 'editor' || (!title && path.length === 0)) return null;
	/** These pages to go to, each by its own icon. */
	const list = (pages: ReadonlyArray<{ slug: string; title: string; icon?: string }>, under: HTMLElement) =>
		showContextMenu(pages.map((page) => ({ label: page.title, icon: pageMark(pageIndex.get(page.slug) ?? page), action: () => act.openPage(page.slug) })), under);
	const menu = (of: string, at: { x: number; y: number } | HTMLElement) => {
		const page = act.pageActions(of);
		if (page) showContextMenu(pageMenu(page), at);
	};
	return (
		<nav className="page-breadcrumb" aria-label={t('所在位置')}>
			{path.length > 0 && (
				<button type="button" className="page-path-more" data-deep={path.length > 1 || undefined} data-tip={t('上级页面')} aria-label={t('上级页面')} aria-haspopup="menu" onClick={(event) => list(path, event.currentTarget)}>
					<Ellipsis aria-hidden size={16} />
				</button>
			)}
			{path.slice(-1).map((page) => [
				<button
					key={`${page.slug}:link`}
					type="button"
					className="page-path-link"
					title={page.title}
					onClick={() => act.openPage(page.slug)}
					// The middle button, as on a browser's link: in a tab of its own.
					onMouseDown={(event) => event.button === 1 && event.preventDefault()}
					onAuxClick={(event) => event.button === 1 && void act.openPage(page.slug, true)}
					onContextMenu={(event) => {
						event.preventDefault();
						menu(page.slug, { x: event.clientX, y: event.clientY });
					}}
					onKeyDown={(event) => {
						if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
						event.preventDefault();
						menu(page.slug, event.currentTarget);
					}}
				>
					<PathIcon icon={page.icon} database={pageIndex.get(page.slug)?.type === 'database'} />
					<span className="page-path-title">{page.title}</span>
				</button>,
				<button
					key={`${page.slug}:under`}
					type="button"
					className="page-path-separator"
					data-tip={t('「{title}」下面的页面', { title: page.title })}
					aria-label={t('「{title}」下面的页面', { title: page.title })}
					aria-haspopup="menu"
					onClick={(event) => list(act.pagesUnder(page.slug), event.currentTarget)}
				>
					<span aria-hidden>/</span>
				</button>,
			])}
			<span
				className="contents"
				onContextMenu={(event) => {
					event.preventDefault();
					menu(slug, { x: event.clientX, y: event.clientY });
				}}
			>
				<CurrentPage title={title} icon={icon} database={pageIndex.get(slug)?.type === 'database'} />
			</span>
		</nav>
	);
}
