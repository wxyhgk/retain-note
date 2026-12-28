import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, GripVertical, ListFilter, Plus, Trash2, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { asks, countRules, filterOps, foldedFilters, TITLE, type ColumnType, type DatabaseConfig, type Filter, type FilterOp } from '@blog/database/config.ts';
import { AdvancedFilter } from './database-advanced-filter';
import { DayValue, groupText, newFilter, opName, OptionValues, typeOf, ValueField, valueText } from './database-filter-value';
import { belowMiddle, Choose, MenuLine, MenuRow, Pop, TYPE_ICONS } from './database-parts';

/** Filters and order, as Notion's: the toolbar's buttons, the chips of those in force under it, and what each chip opens. */

/** The filter whose chip is open: one of `filter`, by its place; 高级筛选's; none. */
export type OpenFilter = number | 'advanced' | null;

type Props = { config: DatabaseConfig; change(next: DatabaseConfig): void };

/** The columns (标题 first), to pick one: to filter by it, to sort by it. */
function PropertyPicker({ config, pick, caption, children }: Props & { pick(column: string): void; caption: string; children?: ReactNode }) {
	const [query, setQuery] = useState('');
	const names = [TITLE, ...config.columns.map((column) => column.name)].filter((name) => !query.trim() || name.toLocaleLowerCase('zh-CN').includes(query.trim().toLocaleLowerCase('zh-CN')));
	return (
		<div className="db-menu">
			<input
				className="db-field"
				autoFocus
				placeholder={caption}
				value={query}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => event.key === 'Enter' && names[0] && pick(names[0])}
				data-database-property-search
			/>
			{names.map((name) => (
				<MenuRow key={name} icon={TYPE_ICONS[typeOf(config, name)]} onClick={() => pick(name)} data-database-property={name}>
					{name}
				</MenuRow>
			))}
			{!query.trim() && children}
		</div>
	);
}

/** 高级筛选, and how many conditions there are in it. */
export const advancedName = (config: DatabaseConfig) => (config.filterGroup ? `${t('高级筛选')} · ${countRules(config.filterGroup)}` : t('高级筛选'));

/** Under the columns to filter by: 高级筛选. */
function ToAdvanced({ onClick }: { onClick(): void }) {
	return (
		<>
			<MenuLine />
			<MenuRow icon={ListFilter} onClick={onClick} data-database-advanced>
				{t('高级筛选')}
			</MenuRow>
		</>
	);
}

/** 筛选 in the toolbar: a column picked, its filter added and opened. */
export function FilterButton({ config, change, open, setOpen, opened }: Props & { open: boolean; setOpen(open: boolean): void; opened(index: number | 'advanced'): void }) {
	return (
		<Pop
			open={open}
			onOpenChange={setOpen}
			align="end"
			width={240}
			trigger={
				<button type="button" className={cn('db-icon-button', (config.filter.length > 0 || config.filterGroup) && 'is-on')} aria-label={t('筛选')} title={t('筛选')} data-database-filter>
					<ListFilter aria-hidden />
				</button>
			}
		>
			<PropertyPicker
				config={config}
				change={change}
				caption={t('按哪个属性筛选…')}
				pick={(column) => {
					setOpen(false);
					change({
						...config,
						filter: [...config.filter, newFilter(config, column)],
					});
					// Opened once the chip is there.
					requestAnimationFrame(() => opened(config.filter.length));
				}}
			>
				<ToAdvanced
					onClick={() => {
						setOpen(false);
						requestAnimationFrame(() => opened('advanced'));
					}}
				/>
			</PropertyPicker>
		</Pop>
	);
}

/** 排序 in the toolbar: the order's editor. */
export function SortButton({ config, change }: Props) {
	return (
		<Pop
			align="end"
			width={config.sorts.length ? 340 : 240}
			trigger={
				<button type="button" className={cn('db-icon-button', config.sorts.length > 0 && 'is-on')} aria-label={t('排序')} title={t('排序')} data-database-sort>
					<ArrowUpDown aria-hidden />
				</button>
			}
		>
			<SortEditor config={config} change={change} />
		</Pop>
	);
}

const SORT_DRAG = 'text/x-retainnote-sort';

