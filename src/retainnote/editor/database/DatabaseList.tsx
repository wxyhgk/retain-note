import { useState, type DragEvent } from 'react';
import { Plus } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn, type Row, CardValue, ROW_DRAG, carriedRows, RowMore, RowTitle, useCards, useRowMenu } from './DatabaseList.host';
import type { Database } from './DatabaseView';

/** The row a drag is over, and whether before or after it (by which half). */
function placeOf(event: DragEvent): { row: string; after: boolean } | null {
	const row = (event.target as Element).closest?.('[data-list-row]') as HTMLElement | null;
	if (!row) return null;
	const box = row.getBoundingClientRect();
	return { row: row.dataset.listRow!, after: event.clientY > box.top + box.height / 2 };
}

/**
 * The list, as Notion's: a line for each row, its icon and title, the values of the columns shown at its right. A line
 * clicked opens its row; dragged, it goes before or after the one it is dropped on (not while the rows are sorted);
 * its menu the table's; + 新建 under them, a row more.
 */
export function DatabaseList({ database, rows }: { database: Database; rows: Row[] }) {
	const [over, setOver] = useState<{ row: string; after: boolean } | null>(null);
	const others = database.config.columns.filter((each) => !each.hidden);
	const rowMenu = useRowMenu(database);
	const card = useCards(database, rowMenu.ask);

	const dropped = (event: DragEvent) => {
		const slug = event.dataTransfer.getData(ROW_DRAG);
		// Where it is dropped, from the drop itself: what the last dragover set may not be drawn yet (a drop just after it).
		const at = placeOf(event) ?? over;
		setOver(null);
		if (!slug || !at || at.row === slug) return;
		event.preventDefault();
		const place = at.after ? { after: at.row } : { before: at.row };
		if (database.foreign(event)) void database.takeRows(carriedRows(event.dataTransfer), place);
		else void database.moveRow(slug, place);
	};

	return (
		<div
			className="db-list"
			data-database-list
			onDragOver={(event) => {
				if (!event.dataTransfer.types.includes(ROW_DRAG)) return;
				event.preventDefault();
				const next = placeOf(event);
				if (next && (over?.row !== next.row || over.after !== next.after)) setOver(next);
			}}
			onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(null)}
			onDrop={dropped}
		>
			{rowMenu.menu}
			{rows.map((row) => (
				<article
					key={row.slug}
					draggable
					data-list-row={row.slug}
					className={cn('db-list-row', over?.row === row.slug && (over.after ? 'is-drop-after' : 'is-drop-before'))}
					onDragStart={(event) => database.dragRow(event, row)}
					onDragEnd={() => setOver(null)}
					{...card(row)}
				>
					<RowTitle row={row} database={database} />
					<div className="db-event-values">
						{others.map((each) => (
							<CardValue key={each.name} column={each} value={row.props[each.name]} />
						))}
					</div>
					<RowMore row={row} like={{}} database={database} />
				</article>
			))}
			<button type="button" className="db-add-row" data-list-new onClick={() => void database.addRow()}>
				<Plus aria-hidden />
				{t('新建')}
			</button>
		</div>
	);
}
