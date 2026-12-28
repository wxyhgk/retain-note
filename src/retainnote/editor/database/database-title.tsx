import { useRef } from 'react';
import { FileText } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { TITLE, type Row } from '@blog/database/config.ts';
import { CellField } from './database-parts';
import type { Database } from './DatabaseView';

/** A row's icon and title in a calendar, a timeline or a list; just made, its title typed in place (then the keys on its card; `still`: typed elsewhere). */
export function RowTitle({ row, database, still = false }: { row: Row; database: Database; still?: boolean }) {
	const at = useRef<HTMLDivElement>(null);
	const editing = database.editing;
	if (!still && editing?.slug === row.slug && editing.column === TITLE && !editing.inPeek) {
		return (
			// (What is pressed in the field is not the card's: it would open.)
			<div ref={at} className="db-cell-edit" onClick={(event) => event.stopPropagation()}>
				<CellField
					value={row.title}
					initial={editing.initial}
					done={(title, how) => {
						const card = at.current?.closest<HTMLElement>('[tabindex]');
						database.setEditing(null);
						if (title !== null && title.trim() !== row.title) void database.setTitle(row, title.trim());
						if (how !== 'blur') requestAnimationFrame(() => card?.focus({ preventScroll: true }));
					}}
				/>
			</div>
		);
	}
	return (
		<div className="db-event-title">
			<span className="db-row-icon" aria-hidden>
				{row.icon || <FileText />}
			</span>
			<span>{row.title || <span className="db-faint">{t('无标题')}</span>}</span>
		</div>
	);
}
