import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Ellipsis, LayoutGrid, Maximize2, PencilLine, Plus, Search, Sparkles, SquareKanban, Table2, Trash2, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { AiCellEvent, AiColumnStatus, DatabaseColumnsChange } from '@retainnote/api/client';
import { cn } from '@retainnote/lib/utils';
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from '@retainnote/ui/dropdown-menu';
import { databaseSnapshot } from './database-snapshot';
import { DatabasePeek } from './DatabasePeek';
import { FilterButton, FilterChips, SortButton } from './database-filters';
import {
	calcKinds,
	CARD_SIZES,
	freeColumnName,
	freeViewId,
	hasOptions,
	keptViews,
	layoutName,
	newView,
	renamedInViews,
	showView,
	switchView,
	TITLE,
	VIEW_TYPES,
	viewName,
	visibleRows,
	type CalcKind,
	type Column,
	type ColumnType,
	type DatabaseConfig,
	type Row,
	type ViewSettings,
	type ViewType,
} from '@blog/database/config.ts';
import { keepFocus, MenuLine, MenuRow, Pop, said, typeName } from './database-parts';
import { copiedText, tableText } from '@blog/database/clipboard.ts';
import { hotView } from '../../updates/views';
import { DatabaseGallery as BuiltInDatabaseGallery } from './DatabaseGallery';
import * as DatabaseGalleryHost from './DatabaseGallery.host';
import { DatabaseTable as BuiltInDatabaseTable } from './DatabaseTable';
import * as DatabaseTableHost from './DatabaseTable.host';
import { DatabaseBoard as BuiltInDatabaseBoard } from './DatabaseBoard';
import * as DatabaseBoardHost from './DatabaseBoard.host';

const DatabaseBoard = hotView('editor-board', 'DatabaseBoard', BuiltInDatabaseBoard, DatabaseBoardHost);
const DatabaseTable = hotView('editor-table', 'DatabaseTable', BuiltInDatabaseTable, DatabaseTableHost);
const DatabaseGallery = hotView('editor', 'DatabaseGallery', BuiltInDatabaseGallery, DatabaseGalleryHost);

/** What the database's view needs from the RetainNote around the editor. */
export type DatabaseHost = {
	askAi?(snapshot: string): void;
	title?(): string;
	rows(): Promise<Row[]>;
	setValue(row: string, column: Column, value: unknown): Promise<unknown>;
	/** Several values of a row set at once; what each kept. */
	setValues(row: string, entries: Array<{ column: Column; value: unknown }>): Promise<unknown[]>;
	setTitle(row: string, title: string): Promise<void>;
	addRow(row: { title?: string; props?: Record<string, unknown>; template: string | null }): Promise<string>;
	/** A row's page to the trash (after asking, as the tree's 删除). */
	removeRow(row: string): Promise<void>;
	/** Several rows' pages to the trash (asked once). */
	removeRows(rows: string[]): Promise<void>;
	/** A row put just before or after another (its page among those under the database). */
	moveRow(row: string, place: { before?: string; after?: string }): Promise<void>;
	changeColumns(change: DatabaseColumnsChange): Promise<void>;
	open(slug: string): void;
	/** 新标签: a row's page in a tab of its own, the page open staying in its. */
	openInNewTab(slug: string): void;
	/** A row's page's text (after its properties), to be shown beside the table. */
	rowBody(slug: string): Promise<string>;
	/** Where a file a row's text names (`./img/a.png`) is fetched from. */
	fileUrl(slug: string, src: string): string;
	/**
	 * A row's text written beside the table (as in Notion's side peek): an editor of its page put `into` the peek, saved as
	 * it is typed; `leave` once the peek closes or goes to another row (what is typed saved first). None: read only.
	 */
	writeRow?: { show(into: HTMLElement, slug: string, close: () => void): Promise<void>; leave(): Promise<void> };
	templates(): Promise<Array<{ id: string; name: string }>>;
	toast(message: string, error?: boolean): void;
	/** The AI columns' (server/articles/ai-columns.mjs): their cells filled by the cheap model on the server. None: not here. */
	ai?: {
		status(): Promise<AiColumnStatus>;
		/** A column filled (empty cells, all, some rows): how many rows; null when there is no model (said so, with the way to one). */
		fill(asked: { column: string; prompt?: string; scope: 'empty' | 'all' | 'rows'; rows?: string[] }): Promise<{ count: number; more: number } | null>;
		cancel(column: string): Promise<void>;
		/** This database's cells as they are filled; `again`: the server's news back after a loss. The function that stops. */
		watch(onEvent: (event: AiCellEvent) => void, again: () => void): () => void;
		/** 设置 › 自动帮你做 › 便宜的模型, to choose one (去填 key). */
		chooseModel(): void;
	};
};

/** An AI column's cell as the server is filling it: by its column and row. */
const aiKey = (column: string, row: string) => `${column}\u0000${row}`;

/** A cell of the table: its row, its column's name (标题 for the title). */
export type Spot = { slug: string; column: string };

/** The rows, and all that is done to them and to the columns, for the table and the board alike. */
export type Database = ReturnType<typeof useDatabase>;