/** The order: by which columns, which way (the first deciding, the next between those equal by it…). */
export function SortEditor({ config, change }: Props) {
	const [adding, setAdding] = useState(false);
	const [drop, setDrop] = useState<{ column: string; after: boolean } | null>(null);
	const names = [TITLE, ...config.columns.map((column) => column.name)];
	if (!config.sorts.length || adding) {
		return (
			<PropertyPicker
				config={config}
				change={change}
				caption={t('按哪个属性排序…')}
				pick={(column) => {
					setAdding(false);
					change({
						...config,
						sorts: [...config.sorts.filter((each) => each.column !== column), { column, dir: 'asc' }],
					});
				}}
			/>
		);
	}
	return (
		<div className="db-menu">
			{config.sorts.map((sort, index) => (
				<div
					key={sort.column}
					className={cn('db-sort-row', drop?.column === sort.column && (drop.after ? 'is-drop-after' : 'is-drop-before'))}
					data-database-sort-row={sort.column}
					onDragOver={(event: DragEvent) => {
						if (!event.dataTransfer.types.includes(SORT_DRAG)) return;
						event.preventDefault();
						const after = belowMiddle(event);
						if (drop?.column !== sort.column || drop.after !== after) setDrop({ column: sort.column, after });
					}}
					onDragLeave={() => setDrop(null)}
					onDrop={(event) => {
						const moved = config.sorts.find((each) => each.column === event.dataTransfer.getData(SORT_DRAG));
						setDrop(null);
						if (!moved) return;
						event.preventDefault();
						if (moved.column === sort.column) return;
						const rest = config.sorts.filter((each) => each !== moved);
						rest.splice(rest.findIndex((each) => each.column === sort.column) + (belowMiddle(event) ? 1 : 0), 0, moved);
						change({ ...config, sorts: rest });
					}}
				>
					{/* Which decides first: dragged, when there are several. */}
					{config.sorts.length > 1 && (
						<span
							className="db-sort-grip"
							draggable
							data-database-sort-grip={sort.column}
							onDragStart={(event) => {
								event.dataTransfer.setData(SORT_DRAG, sort.column);
								event.dataTransfer.effectAllowed = 'move';
								const row = event.currentTarget.parentElement;
								if (row) event.dataTransfer.setDragImage(row, 8, 16);
							}}
							onDragEnd={() => setDrop(null)}
						>
							<GripVertical aria-hidden />
						</span>
					)}
					<Choose
						aria-label={t('按哪个属性排序…')}
						value={sort.column}
						onChange={(event) =>
							change({
								...config,
								sorts: config.sorts
									.map((each, at) => (at === index ? { ...each, column: event.target.value } : each))
									.filter((each, at, all) => all.findIndex((other) => other.column === each.column) === at),
							})
						}
					>
						{names.map((name) => (
							<option key={name}>{name}</option>
						))}
					</Choose>
					<Choose
						aria-label={t('升序还是降序')}
						value={sort.dir}
						data-database-sort-dir
						onChange={(event) =>
							change({
								...config,
								sorts: config.sorts.map((each, at) => (at === index ? { ...each, dir: event.target.value as 'asc' | 'desc' } : each)),
							})
						}
					>
						<option value="asc">{t('升序')}</option>
						<option value="desc">{t('降序')}</option>
					</Choose>
					<button
						type="button"
						className="db-icon-button"
						aria-label={t('去掉这条')}
						onClick={() =>
							change({
								...config,
								sorts: config.sorts.filter((_, at) => at !== index),
							})
						}
					>
						<X aria-hidden />
					</button>
				</div>
			))}
			<MenuLine />
			<MenuRow icon={Plus} onClick={() => setAdding(true)}>
				{t('添加排序')}
			</MenuRow>
			<MenuRow icon={Trash2} onClick={() => change({ ...config, sorts: [] })}>
				{t('删除排序')}
			</MenuRow>
		</div>
	);
}

/**
 * Under the toolbar, when the view is filtered or sorted: a chip for the order, one for 高级筛选, one for each filter, and
 * + 筛选; `kept`, how many rows just made are shown though they do not pass.
 */
