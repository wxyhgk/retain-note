import { FileText } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';

export function PathIcon({ icon }: { icon?: string }) {
	return icon ? (
		<span className="page-path-icon" aria-hidden>{icon}</span>
	) : (
		<FileText aria-hidden className="page-path-icon" />
	);
}

/** Only the current page is public. Parent names and menus belong to the workspace. */
export function CurrentPage({ title, icon }: { title: string; icon?: string }) {
	return (
		<span className="page-path-current" aria-current="page" title={title}>
			<PathIcon icon={icon} />
			<span className="page-path-title">{title || t('无标题')}</span>
		</span>
	);
}