function useDatabase(config: DatabaseConfig, change: (next: DatabaseConfig) => void, host: DatabaseHost) {
	const [rows, setRows] = useState<Row[] | null>(null);
	const [problem, setProblem] = useState('');
	/** The cell whose text is being typed (`initial`: begun by a key, what it starts with). */
	const [editing, setEditing] = useState<{
		slug: string;
		column: string;
		initial?: string;
	} | null>(null);
	/** The cells chosen in the table, as a spreadsheet's: from `anchor` to `head` (where the keys are). */
	const [cursor, setCursor] = useState<{ anchor: Spot; head: Spot } | null>(null);
	/** The row shown beside the table (its side peek), or none. */
	const [peek, setPeek] = useState<string | null>(null);
	/** The rows chosen by their boxes (as Notion's), to change or delete together; the last one clicked, where a run starts. */
	const [chosenRows, setChosenRows] = useState<ReadonlySet<string>>(new Set());
	const lastChosen = useRef<string | null>(null);
	/** A cell whose picker (choices, a day) is to open, asked from the keyboard. */
	const [picking, setPicking] = useState<Spot | null>(null);
	/** The table, which takes the keys while no cell is typed in. */
	const table = useRef<HTMLDivElement | null>(null);
	/** The column whose menu is open (one just added: to be named). */
	const [menuFor, setMenuFor] = useState<string | null>(null);
	/** The filter whose chip is open (one just added: to be filled in). */
	const [openFilter, setOpenFilter] = useState<number | null>(null);
	// The settings as they are now, for what finishes later (a write answered) not to put back older ones; changed here,
	// at once (two changes one after another: the second on the first).
	const now = useRef(config);
	now.current = config;
	const changeNow = (next: DatabaseConfig) => {
		now.current = next;
		change(next);
	};
	/** AI 列: the cells being filled or that failed (by aiKey), whether there is a model, how much of a row's text is read. */
	const [aiCells, setAiCells] = useState<ReadonlyMap<string, { state: AiCellEvent['state']; error?: string }>>(new Map());
	const [aiStatus, setAiStatus] = useState<Pick<AiColumnStatus, 'model' | 'bodyMost'> | null>(null);
	const hasAi = config.columns.some((column) => column.type === 'ai');
	const readAi = () =>
		host.ai?.status().then(
			(status) => {
				setAiStatus({ model: status.model, bodyMost: status.bodyMost });
				setAiCells(new Map(status.cells.map((cell) => [aiKey(cell.column, cell.row), { state: cell.state, ...(cell.error ? { error: cell.error } : {}) }])));
			},
			() => {},
		);
	useEffect(() => {
		if (!hasAi || !host.ai) return;
		void readAi();
		return host.ai.watch(
			(event) => {
				const key = aiKey(event.column, event.row);
				if (event.state === 'done') {
					setRows((before) =>
						before?.map((row) => {
							if (row.slug !== event.row) return row;
							const { [event.column]: _, ...rest } = row.props;
							return { ...row, props: event.value === null || event.value === undefined ? rest : { ...rest, [event.column]: event.value } };
						}) ?? before,
					);
				}
				setAiCells((before) => {
					const next = new Map(before);
					if (event.state === 'done' || event.state === 'idle') next.delete(key);
					else next.set(key, { state: event.state, ...(event.error ? { error: event.error } : {}) });
					return next;
				});
			},
			() => void readAi(),
		);
	}, [hasAi]);
	const load = () =>
		host.rows().then(
			(next) => {
				setRows(next);
				setProblem('');
			},
			(error: unknown) => setProblem(said(error)),
		);
	useEffect(() => {
		void load();
		// Back to the window (a row changed in its page, an AI's): read again.
		const again = () => document.visibilityState === 'visible' && void load();
		window.addEventListener('focus', again);
		// Pages put under a database (dragged into it, database-drop.ts): read again.
		window.addEventListener('retainnote:database-rows', again);
		return () => {
			window.removeEventListener('focus', again);
			window.removeEventListener('retainnote:database-rows', again);
		};
	}, []);

	const patch = (slug: string, change: (row: Row) => Row) => setRows((before) => before?.map((each) => (each.slug === slug ? change(each) : each)) ?? before);
	const failed = (error: unknown) => {
		host.toast(said(error), true);
		void load();
	};
	const columnsChanged = (asked: DatabaseColumnsChange) => host.changeColumns(asked).then(load, failed);
	const replaceColumn = (name: string, next: Column, extra: Partial<DatabaseConfig> = {}) =>
		changeNow({
			...now.current,
			...extra,
			columns: now.current.columns.map((each) => (each.name === name ? next : each)),
		});
	const current = (column: Column) => now.current.columns.find((each) => each.name === column.name) ?? column;

	return {
		config,
		change,
		host,
		rows,
		problem,
		load,
		editing,
		setEditing,
		cursor,
		setCursor,
		peek,
		/** A row opened as the database says: beside the table (as Notion's side peek), or its whole page. */
		openRow(slug: string): void {
			if (now.current.openAs === 'page') host.open(slug);
			else setPeek(slug);
		},
		closePeek(): void {
			setPeek(null);
		},
		chosenRows,
		/** A row's box clicked: chosen or let go; ⇧, the run from the last one clicked (in `shown`, the rows as they are shown). */
		chooseRow(slug: string, shown: Row[], run = false): void {
			const next = new Set(chosenRows);
			const from = shown.findIndex((row) => row.slug === lastChosen.current);
			const to = shown.findIndex((row) => row.slug === slug);
			if (run && from >= 0 && to >= 0) for (const row of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(row.slug);
			else if (next.has(slug)) next.delete(slug);
			else next.add(slug);
			lastChosen.current = slug;
			setChosenRows(next);
		},
		/** All the rows shown chosen, or (all are) none. */
		chooseAll(shown: Row[]): void {
			setChosenRows(shown.length && shown.every((row) => chosenRows.has(row.slug)) ? new Set() : new Set(shown.map((row) => row.slug)));
		},
		letRowsGo(): void {
			if (chosenRows.size) setChosenRows(new Set());
		},
		/** The rows chosen to the trash (asked first, as the tree's 删除); let go of. */
		async removeChosen(): Promise<void> {
			const slugs = [...chosenRows];
			await host.removeRows(slugs).catch(failed);
			setChosenRows(new Set());
			await load();
		},
		/** One value set in every row chosen (null: emptied). */
		async setChosen(column: Column, value: unknown): Promise<void> {
			const chosen = (rows ?? []).filter((row) => chosenRows.has(row.slug));
			await Promise.all(chosen.map((row) => this.setValues(row, [{ column, value }])));
		},
		picking,
		setPicking,
		table,
		/** The keys back to the table (a cell typed in, a picker closed); not from what is typed in or open meanwhile. */
		focusTable(): void {
			requestAnimationFrame(() => {
				const there = table.current;
				const active = document.activeElement;
				// Something being typed in (a cell, a picker's field) or a picker open has them.
				if (!there || (active instanceof HTMLElement && (active.matches('input, textarea') || active.closest('[data-radix-popper-content-wrapper]')))) return;
				there.focus({ preventScroll: true });
			});
		},
		menuFor,
		setMenuFor,
		openFilter,
		setOpenFilter,

		/** AI 列: a cell as the server is filling it (none: not being filled, nothing failed). */
		aiCell(row: string, column: string) {
			return aiCells.get(aiKey(column, row)) ?? null;
		},
		/** How many cells of the AI column `column` are being filled, or wait to be. */
		aiBusy(column: string): number {
			let count = 0;
			for (const [key, cell] of aiCells) if (key.startsWith(`${column}\u0000`) && (cell.state === 'queued' || cell.state === 'running')) count += 1;
			return count;
		},
		/** Whether there is a model to ask (null: not known yet). */
		aiModel: aiStatus?.model ?? null,
		aiBodyMost: aiStatus?.bodyMost ?? null,
		readAi: () => readAi() ?? Promise.resolve(),
		/** An AI column filled: its empty cells, all of them, or `rows`'; `prompt`, as typed now (its own, else). */
		async fillAi(column: Column, scope: 'empty' | 'all' | 'rows', prompt?: string, rows?: string[]): Promise<void> {
			if (!host.ai) return;
			try {
				const out = await host.ai.fill({ column: column.name, prompt: prompt ?? current(column).prompt ?? '', scope, ...(rows ? { rows } : {}) });
				if (!out || scope === 'rows') return;
				if (!out.count) host.toast(t('没有要填的行'));
				else if (out.more) host.toast(t('开始填 {count} 行，填好的会陆续出现；一次最多填这么多，还有 {more} 行，填完再点一次', { count: out.count, more: out.more }));
				else host.toast(t('开始填 {count} 行，填好的会陆续出现', { count: out.count }));
			} catch (error) {
				host.toast(said(error), true);
			}
		},
		async cancelAi(column: Column): Promise<void> {
			await host.ai?.cancel(column.name).catch((error: unknown) => host.toast(said(error), true));
		},
		/** An AI column's instruction, as typed (kept only when it changed). */
		setAiPrompt(name: string, prompt: string): void {
			const had = now.current.columns.find((each) => each.name === name);
			const next = prompt.trim();
			if (!had || had.type !== 'ai' || (had.prompt ?? '') === next) return;
			const { prompt: _, ...rest } = had;
			replaceColumn(name, next ? { ...rest, prompt: next } : rest);
		},
		/** An AI column's 自动更新 turned on or off. */
		setAiAuto(name: string, auto: boolean): void {
			const had = now.current.columns.find((each) => each.name === name);
			if (!had || had.type !== 'ai') return;
			const { auto: _, ...rest } = had;
			replaceColumn(name, auto ? { ...rest, auto: true } : rest);
		},

		/** A value changed: shown at once, written to its page; on failure, the rows as they are. */
		async setValue(row: Row, column: Column, value: unknown): Promise<void> {
			// Typed over by hand: what failed of it before forgotten.
			if (column.type === 'ai') setAiCells((before) => (before.has(aiKey(column.name, row.slug)) ? new Map([...before].filter(([key]) => key !== aiKey(column.name, row.slug))) : before));
			patch(row.slug, (each) => ({
				...each,
				props: { ...each.props, [column.name]: value },
			}));
			try {
				const kept = await host.setValue(row.slug, column, value);
				patch(row.slug, (each) => ({
					...each,
					props: { ...each.props, [column.name]: kept },
				}));
			} catch (error) {
				failed(error);
			}
		},
		/** Several values of a row at once (a block pasted): shown at once, written in one go; on failure, the rows as they are. */
		async setValues(row: Row, entries: Array<{ column: Column; value: unknown }>): Promise<void> {
			patch(row.slug, (each) => ({ ...each, props: { ...each.props, ...Object.fromEntries(entries.map(({ column, value }) => [column.name, value])) } }));
			try {
				const kept = await host.setValues(row.slug, entries);
				patch(row.slug, (each) => ({ ...each, props: { ...each.props, ...Object.fromEntries(entries.map(({ column }, at) => [column.name, kept[at]])) } }));
			} catch (error) {
				failed(error);
			}
		},
		async setTitle(row: Row, title: string): Promise<void> {
			patch(row.slug, (each) => ({ ...each, title }));
			await host.setTitle(row.slug, title).catch(failed);
		},
		/** A row made (with these values: the board's list it was made in); its title to be typed. */
		async addRow(props: Record<string, unknown> = {}): Promise<void> {
			try {
				const slug = await host.addRow({
					props,
					template: now.current.template,
				});
				await load();
				setEditing({ slug, column: TITLE });
			} catch (error) {
				host.toast(said(error), true);
			}
		},
		async removeRow(row: Row): Promise<void> {
			await host.removeRow(row.slug).catch(failed);
			await load();
		},
		/** A row dragged before or after another: there among the pages (the tree's order, and the rows'). */
		async moveRow(slug: string, place: { before?: string; after?: string }): Promise<void> {
			const target = place.before ?? place.after;
			if (!target || target === slug) return;
			if (now.current.sorts.length) {
				host.toast(t('排着序时不能拖着换位置：先去掉排序'));
				return;
			}
			setRows((before) => {
				if (!before) return before;
				const moved = before.find((each) => each.slug === slug);
				if (!moved) return before;
				const rest = before.filter((each) => each.slug !== slug);
				const at = rest.findIndex((each) => each.slug === target) + (place.after ? 1 : 0);
				return [...rest.slice(0, at), moved, ...rest.slice(at)];
			});
			await host.moveRow(slug, place).catch(failed);
		},

		/** A column of `type` added (at `at`, else at the end), named as its kind, its menu open to name it. */
		addColumn(type: ColumnType, at = now.current.columns.length): string {
			const name = freeColumnName(now.current, typeName(type));
			const column: Column = {
				name,
				type,
				...(hasOptions(type) ? { options: [] } : {}),
			};
			const columns = [...now.current.columns];
			columns.splice(at, 0, column);
			change({ ...now.current, columns });
			setMenuFor(name);
			return name;
		},
		/** Renamed: in the settings (what is sorted, filtered, grouped by it too) and in every row. */
		renameColumn(column: Column, name: string): boolean {
			const to = name.trim();
			if (!to || to === column.name) return false;
			// Renamed already (its menu closing after Enter kept the name): nothing more.
			if (!now.current.columns.some((each) => each.name === column.name)) return false;
			if (to === TITLE || now.current.columns.some((each) => each.name === to)) {
				host.toast(t('已经有一列叫「{name}」', { name: to }), true);
				return false;
			}
			const config = now.current;
			replaceColumn(
				column.name,
				{ ...current(column), name: to },
				{
					sorts: config.sorts.map((each) => (each.column === column.name ? { ...each, column: to } : each)),
					filter: config.filter.map((each) => (each.column === column.name ? { ...each, column: to } : each)),
					group: config.group === column.name ? to : config.group,
					tableGroup: config.tableGroup === column.name ? to : config.tableGroup,
					calcs: Object.fromEntries(Object.entries(config.calcs).map(([name, kind]) => [name === column.name ? to : name, kind])),
					// The other views' settings too (the one shown's are the fields above).
					views: renamedInViews(config.views, column.name, to),
				},
			);
			setMenuFor((open) => (open === column.name ? to : open));
			void columnsChanged({ renames: { [column.name]: to } });
			return true;
		},
		/** Of another kind: its values made that kind in every row; to choices, those the rows have become its choices. */
		setColumnType(column: Column, type: ColumnType): void {
			const before = current(column);
			if (type === before.type) return;
			const had = (rows ?? []).flatMap((row) => {
				const value = row.props[column.name];
				return Array.isArray(value) ? value.map(String) : value === undefined || value === null || value === '' || typeof value === 'boolean' ? [] : [String(value)];
			});
			const next: Column = {
				name: before.name,
				type,
				...(before.width ? { width: before.width } : {}),
				...(before.hidden ? { hidden: true } : {}),
				...(hasOptions(type) ? { options: [...new Set([...(before.options ?? []), ...had])] } : {}),
			};
			const config = now.current;
			const grouped = config.group === column.name && type !== 'select' && type !== 'checkbox';
			replaceColumn(column.name, next, {
				filter: config.filter.filter((each) => each.column !== column.name),
				group: grouped ? null : config.group,
				tableGroup: config.tableGroup === column.name && type !== 'select' && type !== 'checkbox' ? null : config.tableGroup,
				// What was worked out of it, kept if its new kind offers it too.
				calcs: config.calcs[column.name] && !calcKinds(type).includes(config.calcs[column.name]!) ? Object.fromEntries(Object.entries(config.calcs).filter(([name]) => name !== column.name)) : config.calcs,
			});
			void columnsChanged({ types: { [column.name]: type } });
		},
		removeColumn(column: Column): void {
			const config = now.current;
			change({
				...config,
				columns: config.columns.filter((each) => each.name !== column.name),
				sorts: config.sorts.filter((each) => each.column !== column.name),
				filter: config.filter.filter((each) => each.column !== column.name),
				group: config.group === column.name ? null : config.group,
				tableGroup: config.tableGroup === column.name ? null : config.tableGroup,
				calcs: Object.fromEntries(Object.entries(config.calcs).filter(([name]) => name !== column.name)),
			});
			setMenuFor(null);
			void columnsChanged({ removed: [column.name] });
		},
		hideColumn(column: Column, hidden: boolean): void {
			const { hidden: _, ...rest } = current(column);
			replaceColumn(column.name, hidden ? { ...rest, hidden: true } : rest);
		},
		/** What is worked out of a column (or the titles) under the table. */
		setCalc(name: string, kind: CalcKind): void {
			const { [name]: _, ...rest } = now.current.calcs;
			change({ ...now.current, calcs: kind === 'none' && name !== TITLE ? rest : { ...rest, [name]: kind } });
		},
		/** Its values on as many lines as they take, or on one. */
		wrapColumn(column: Column, wrap: boolean): void {
			const { wrap: _, ...rest } = current(column);
			replaceColumn(column.name, wrap ? { ...rest, wrap: true } : rest);
		},
		resizeColumn(column: Column, width: number): void {
			replaceColumn(column.name, {
				...current(column),
				width: Math.round(width),
			});
		},
		/** A column moved to just before or after another, its header dragged there. */
		moveColumn(name: string, target: string, after: boolean): void {
			const config = now.current;
			const moved = config.columns.find((each) => each.name === name);
			if (!moved || name === target) return;
			const rest = config.columns.filter((each) => each.name !== name);
			const at = rest.findIndex((each) => each.name === target) + (after ? 1 : 0);
			change({
				...config,
				columns: [...rest.slice(0, at), moved, ...rest.slice(at)],
			});
		},
		/** A choice not among a column's yet: one of them from now on. */
		addOption(column: Column, option: string): void {
			const had = current(column);
			if (!option || had.options?.includes(option)) return;
			replaceColumn(column.name, {
				...had,
				options: [...(had.options ?? []), option],
			});
		},
		/** A choice put before or after another: the order the picker, the sorting by it and the board's lists have. */
		moveOption(column: Column, option: string, target: string, after: boolean): void {
			const had = current(column);
			const options = had.options ?? [];
			if (option === target || !options.includes(option) || !options.includes(target)) return;
			const rest = options.filter((each) => each !== option);
			rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, option);
			replaceColumn(column.name, { ...had, options: rest });
		},
		renameOption(column: Column, from: string, to: string): void {
			const had = current(column);
			replaceColumn(
				column.name,
				{
					...had,
					options: (had.options ?? []).map((each) => (each === from ? to : each)),
				},
				{
					filter: now.current.filter.map((each) =>
						each.column === column.name && Array.isArray(each.value)
							? {
									...each,
									value: each.value.map((value) => (value === from ? to : value)),
								}
							: each,
					),
				},
			);
			setRows(
				(before) =>
					before?.map((row) => ({
						...row,
						props: {
							...row.props,
							[column.name]: renamedIn(row.props[column.name], from, to),
						},
					})) ?? before,
			);
			void columnsChanged({ values: [{ column: column.name, from, to }] });
		},
		removeOption(column: Column, option: string): void {
			const had = current(column);
			replaceColumn(
				column.name,
				{
					...had,
					options: (had.options ?? []).filter((each) => each !== option),
				},
				{
					filter: now.current.filter.map((each) =>
						each.column === column.name && Array.isArray(each.value)
							? {
									...each,
									value: each.value.filter((value) => value !== option),
								}
							: each,
					),
				},
			);
			setRows(
				(before) =>
					before?.map((row) => ({
						...row,
						props: {
							...row.props,
							[column.name]: renamedIn(row.props[column.name], option, null),
						},
					})) ?? before,
			);
			void columnsChanged({
				values: [{ column: column.name, from: option, to: null }],
			});
		},
	};
}

