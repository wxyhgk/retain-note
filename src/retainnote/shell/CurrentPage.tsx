import { FileText, Table2 } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';

/** A page's mark: its own icon, else a table's for a database, a document's. */
export function PathIcon({ icon, database = false }: { icon?: string; database?: boolean }) {
	const Mark = database ? Table2 : FileText;
	return icon ? (
		<span className="page-path-icon" aria-hidden>{icon}</span>
	) : (
		<Mark aria-hidden className="page-path-icon" />
	);
}

/** Only the current page is public. Parent names and menus belong to the workspace. */
export function CurrentPage({ title, icon, database }: { title: string; icon?: string; database?: boolean }) {
	return (
		<span className="page-path-current" aria-current="page" title={title}>
			<PathIcon icon={icon} database={database} />
			<span className="page-path-title">{title || t('无标题')}</span>
		</span>
	);
}
