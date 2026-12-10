import { ChevronRight, FileText } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { showContextMenu } from '../common/context-menu';
import { useActions, useShell } from './shell-state';

/** A page's icon in the breadcrumb: its emoji, or a page drawn. */
function PathIcon({ icon }: { icon?: string }) {
	return icon ? (
		<span className="page-path-icon" aria-hidden>
			{icon}
		</span>
	) : (
		<FileText aria-hidden className="page-path-icon" />
	);
}

/**
 * The open page's path, in a row stuck to the top of the editor's scrolling pane (its host is the first thing
 * in that pane, page/render.tsx; the row's own styles are in pages/page-header.css): the pages it is under,
 * then the open one itself; the › after each ancestor lists the pages under it. Nothing when it is under
 * nothing, or another view is showing.
 */
export function PageBreadcrumb() {
	const { view, path, title, icon } = useShell();
	const act = useActions();
	if (view !== 'editor' || path.length === 0) return null;
	return (
		<nav className="page-breadcrumb" aria-label={t('所在位置')}>
			{path.map((page) => [
				<button key={`${page.slug}:link`} type="button" className="page-path-link" onClick={() => act.openPage(page.slug)}>
					<PathIcon icon={page.icon} />
					<span className="page-path-title">{page.title}</span>
				</button>,
				<button
					key={`${page.slug}:under`}
					type="button"
					className="page-path-separator"
					aria-label={t('「{title}」下面的页面', { title: page.title })}
					onClick={(event) => showContextMenu(act.pagesUnder(page.slug).map((child) => ({ label: child.title, icon: FileText, action: () => act.openPage(child.slug) })), event.currentTarget)}
				>
					<ChevronRight aria-hidden />
				</button>,
			])}
			<span className="page-path-current" aria-current="page">
				<PathIcon icon={icon} />
				<span className="page-path-title">{title || t('无标题')}</span>
			</span>
		</nav>
	);
}