export function FilterChips({
	config,
	change,
	openFilter,
	setOpenFilter,
	kept,
}: Props & {
	openFilter: OpenFilter;
	setOpenFilter(index: OpenFilter): void;
	kept: number;
}) {
	const [adding, setAdding] = useState(false);
	const bar = useRef<HTMLDivElement>(null);
	const advanced = openFilter === 'advanced';
	const latest = useRef<Props | null>(null);
	latest.current = { config, change };
	useEffect(() => () => void (latest.current = null), []);
	// 高级筛选 closed with no 或 left in it: chips again, the file as without groups (once what was typed in it is kept).
	useEffect(() => {
		if (!advanced) return;
		const view = config.viewIndex;
		return () =>
			void setTimeout(() => {
				const now = latest.current;
				if (!now?.config.filterGroup || now.config.viewIndex !== view) return;
				const folded = foldedFilters(now.config);
				if (!folded.filterGroup) now.change({ ...now.config, ...folded });
			}, 250);
	}, [advanced]);
	if (!config.filter.length && !config.filterGroup && !config.sorts.length && !advanced && !kept) return null;
	const first = config.sorts[0];
	// (With no group yet, the filters are what 高级筛选 is of while it is open: not on chips too.)
	const chips = advanced && !config.filterGroup ? [] : config.filter;
	const openAdvanced = () => requestAnimationFrame(() => setOpenFilter('advanced'));
	return (
		<div className="db-chips" ref={bar}>
			{first && (
				<Pop
					width={340}
					trigger={
						<button type="button" className="db-chip is-on" data-database-sort-chip>
							{config.sorts.length === 1 ? first.dir === 'asc' ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden /> : <ArrowUpDown aria-hidden />}
							{config.sorts.length === 1 ? first.column : t('{count} 条排序', { count: config.sorts.length })}
							<ChevronDown aria-hidden className="db-chip-caret" />
						</button>
					}
				>
					<SortEditor config={config} change={change} />
				</Pop>
			)}
			{first && (chips.length > 0 || config.filterGroup || advanced) && <span className="db-chips-line" />}
			{(config.filterGroup || advanced) && (
				<Pop
					open={advanced}
					onOpenChange={(open) => setOpenFilter(open ? 'advanced' : null)}
					width={600}
					className="db-advanced"
					restore={() => {
						// Its chip, or (gone with it) 筛选 in the toolbar.
						const own = bar.current?.querySelector<HTMLElement>('[data-database-advanced-chip]');
						(own ?? bar.current?.parentElement?.querySelector<HTMLElement>('[data-database-filter]'))?.focus({ preventScroll: true });
					}}
					trigger={
						<button type="button" className={cn('db-chip', config.filterGroup && asks(config.filterGroup) && 'is-on')} title={config.filterGroup && groupText(config.filterGroup, (filter) => chipText(config, filter))} data-database-advanced-chip>
							<ListFilter aria-hidden />
							<span className="db-chip-text">{advancedName(config)}</span>
							<ChevronDown aria-hidden className="db-chip-caret" />
						</button>
					}
				>
					<AdvancedFilter config={config} change={change} close={() => setOpenFilter(null)} />
				</Pop>
			)}
			{chips.map((filter, index) => (
				<Pop
					key={`${filter.column}-${index}`}
					open={openFilter === index}
					onOpenChange={(open) => setOpenFilter(open ? index : null)}
					width={filterWidth(typeOf(config, filter.column))}
					trigger={
						<button type="button" className={cn('db-chip', asks(filter) && 'is-on')} data-database-filter-chip={filter.column}>
							<FilterIcon config={config} column={filter.column} />
							<span className="db-chip-text">{chipText(config, filter)}</span>
							<ChevronDown aria-hidden className="db-chip-caret" />
						</button>
					}
				>
					<FilterEditor
						config={config}
						change={change}
						index={index}
						close={() => setOpenFilter(null)}
						toAdvanced={() => {
							setOpenFilter(null);
							if (config.filterGroup) {
								const { match, rules } = config.filterGroup;
								change({ ...config, filter: config.filter.filter((each) => each !== filter), filterGroup: { match, rules: [...rules, filter] } });
							}
							openAdvanced();
						}}
					/>
				</Pop>
			))}
			<Pop
				open={adding}
				onOpenChange={setAdding}
				width={240}
				trigger={
					<button type="button" className="db-chip is-add" data-database-add-filter>
						<Plus aria-hidden />
						{t('筛选')}
					</button>
				}
			>
				<PropertyPicker
					config={config}
					change={change}
					caption={t('按哪个属性筛选…')}
					pick={(column) => {
						setAdding(false);
						change({
							...config,
							filter: [...config.filter, newFilter(config, column)],
						});
						requestAnimationFrame(() => setOpenFilter(config.filter.length));
					}}
				>
					<ToAdvanced
						onClick={() => {
							setAdding(false);
							openAdvanced();
						}}
					/>
				</PropertyPicker>
			</Pop>
			{kept > 0 && (
				<span className="db-chips-note" role="status" data-database-kept>
					{t('新建的 {count} 行不符合筛选，先留在这里，换了筛选或重新打开后收起', { count: kept })}
				</span>
			)}
		</div>
	);
}