function renamedIn(value: unknown, from: string, to: string | null): unknown {
	if (Array.isArray(value)) {
		const next = value.map((each) => (each === from ? to : each)).filter((each) => each !== null);
		return next.length ? next : undefined;
	}
	return value === from ? (to ?? undefined) : value;
}

/** A database shown in another page than its own: its name (its page's title, typed in place) and icon, its page opened. */
export type DatabaseHeading = { title: string; icon: string; rename(title: string): void; open(): void };

/**
 * A database (database-block.ts), as Notion's: its name (shown in another page; its own page's title is it there); its
 * views (表格, 看板, 画廊) and, at their right, filters, order, searching, its settings, 新建; the filters and order in force
 * as chips under them; then the rows as the view has them. Its columns and view are its settings (`config`, `change`);
 * the rows' values are the pages' own (`host`).
 */
export function DatabaseView({
	slug,
	config: stored,
	change: store,
	host,
	heading = null,
}: {
	/** The database's page (which of its views was shown last is kept by it). */
	slug: string;
	/** Its settings as kept (its first view's the fields). */
	config: DatabaseConfig;
	change(next: DatabaseConfig): void;
	host: DatabaseHost;
	heading?: DatabaseHeading | null;
}) {
	// The view shown: the one chosen last here (kept in this browser), else the first.
	const [chosen, setChosen] = useState(() => rememberedView(slug));
	const shownAt = Math.max(0, stored.views.findIndex((view) => view.id !== '' && view.id === chosen));
	const config = useMemo(() => (shownAt === stored.viewIndex ? stored : showView(stored, shownAt)), [stored, shownAt]);
	/** The view shown changed: kept as its settings, the database's as kept (its first view's the fields). */
	const change = (next: DatabaseConfig) => store(switchView(next, 0));
	const choose = (id: string) => {
		setChosen(id);
		rememberView(slug, id);
	};
	const database = useDatabase(config, change, host);
	const [search, setSearch] = useState<string | null>(null);
	const { rows, problem } = database;
	const visible = rows ? visibleRows(rows, config, search ?? '') : [];
	const picked = config.view === 'table' && database.chosenRows.size > 0;
	const askLabel = picked ? t('用勾选的可见行问 AI') : t('用当前视图问 AI');
	const ask = () => {
		const title = heading?.title || host.title?.() || config.title || slug;
		const text = databaseSnapshot({ title, slug }, config, visible, database.chosenRows, Boolean(search?.trim()));
		if (!text) return host.toast(t('当前范围没有可引用的行，请调整勾选或筛选条件'));
		host.askAi?.(text);
	};
	return (
		<div className="db">
			{heading && <Heading heading={heading} />}
			<div className="db-bar">
				<ViewTabs config={config} change={change} store={store} choose={choose} />
				<div className="db-tools">
					{host.askAi && (
						<button type="button" className="db-icon-button" data-database-ask aria-label={askLabel} title={askLabel} disabled={!rows || Boolean(problem)} onClick={ask}>
							<Sparkles aria-hidden />
						</button>
					)}
					<FilterButton config={config} change={change} opened={database.setOpenFilter} />
					<SortButton config={config} change={change} />
					{search === null ? (
						<button type="button" className="db-icon-button" aria-label={t('搜索')} data-database-search onClick={() => setSearch('')}>
							<Search aria-hidden />
						</button>
					) : (
						<SearchField value={search} set={setSearch} />
					)}
					<Settings config={config} change={change} host={host} />
					<NewButton config={config} change={change} host={host} add={() => void database.addRow()} />
				</div>
			</div>
			{database.chosenRows.size > 0 && config.view === 'table' ? (
				<ChosenBar database={database} rows={visible} />
			) : (
				<FilterChips config={config} change={change} openFilter={database.openFilter} setOpenFilter={database.setOpenFilter} />
			)}
			{database.peek && rows && <DatabasePeek database={database} rows={visible} slug={database.peek} />}
			{problem ? (
				<p className="db-note is-error">{problem}</p>
			) : !rows ? (
				<p className="db-note">{t('正在读…')}</p>
			) : config.view === 'board' ? (
				<DatabaseBoard database={database} rows={visible} />
			) : config.view === 'gallery' ? (
				<DatabaseGallery database={database} rows={visible} />
			) : (
				<DatabaseTable database={database} rows={visible} />
			)}
		</div>
	);
}

