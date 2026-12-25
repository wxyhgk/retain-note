import { Ellipsis, FileText } from 'lucide-react';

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
 * Keep the parent next to the current page. The ellipsis reaches the complete
 * path on small screens and in deep trees. The slash opens the sibling list.
 */
export function PageBreadcrumb() {
	const { view, path, title, icon } = useShell();
	const act = useActions();
	if (view !== 'editor' || (!title && path.length === 0)) return null;
	return (
		<nav className="page-breadcrumb" aria-label={t('所在位置')}>
			{path.length > 0 && (
				<button
					type="button"
					className="page-path-more"
					data-deep={path.length > 1 || undefined}
					aria-label={t('上级页面')}
					aria-haspopup="menu"
					onClick={(event) => showContextMenu(path.map((page) => ({ label: page.title, icon: FileText, action: () => act.openPage(page.slug) })), event.currentTarget)}
				>
					<Ellipsis aria-hidden size={16} />
				</button>
			)}
			{path.slice(-1).map((page) => [
				<button key={`${page.slug}:link`} type="button" className="page-path-link" title={page.title} onClick={() => act.openPage(page.slug)}>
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
					<span aria-hidden>/</span>
				</button>,
			])}
			<span className="page-path-current" aria-current="page" title={title}>
				<PathIcon icon={icon} />
				<span className="page-path-title">{title || t('无标题')}</span>
			</span>
		</nav>
	);
}
