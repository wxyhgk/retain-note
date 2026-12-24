import type { RefObject } from 'react';
import { t } from '@blog/i18n/index.mjs';

/** The editor keeps the title, properties, pickers and their anchors across toolbar updates. */
export function PageActions({ addIcon, addCover, disabled, icon, cover, pickIcon, pickCover }: {
	addIcon: RefObject<HTMLButtonElement | null>;
	addCover: RefObject<HTMLButtonElement | null>;
	disabled: boolean;
	icon: string;
	cover: string;
	pickIcon(): void;
	pickCover(): void;
}) {
	return (
		<div className="page-head-actions">
			<button ref={addIcon} id="add-icon" type="button" disabled={disabled} hidden={Boolean(icon)} onClick={pickIcon}>
				{t('☺ 添加图标')}
			</button>
			<button
				ref={addCover}
				id="add-cover"
				type="button"
				disabled={disabled}
				hidden={Boolean(cover)}
				onClick={pickCover}
			>
				{t('▨ 添加封面')}
			</button>
		</div>
	);
}