/** Its name, typed in place (none: 无标题), its icon before it; beside them, its own page opened (整页打开). */
function Heading({ heading }: { heading: DatabaseHeading }) {
	const [typed, setTyped] = useState(heading.title);
	useEffect(() => setTyped(heading.title), [heading.title]);
	const commit = () => typed.trim() !== heading.title && heading.rename(typed.trim());
	return (
		<div className="db-heading">
			<button type="button" className="db-heading-icon" aria-label={t('整页打开')} onClick={heading.open}>
				{heading.icon || <Table2 aria-hidden />}
			</button>
			<input
				className="db-title"
				data-database-title
				value={typed}
				placeholder={t('无标题')}
				onChange={(event) => setTyped(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === 'Enter') event.currentTarget.blur();
					else if (event.key === 'Escape') {
						setTyped(heading.title);
						event.currentTarget.blur();
					}
				}}
			/>
			<button type="button" className="db-icon-button is-wide db-heading-open" onClick={heading.open} data-database-open-page>
				<Maximize2 aria-hidden />
				{t('整页打开')}
			</button>
		</div>
	);
}

const VIEWS_KEY = 'retainnote.databaseView';

/** The view of the database `slug` chosen last in this browser (its id; '' : none). */
function rememberedView(slug: string): string {
	try {
		const kept = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}') as Record<string, unknown>;
		return typeof kept[slug] === 'string' ? kept[slug] : '';
	} catch {
		return '';
	}
}

