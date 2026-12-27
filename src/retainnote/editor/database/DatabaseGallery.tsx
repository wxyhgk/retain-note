import { useState, type DragEvent } from 'react';
import { FileText, Plus } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn, shown, type DatabaseConfig, type Row, CardValue, ROW_DRAG, carriedRows, RowMore, useCards, useRowMenu } from './DatabaseGallery.host';
import type { Database } from './DatabaseView';

/** The card a drag is over, and whether before or after it (by which half). */
function placeOf(event: DragEvent): { card: string; after: boolean } | null {
	const card = (event.target as Element).closest?.('[data-gallery-card]') as HTMLElement | null;
	if (!card) return null;
	const box = card.getBoundingClientRect();
	return { card: card.dataset.galleryCard!, after: event.clientX > box.left + box.width / 2 };
}

/**
 * The gallery, as Notion's: the rows as cards in a grid, each its picture at the top (its page's, a 网址 column's, or
 * none, as the view says), its title, the values of the columns shown; the cards as big as the view says. A card
 * clicked opens its row (as the table's 打开); dragged, it goes before or after the card it is dropped on (not while
 * the rows are sorted); + 新建 at the end, a row more.
 */
export function DatabaseGallery({ database, rows }: { database: Database; rows: Row[] }) {
	const { config } = database;
	const [over, setOver] = useState<{ card: string; after: boolean } | null>(null);
	const others = config.columns.filter((each) => !each.hidden);
	const rowMenu = useRowMenu(database);
	const card = useCards(database, rowMenu.ask);

	const dropped = (event: DragEvent) => {
		const slug = event.dataTransfer.getData(ROW_DRAG);
		// Where it is dropped, from the drop itself: what the last dragover set may not be drawn yet (a drop just after it).
		const at = placeOf(event) ?? over;
		setOver(null);
		if (!slug || !at || at.card === slug) return;
		event.preventDefault();
		const place = at.after ? { after: at.card } : { before: at.card };
		if (database.foreign(event)) void database.takeRows(carriedRows(event.dataTransfer), place);
		else void database.moveRow(slug, place);
	};

	return (
		<div
			className={cn('db-gallery', `is-${config.cardSize}`)}
			data-database-gallery
			onDragOver={(event) => {
				if (!event.dataTransfer.types.includes(ROW_DRAG)) return;
				event.preventDefault();
				const next = placeOf(event);
				if (next && (over?.card !== next.card || over.after !== next.after)) setOver(next);
			}}
			onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(null)}
			onDrop={dropped}
		>
			{rowMenu.menu}
			{rows.map((row) => {
				const picture = coverOf(row, config);
				return (
					<article
						key={row.slug}
						draggable
						data-gallery-card={row.slug}
						className={cn('db-gallery-card', over?.card === row.slug && (over.after ? 'is-drop-after' : 'is-drop-before'))}
						onDragStart={(event) => {
							database.dragRow(event, row);
						}}
						onDragEnd={() => setOver(null)}
						{...card(row)}
					>
						<RowMore row={row} like={{}} database={database} />
						{config.cover !== 'none' && (
							<div className="db-gallery-cover" data-gallery-cover={picture ? 'picture' : 'none'}>
								{picture ? <Cover src={database.host.fileUrl(row.slug, picture)} /> : null}
							</div>
						)}
						<div className="db-gallery-body">
							<div className="db-card-title">
								<span className="db-row-icon" aria-hidden>
									{row.icon || <FileText />}
								</span>
								<span>{row.title || <span className="db-faint">{t('无标题')}</span>}</span>
							</div>
							{others.map((each) => (
								<CardValue key={each.name} column={each} value={row.props[each.name]} />
							))}
						</div>
					</article>
				);
			})}
			<button type="button" className="db-gallery-new" data-gallery-new onClick={() => void database.addRow()}>
				<Plus aria-hidden />
				{t('新建')}
			</button>
		</div>
	);
}

/** A card's picture; one that cannot be had (gone, not a picture's address): the cover left empty, not a broken one. */
function Cover({ src }: { src: string }) {
	const [broken, setBroken] = useState<string | null>(null);
	if (broken === src) return null;
	return <img src={src} alt="" loading="lazy" draggable={false} onError={() => setBroken(src)} />;
}

/** The picture at the top of a row's card, as written (its page's, or a 网址 column's); '' : none. */
export function coverOf(row: Row, config: Pick<DatabaseConfig, 'cover'>): string {
	if (config.cover === 'none') return '';
	if (config.cover === 'page') return row.cover ?? '';
	return shown(row.props[config.cover.column]).trim();
}