function FilterIcon({ config, column }: { config: DatabaseConfig; column: string }) {
	const Icon = TYPE_ICONS[typeOf(config, column)];
	return <Icon aria-hidden />;
}

const filterWidth = (type: ColumnType | 'title') => (type === 'date' ? 280 : 260);
export function chipText(config: DatabaseConfig, filter: Filter): string {
	const type = typeOf(config, filter.column);
	if (filter.op === 'checked') return `${filter.column}：${filter.value === 'false' ? t('未勾选') : t('已勾选')}`;
	if (filter.op === 'empty' || filter.op === 'not-empty') return `${filter.column}：${opName(filter.op, type)}`;
	if (!asks(filter)) return filter.column;
	const value = valueText(config, filter);
	const plain = filter.op === 'contains' || filter.op === 'any';
	return `${filter.column}：${plain ? '' : `${opName(filter.op, type)} `}${value}`;
}

/** One filter: on which column, how (`op`), of what; or taken away. */
function FilterEditor({ config, change, index, close, toAdvanced }: Props & { index: number; close(): void; toAdvanced(): void }) {
	const filter = config.filter[index];
	if (!filter) return null;
	const type = typeOf(config, filter.column);
	const set = (next: Partial<Filter>) =>
		change({
			...config,
			filter: config.filter.map((each, at) => (at === index ? { ...each, ...next } : each)),
		});
	const asked = filter.op !== 'empty' && filter.op !== 'not-empty';
	return (
		<div className="db-menu db-filter">
			<div className="db-filter-head">
				<span className="db-filter-column">{filter.column}</span>
				{type !== 'checkbox' && (
					<Choose className="is-plain" aria-label={t('怎么比')} value={filter.op} data-database-filter-op onChange={(event) => set({ op: event.target.value as FilterOp })}>
						{filterOps(type).map((op) => (
							<option key={op} value={op}>
								{opName(op, type)}
							</option>
						))}
					</Choose>
				)}
				<span className="db-grow" />
				<button
					type="button"
					className="db-icon-button"
					aria-label={t('删除这条筛选')}
					data-database-remove-filter
					onClick={() => {
						close();
						change({
							...config,
							filter: config.filter.filter((_, at) => at !== index),
						});
					}}
				>
					<Trash2 aria-hidden />
				</button>
			</div>
			{type === 'checkbox' ? (
				<>
					<MenuRow active={filter.value !== 'false'} onClick={() => set({ value: 'true' })} note={filter.value !== 'false' ? <Check aria-hidden /> : undefined}>
						{t('已勾选')}
					</MenuRow>
					<MenuRow active={filter.value === 'false'} onClick={() => set({ value: 'false' })} note={filter.value === 'false' ? <Check aria-hidden /> : undefined}>
						{t('未勾选')}
					</MenuRow>
				</>
			) : !asked ? null : type === 'select' || type === 'multi' ? (
				<OptionValues column={config.columns.find((column) => column.name === filter.column) ?? {}} value={filter.value} set={(value) => set({ value })} />
			) : type === 'date' ? (
				<DayValue value={filter.value} set={(value) => set({ value })} />
			) : (
				<ValueField autoFocus value={typeof filter.value === 'string' ? filter.value : ''} numeric={type === 'number'} set={(value) => set({ value })} entered={close} />
			)}
			<MenuLine />
			<MenuRow icon={ListFilter} onClick={toAdvanced} data-database-to-advanced>
				{config.filterGroup ? t('放进高级筛选') : t('转成高级筛选')}
			</MenuRow>
		</div>
	);
}