function rememberView(slug: string, id: string): void {
	try {
		const kept = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}') as Record<string, string>;
		if (id) kept[slug] = id;
		else delete kept[slug];
		localStorage.setItem(VIEWS_KEY, JSON.stringify(kept));
	} catch {
		// Not kept (a private window): the first view next time.
	}
}

/** Every view with an id (the one from before there were several has none till it is written). */
function withIds(views: ViewSettings[]): ViewSettings[] {
	const done: ViewSettings[] = [];
	for (const view of views) done.push(view.id ? view : { ...view, id: freeViewId([...views, ...done]) });
	return done;
}

/** `base` if no view is called so, else `base 2`, `base 3`… */
function freeViewName(views: ViewSettings[], base: string): string {
	const taken = new Set(views.map(viewName));
	if (!taken.has(base)) return base;
	for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

const LAYOUT_ICONS = { table: Table2, board: SquareKanban, gallery: LayoutGrid } as const;
const LayoutIcon = ({ type }: { type: ViewType }) => {
	const Icon = LAYOUT_ICONS[type];
	return <Icon aria-hidden />;
};

/**
 * The views, as Notion's tabs over a database: one clicked is shown; the one shown clicked has its menu (its name typed
 * at the top, 布局, 复制, 删除); + adds one (a table, a board or a gallery, all rows, all columns).
 */
function ViewTabs({ config, change, store, choose }: { config: DatabaseConfig; change(next: DatabaseConfig): void; store(next: DatabaseConfig): void; choose(id: string): void }) {
	const [menu, setMenu] = useState(false);
	const views = keptViews(config);
	/** The views as they now are (the database's settings as kept), `shown` the one to show. */
	const keep = (next: ViewSettings[], shown: number) => {
		const named = withIds(next);
		store(showView({ ...config, views: named }, 0));
		choose(named[shown]!.id);
	};
	const add = (type: ViewType) => keep([...views, newView(config, type, freeViewName(views, layoutName(type)))], views.length);
	return (
		<div className="db-tabs" role="tablist">
			{views.map((view, index) => {
				const tab = (
					<button
						key={view.id || index}
						type="button"
						role="tab"
						aria-selected={index === config.viewIndex}
						className={cn('db-tab', index === config.viewIndex && 'is-active')}
						data-database-view-tab={viewName(view)}
						data-database-view-type={view.type}
						onClick={index === config.viewIndex ? undefined : () => choose(view.id)}
					>
						<LayoutIcon type={view.type} />
						{viewName(view)}
					</button>
				);
				if (index !== config.viewIndex) return tab;
				return (
					<Pop key={view.id || index} open={menu} onOpenChange={setMenu} width={240} trigger={tab}>
						<ViewMenu config={config} views={views} change={change} keep={keep} close={() => setMenu(false)} />
					</Pop>
				);
			})}
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button type="button" className="db-icon-button db-add-view" aria-label={t('新建视图')} data-database-add-view>
						<Plus aria-hidden />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="db-dropdown" onCloseAutoFocus={keepFocus}>
					<DropdownMenuLabel>{t('新建视图')}</DropdownMenuLabel>
					{VIEW_TYPES.map((type) => (
						<DropdownMenuItem key={type} data-database-new-view={type} onSelect={() => add(type)}>
							<LayoutIcon type={type} />
							{layoutName(type)}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

/** The shown view's menu, as Notion's: its name typed at the top (kept as the menu closes); its layout; copied; deleted. */
function ViewMenu({
	config,
	views,
	change,
	keep,
	close,
}: {
	config: DatabaseConfig;
	views: ViewSettings[];
	change(next: DatabaseConfig): void;
	keep(next: ViewSettings[], shown: number): void;
	close(): void;
}) {
	const at = config.viewIndex;
	const view = views[at]!;
	const [name, setName] = useState(viewName(view));
	/** What was typed in the name field (null: nothing: its name as it is, by its layout if it has none). */
	const typed = useRef<string | null>(null);
	const field = useRef<HTMLInputElement>(null);
	const renamed = (next: string | null, all = views) => (next?.trim() && next.trim() !== viewName(view) ? all.map((each, index) => (index === at ? { ...each, name: next.trim() } : each)) : null);
	// Closed with a name typed and not yet kept: kept, with the views as they are then (a layout changed meanwhile);
	// not when it was copied or deleted (kept with those).
	const done = useRef(false);
	const latest = useRef({ renamed, keep });
	latest.current = { renamed, keep };
	useEffect(
		() => () => {
			if (done.current) return;
			const next = latest.current.renamed(typed.current);
			if (next) latest.current.keep(next, at);
		},
		[],
	);
	useEffect(() => field.current?.select(), []);
	const finish = (next: ViewSettings[], shown: number) => {
		done.current = true;
		keep(renamed(typed.current, next) ?? next, shown);
		close();
	};
	const layout = (type: ViewType) => {
		if (type === config.view) return;
		const choices = config.columns.filter((column) => column.type === 'select' || column.type === 'checkbox');
		change({ ...config, view: type, group: type === 'board' ? (config.group ?? choices[0]?.name ?? null) : config.group });
	};
	return (
		<div className="db-menu">
			<label className="db-column-name">
				<LayoutIcon type={config.view} />
				<input
					ref={field}
					autoFocus
					aria-label={t('视图名称')}
					data-database-view-name
					value={name}
					onChange={(event) => {
						setName(event.target.value);
						typed.current = event.target.value;
					}}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
						event.preventDefault();
						close();
					}}
				/>
			</label>
			<div className="db-menu-caption">{t('布局')}</div>
			{VIEW_TYPES.map((type) => (
				<MenuRow key={type} icon={LAYOUT_ICONS[type]} active={config.view === type} note={config.view === type ? <Check aria-hidden /> : null} onClick={() => layout(type)} data-database-view-layout={type}>
					{layoutName(type)}
				</MenuRow>
			))}
			<MenuLine />
			<MenuRow
				icon={Copy}
				onClick={() => {
					const copy = { ...view, id: '', name: freeViewName(views, t('{name} 副本', { name: typed.current?.trim() || viewName(view) })) };
					finish([...views.slice(0, at + 1), copy, ...views.slice(at + 1)], at + 1);
				}}
				data-database-view-action="duplicate"
			>
				{t('复制视图')}
			</MenuRow>
			{views.length > 1 && (
				<MenuRow
					icon={Trash2}
					danger
					onClick={() => {
						done.current = true;
						keep(
							views.filter((_, index) => index !== at),
							Math.max(0, at - 1),
						);
						close();
					}}
					data-database-view-action="delete"
				>
					{t('删除视图')}
				</MenuRow>
			)}
		</div>
	);
}

function SearchField({ value, set }: { value: string; set(next: string | null): void }) {
	return (
		<label className="db-search">
			<Search aria-hidden />
			<input
				autoFocus
				data-database-search-input
				value={value}
				placeholder={t('搜索…')}
				onChange={(event) => set(event.target.value)}
				onBlur={() => !value && set(null)}
				onKeyDown={(event) => event.key === 'Escape' && set(null)}
			/>
			{value && (
				<button type="button" className="db-search-clear" aria-label={t('清除')} onMouseDown={(event) => event.preventDefault()} onClick={() => set(null)}>
					<X aria-hidden />
				</button>
			)}
		</label>
	);
}

function TemplateItems({ config, change, templates }: { config: DatabaseConfig; change(next: DatabaseConfig): void; templates: Array<{ id: string; name: string }> }) {
	return (
		<>
			<DropdownMenuCheckboxItem checked={config.template === null} onCheckedChange={() => change({ ...config, template: null })}>
				{t('空白页')}
			</DropdownMenuCheckboxItem>
			{templates.map((template) => (
				<DropdownMenuCheckboxItem key={template.id} checked={config.template === template.id} onCheckedChange={() => change({ ...config, template: template.id })}>
					{template.name}
				</DropdownMenuCheckboxItem>
			))}
		</>
	);
}

/** ⋯: which columns are shown, which template a new row is made from, what the board is by. */
function Settings({ config, change, host }: { config: DatabaseConfig; change(next: DatabaseConfig): void; host: DatabaseHost }) {
	const [templates, setTemplates] = useState<Array<{ id: string; name: string }>>([]);
	const groups = config.columns.filter((column) => column.type === 'select' || column.type === 'checkbox');
	return (
		<DropdownMenu onOpenChange={(open) => open && void host.templates().then(setTemplates, () => {})}>
			<DropdownMenuTrigger asChild>
				<button type="button" className="db-icon-button" aria-label={t('数据库设置')} data-database-settings>
					<Ellipsis aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="db-dropdown w-60" onCloseAutoFocus={keepFocus}>
				<DropdownMenuLabel>{t('显示的属性')}</DropdownMenuLabel>
				{config.columns.length === 0 && <DropdownMenuItem disabled>{t('还没有属性')}</DropdownMenuItem>}
				{config.columns.map((column) => (
					<DropdownMenuCheckboxItem
						key={column.name}
						checked={!column.hidden}
						data-database-shown={column.name}
						onSelect={(event) => event.preventDefault()}
						onCheckedChange={(shown) => {
							const { hidden: _, ...rest } = column;
							change({
								...config,
								columns: config.columns.map((each) => (each.name === column.name ? (shown ? rest : { ...rest, hidden: true }) : each)),
							});
						}}
					>
						{column.name}
					</DropdownMenuCheckboxItem>
				))}
				<DropdownMenuSeparator />
				{config.view === 'board' && (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>{config.group ? t('分组：{column}', { column: config.group }) : t('分组…')}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="db-dropdown">
							{groups.length === 0 && <DropdownMenuItem disabled>{t('先加一个单选或勾选属性')}</DropdownMenuItem>}
							{groups.map((column) => (
								<DropdownMenuCheckboxItem key={column.name} checked={config.group === column.name} onCheckedChange={() => change({ ...config, group: column.name })}>
									{column.name}
								</DropdownMenuCheckboxItem>
							))}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				)}
				{config.view === 'gallery' && <GallerySettings config={config} change={change} />}
				<DropdownMenuSub>
					<DropdownMenuSubTrigger data-database-open-as-menu>{config.openAs === 'page' ? t('打开方式：整页') : t('打开方式：侧边预览')}</DropdownMenuSubTrigger>
					<DropdownMenuSubContent className="db-dropdown">
						<DropdownMenuCheckboxItem checked={config.openAs === 'peek'} data-database-open-as="peek" onCheckedChange={() => change({ ...config, openAs: 'peek' })}>
							{t('侧边预览')}
						</DropdownMenuCheckboxItem>
						<DropdownMenuCheckboxItem checked={config.openAs === 'page'} data-database-open-as="page" onCheckedChange={() => change({ ...config, openAs: 'page' })}>
							{t('整页')}
						</DropdownMenuCheckboxItem>
					</DropdownMenuSubContent>
				</DropdownMenuSub>
				{config.view === 'table' && (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger data-database-table-group-menu>{config.tableGroup ? t('分组：{column}', { column: config.tableGroup }) : t('分组…')}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="db-dropdown">
							<DropdownMenuCheckboxItem checked={config.tableGroup === null} onCheckedChange={() => change({ ...config, tableGroup: null })}>
								{t('不分组')}
							</DropdownMenuCheckboxItem>
							{groups.length === 0 && <DropdownMenuItem disabled>{t('先加一个单选或勾选属性')}</DropdownMenuItem>}
							{groups.map((column) => (
								<DropdownMenuCheckboxItem key={column.name} checked={config.tableGroup === column.name} data-database-table-group={column.name} onCheckedChange={() => change({ ...config, tableGroup: column.name })}>
									{column.name}
								</DropdownMenuCheckboxItem>
							))}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				)}
				<DropdownMenuSub>
					<DropdownMenuSubTrigger>{t('新页面用的模板')}</DropdownMenuSubTrigger>
					<DropdownMenuSubContent className="db-dropdown">
						<TemplateItems config={config} change={change} templates={templates} />
					</DropdownMenuSubContent>
				</DropdownMenuSub>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

const CARD_SIZE_NAMES = { small: () => t('小'), medium: () => t('中'), large: () => t('大') } as const;

/** A gallery's: what its cards show at their top (卡片预览), and how big they are (卡片大小). */
function GallerySettings({ config, change }: { config: DatabaseConfig; change(next: DatabaseConfig): void }) {
	const urls = config.columns.filter((column) => column.type === 'url');
	const coverName = config.cover === 'none' ? t('不显示') : config.cover === 'page' ? t('页面里的图') : config.cover.column;
	return (
		<>
			<DropdownMenuSub>
				<DropdownMenuSubTrigger data-database-cover-menu>{t('卡片预览：{cover}', { cover: coverName })}</DropdownMenuSubTrigger>
				<DropdownMenuSubContent className="db-dropdown">
					<DropdownMenuCheckboxItem checked={config.cover === 'page'} data-database-cover="page" onCheckedChange={() => change({ ...config, cover: 'page' })}>
						{t('页面里的图')}
					</DropdownMenuCheckboxItem>
					{urls.map((column) => (
						<DropdownMenuCheckboxItem
							key={column.name}
							checked={typeof config.cover === 'object' && config.cover.column === column.name}
							data-database-cover={column.name}
							onCheckedChange={() => change({ ...config, cover: { column: column.name } })}
						>
							{column.name}
						</DropdownMenuCheckboxItem>
					))}
					<DropdownMenuCheckboxItem checked={config.cover === 'none'} data-database-cover="none" onCheckedChange={() => change({ ...config, cover: 'none' })}>
						{t('不显示')}
					</DropdownMenuCheckboxItem>
				</DropdownMenuSubContent>
			</DropdownMenuSub>
			<DropdownMenuSub>
				<DropdownMenuSubTrigger data-database-card-size-menu>{t('卡片大小：{size}', { size: CARD_SIZE_NAMES[config.cardSize]() })}</DropdownMenuSubTrigger>
				<DropdownMenuSubContent className="db-dropdown">
					{CARD_SIZES.map((size) => (
						<DropdownMenuCheckboxItem key={size} checked={config.cardSize === size} data-database-card-size={size} onCheckedChange={() => change({ ...config, cardSize: size })}>
							{CARD_SIZE_NAMES[size]()}
						</DropdownMenuCheckboxItem>
					))}
				</DropdownMenuSubContent>
			</DropdownMenuSub>
		</>
	);
}

/** 新建 (a row, from the template chosen), and beside it ▾: which template. */
function NewButton({ config, change, host, add }: { config: DatabaseConfig; change(next: DatabaseConfig): void; host: DatabaseHost; add(): void }) {
	const [templates, setTemplates] = useState<Array<{ id: string; name: string }>>([]);
	return (
		<div className="db-new">
			<button type="button" className="db-new-main" data-database-add onClick={add}>
				{t('新建')}
			</button>
			<DropdownMenu onOpenChange={(open) => open && void host.templates().then(setTemplates, () => {})}>
				<DropdownMenuTrigger asChild>
					<button type="button" className="db-new-more" aria-label={t('新建用哪个模板')}>
						<ChevronDown aria-hidden />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="db-dropdown w-56" onCloseAutoFocus={keepFocus}>
					<DropdownMenuLabel>{t('新页面用的模板')}</DropdownMenuLabel>
					<TemplateItems config={config} change={change} templates={templates} />
					<DropdownMenuSeparator />
					<DropdownMenuItem onSelect={add}>
						<Plus aria-hidden />
						{t('新建一页')}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

/**
 * The rows chosen by their boxes (as Notion's): how many; a value set in all of them (a choice, a box, today, or
 * emptied); copied as a spreadsheet's rows; deleted (asked once); let go of.
 */
function ChosenBar({ database, rows }: { database: Database; rows: Row[] }) {
	const { config, chosenRows, host } = database;
	const chosen = rows.filter((row) => chosenRows.has(row.slug));
	const columns = config.columns.filter((column) => !column.hidden);
	const today = new Date();
	const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
	const copy = () => {
		const text = tableText([[TITLE, ...columns.map((column) => column.name)], ...chosen.map((row) => [copiedText(row, TITLE), ...columns.map((column) => copiedText(row, column))])]);
		void navigator.clipboard.writeText(text).then(
			() => host.toast(t('已复制 {count} 行', { count: chosen.length })),
			() => host.toast(t('没能复制'), true),
		);
	};
	return (
		<div className="db-chosen" data-database-chosen>
			<span className="db-chosen-count">{t('已选 {count} 行', { count: chosen.length })}</span>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button type="button" className="db-icon-button is-wide" data-database-chosen-edit>
						<PencilLine aria-hidden />
						{t('编辑属性')}
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="db-dropdown w-56" onCloseAutoFocus={keepFocus}>
					{columns.length === 0 && <DropdownMenuItem disabled>{t('还没有属性')}</DropdownMenuItem>}
					{columns.map((column) => (
						<DropdownMenuSub key={column.name}>
							<DropdownMenuSubTrigger data-database-chosen-column={column.name}>{column.name}</DropdownMenuSubTrigger>
							<DropdownMenuSubContent className="db-dropdown">
								{(column.type === 'select' || column.type === 'multi') &&
									(column.options ?? []).map((option) => (
										<DropdownMenuItem key={option} data-database-chosen-value={option} onSelect={() => void database.setChosen(column, column.type === 'multi' ? [option] : option)}>
											{option}
										</DropdownMenuItem>
									))}
								{column.type === 'checkbox' && (
									<>
										<DropdownMenuItem onSelect={() => void database.setChosen(column, true)}>{t('勾上')}</DropdownMenuItem>
										<DropdownMenuItem onSelect={() => void database.setChosen(column, false)}>{t('取消勾选')}</DropdownMenuItem>
									</>
								)}
								{column.type === 'date' && <DropdownMenuItem onSelect={() => void database.setChosen(column, day)}>{t('今天')}</DropdownMenuItem>}
								{column.type !== 'checkbox' && (
									<>
										{(((column.type === 'select' || column.type === 'multi') && (column.options ?? []).length > 0) || column.type === 'date') && <DropdownMenuSeparator />}
										<DropdownMenuItem data-database-chosen-empty={column.name} onSelect={() => void database.setChosen(column, null)}>
											{t('清空')}
										</DropdownMenuItem>
									</>
								)}
							</DropdownMenuSubContent>
						</DropdownMenuSub>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
			<button type="button" className="db-icon-button is-wide" onClick={copy} data-database-chosen-copy>
				<Copy aria-hidden />
				{t('复制')}
			</button>
			<button type="button" className="db-icon-button is-wide is-danger" onClick={() => void database.removeChosen()} data-database-chosen-delete>
				<Trash2 aria-hidden />
				{t('删除')}
			</button>
			<button type="button" className="db-icon-button" aria-label={t('取消选择')} onClick={() => database.letRowsGo()} data-database-chosen-close>
				<X aria-hidden />
			</button>
		</div>
	);
}
