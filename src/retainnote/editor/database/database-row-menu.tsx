import { useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, ArrowUpRight, ArrowUpToLine, Copy, Ellipsis, FolderInput, Link, Maximize2, PanelRight, Plus, Trash2 } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Row } from '@blog/database/config.ts';
import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { MenuLine, MenuRow, Pop } from './database-parts';
import type { Database } from './DatabaseView';

/**
 * A row's menu, as Notion's (its ⋮⋮ or its card's ⋯ clicked, or the row or card pressed with the other button): opened
 * beside, whole or in a tab; its link copied, a copy of it made, moved to another page; a row put over or under it
 * (`like`: what it is given); deleted.
 */
export function RowMenu({ row, like, database, close }: { row: Row; like: Record<string, unknown>; database: Database; close(): void }) {
	const line = (icon: typeof Plus, text: string, name: string, act: () => void) => (
		<MenuRow
			icon={icon}
			onClick={() => {
				close();
				act();
			}}
			data-database-row-action={name}
		>
			{text}
		</MenuRow>
	);
	return (
		<div className="db-menu">
			{line(PanelRight, t('在侧边预览里打开'), 'peek', () => database.peekRow(row.slug))}
			{line(Maximize2, t('整页打开'), 'page', () => database.host.open(row.slug))}
			{line(ArrowUpRight, t('在新标签页打开'), 'tab', () => database.host.openInNewTab(row.slug))}
			<MenuLine />
			{line(Link, t('复制链接'), 'link', () => copyLink(row, database))}
			{line(Copy, t('复制一份'), 'duplicate', () => void database.duplicateRow(row))}
			{line(FolderInput, t('移到…'), 'move', () => void database.relocateRows([row.slug]))}
			<MenuLine />
			{/* (Sorted, a row goes where the order puts it.) */}
			{database.config.sorts.length === 0 && (
				<>
					{line(ArrowUpToLine, t('在上面插入一行'), 'above', () => void database.addRow(like, { before: row.slug }))}
					{line(ArrowDownToLine, t('在下面插入一行'), 'below', () => void database.addRow(like, { after: row.slug }))}
					<MenuLine />
				</>
			)}
			<MenuRow
				icon={Trash2}
				danger
				data-database-delete-row
				onClick={() => {
					close();
					void database.removeRow(row);
				}}
			>
				{t('删除')}
			</MenuRow>
		</div>
	);
}

/** 复制链接: a link to its page as a note writes one, put in a note a link to it. */
function copyLink(row: Row, { host }: Database): void {
	const name = (row.title || t('无标题')).replace(/[\\[\]]/gu, '\\$&');
	navigator.clipboard.writeText(`[${name}](${articleAddress('blog', row.slug)})`).then(
		() => host.toast(t('已复制链接，粘贴到笔记里就指向这一页')),
		() => host.toast(t('浏览器不允许写入剪贴板'), true),
	);
}

/**
 * The menu of a row pressed with the other button, or asked for with the keys: `ask` opens it (where it was pressed;
 * under `under`, when by the keys), `menu` is drawn by the view. Given up with Esc, the keys back (`restore`; else to
 * the card).
 */
export function useRowMenu(database: Database, like: (row: Row) => Record<string, unknown> = () => ({}), restore?: () => void): { ask(event: { preventDefault(): void; clientX?: number; clientY?: number }, row: Row, under?: Element | null): void; menu: ReactNode } {
	const [asked, setAsked] = useState<{ row: Row; x: number; y: number; card: Element | null } | null>(null);
	const [open, setOpen] = useState(false);
	return {
		ask(event, row, under = null) {
			event.preventDefault();
			const box = under?.getBoundingClientRect();
			setAsked({ row, x: box ? box.left : (event.clientX ?? 0), y: box ? box.bottom : (event.clientY ?? 0), card: under });
			setOpen(true);
		},
		menu:
			asked &&
			createPortal(
				<Pop
					key={`${asked.x},${asked.y}`}
					open={open}
					onOpenChange={setOpen}
					width={220}
					offset={2}
					restore={restore ?? (() => asked.card instanceof HTMLElement && asked.card.focus({ preventScroll: true }))}
					trigger={<span className="db-point" style={{ left: asked.x, top: asked.y }} />}
				>
					<RowMenu row={asked.row} like={like(asked.row)} database={database} close={() => setOpen(false)} />
				</Pop>,
				document.body,
			),
	};
}

/** A card's ⋯ at its top right (shown on hover, or when the keys are on it), as Notion's: its row's menu. */
export function RowMore({ row, like, database }: { row: Row; like: Record<string, unknown>; database: Database }) {
	const [open, setOpen] = useState(false);
	const own = (event: { stopPropagation(): void }) => event.stopPropagation();
	return (
		// What is pressed in it (and in its menu, which React tells the card of too) is not the card's.
		<span className="db-card-more" onClick={own} onKeyDown={own} onContextMenu={own} onDragStart={own}>
			<Pop
				open={open}
				onOpenChange={setOpen}
				align="end"
				width={220}
				trigger={
					<button type="button" className="db-icon-button" aria-label={t('这一行…')} title={t('这一行…')} data-database-card-menu={row.slug}>
						<Ellipsis aria-hidden />
					</button>
				}
			>
				<RowMenu row={row} like={like} database={database} close={() => setOpen(false)} />
			</Pop>
		</span>
	);
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * What makes a card of its row: clicked (or Enter on it), it is opened; pressed with the other button (or ⇧F10), its
 * menu; the arrows, to the card nearest that way.
 */
export function useCards(database: Database, ask: ReturnType<typeof useRowMenu>['ask']) {
	return (row: Row) => ({
		tabIndex: 0,
		onClick: () => database.openRow(row.slug),
		onContextMenu: (event: ReactMouseEvent) => ask(event, row),
		onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
			if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) return ask(event, row, event.currentTarget);
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				database.openRow(row.slug);
				return;
			}
			const way = ARROWS[event.key];
			if (!way) return;
			event.preventDefault();
			cardToward(event.currentTarget, way)?.focus();
		},
	});
}

/** The card nearest `card` to its left, right, over or under it; none that way. */
function cardToward(card: HTMLElement, [dx, dy]: [number, number]): HTMLElement | null {
	const from = card.getBoundingClientRect();
	let nearest: { card: HTMLElement; far: number } | null = null;
	for (const other of card.closest('.db-board, .db-gallery, .db-calendar, .db-list')?.querySelectorAll<HTMLElement>('.db-card, .db-gallery-card, .db-event, .db-list-row') ?? []) {
		const to = other.getBoundingClientRect();
		// (By their left and top edges: the cards of a list are as wide as each other, those of a line begin at one height.)
		const along = (to.left - from.left) * dx + (to.top - from.top) * dy;
		const aside = Math.abs((to.left - from.left) * dy) + Math.abs((to.top - from.top) * dx);
		// Up and down, in the same list (or column of the gallery) only.
		if (other === card || along <= 1 || (dy !== 0 && aside > 1)) continue;
		const far = dx !== 0 ? along * 1000 + aside : along;
		if (!nearest || far < nearest.far) nearest = { card: other, far };
	}
	return nearest?.card ?? null;
}
