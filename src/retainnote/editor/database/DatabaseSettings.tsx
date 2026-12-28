import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, FileStack, GalleryThumbnails, GripVertical, Group, ListFilter, Maximize2, PanelRight, Plus, Scaling, Settings2, ArrowUpDown, ViewBoard, ViewCalendar, ViewChart, ViewGallery, ViewList, ViewTable, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Switch } from '@retainnote/ui/switch';
import { CARD_SIZES, countRules, chartOf, layoutName, newChart, TITLE, VIEW_TYPES, type CardSize, type Column, type DatabaseConfig, type ViewType } from '@blog/database/config.ts';
import { calendarColumn } from '@blog/database/calendar.ts';
import { ChartChoices, chartKindName } from './DatabaseChartSettings';
import { advancedName, chipText, SortEditor } from './database-filters';
import { belowMiddle, MenuLine, MenuRow, Pop, TYPE_ICONS } from './database-parts';
import type { Database } from './DatabaseView';

export const LAYOUT_ICONS = { table: ViewTable, board: ViewBoard, gallery: ViewGallery, calendar: ViewCalendar, list: ViewList, chart: ViewChart } as const;

/** The view shown laid out as `type` (a board by the column it was by, else the first choice there is; a calendar the same, of days; a chart by the first of choices). */
export function laidOut(config: DatabaseConfig, type: ViewType): DatabaseConfig {
	if (type === config.view) return config;
	const dated = type === 'calendar' ? calendarColumn(config) : null;
	return { ...config, view: type, group: type === 'board' ? (config.group ?? groupColumns(config)[0]?.name ?? null) : config.group, ...(dated ? { calendarBy: dated.name } : {}), ...(type === 'chart' ? { chart: newChart(config.columns, config.chart) } : {}) };
}

const groupColumns = (config: DatabaseConfig) => config.columns.filter((column) => column.type === 'select' || column.type === 'checkbox');
const cardSizeName = (size: CardSize) => ({ small: t('小'), medium: t('中'), large: t('大') })[size];

type Page = 'main' | 'layout' | 'chart' | 'shown' | 'filter' | 'sort' | 'group' | 'open' | 'cover' | 'size' | 'date' | 'template';
/** The page one goes back to from each (those not said: the first). */
const BACK: Partial<Record<Page, Page>> = { open: 'layout', cover: 'layout', size: 'layout', date: 'layout' };

/**
 * The view's settings, as Notion's panel from the sliders at the top right: a line for each (布局, 显示的属性, 筛选, 排序,
 * 分组…) with what it is now, each opening its own page of the panel, ← back.
 */
export function SettingsButton({ database }: { database: Database }) {
	const { config, change, host } = database;
	const { settingsOpen: open, setSettingsOpen: setOpen } = database;
	const [page, setPage] = useState<Page>('main');
	const [templates, setTemplates] = useState<Array<{ id: string; name: string }>>([]);
	const close = () => setOpen(false);
	// Opened (from the sliders, or a view's menu): at its first page.
	useEffect(() => {
		if (!open) return;
		setPage('main');
		void host.templates().then(setTemplates, () => {});
	}, [open]);
	const shownCount = config.columns.filter((column) => !column.hidden).length;
	const group = config.view === 'board' ? config.group : config.view === 'table' ? config.tableGroup : null;
	const template = config.template === null ? t('空白页') : (templates.find((each) => each.id === config.template)?.name ?? config.template);
	const titles: Record<Page, string> = {
		main: t('视图设置'),
		layout: t('布局'),
		chart: t('图表'),
		shown: t('显示的属性'),
		filter: t('筛选'),
		sort: t('排序'),
		group: t('分组'),
		open: t('打开方式'),
		cover: t('卡片预览'),
		size: t('卡片大小'),
		date: t('按哪个日期'),
		template: t('新页面用的模板'),
	};
	const line = (to: Page, icon: typeof Plus, note: ReactNode, mark: `data-${string}`) => (
		<MenuRow
			icon={icon}
			onClick={() => setPage(to)}
			note={
				<>
					<span className="db-note-text">{note}</span>
					<ChevronRight aria-hidden />
				</>
			}
			{...{ [mark]: '' }}
		>
			{titles[to]}
		</MenuRow>
	);
	return (
		<Pop
			open={open}
			onOpenChange={setOpen}
			align="end"
			width={290}
			trigger={
				<button type="button" className="db-icon-button" aria-label={t('视图设置')} title={t('视图设置')} data-database-settings>
					<Settings2 aria-hidden />
				</button>
			}
		>
			<div className="db-menu db-panel" data-database-settings-page={page}>
				<div className="db-panel-head">
					{page !== 'main' && (
						<button type="button" className="db-icon-button" aria-label={t('返回')} data-database-settings-back onClick={() => setPage(BACK[page] ?? 'main')}>
							<ChevronLeft aria-hidden />
						</button>
					)}
					<span className="db-panel-title">{titles[page]}</span>
					<button type="button" className="db-icon-button" aria-label={t('关闭')} onClick={close}>
						<X aria-hidden />
					</button>
				</div>
				{page === 'main' && (
					<>
						{line('layout', LAYOUT_ICONS[config.view], layoutName(config.view), 'data-database-layout-menu')}
						{config.view === 'chart' && line('chart', ViewChart, chartKindName(chartOf(config).kind), 'data-database-chart-menu')}
						{line('shown', Eye, shownCount, 'data-database-shown-menu')}
						{line('filter', ListFilter, config.filter.length + (config.filterGroup ? countRules(config.filterGroup) : 0) || '', 'data-database-filter-menu')}
						{line('sort', ArrowUpDown, config.sorts.length || '', 'data-database-sort-menu')}
						{(config.view === 'table' || config.view === 'board') && line('group', Group, group ?? t('无'), 'data-database-table-group-menu')}
						<MenuLine />
						{line('template', FileStack, template, 'data-database-template-menu')}
					</>
				)}
				{page === 'layout' && (
					<>
						<div className="db-layouts" role="radiogroup" aria-label={t('布局')}>
							{VIEW_TYPES.map((type) => {
								const Icon = LAYOUT_ICONS[type];
								return (
									<button key={type} type="button" role="radio" aria-checked={config.view === type} className="db-layout" data-database-layout={type} onClick={() => change(laidOut(config, type))}>
										<Icon aria-hidden />
										{layoutName(type)}
									</button>
								);
							})}
						</div>
						{config.view === 'table' && <WrapAll config={config} change={change} />}
						{config.view === 'gallery' && (
							<>
								{line('cover', GalleryThumbnails, coverName(config), 'data-database-cover-menu')}
								{line('size', Scaling, cardSizeName(config.cardSize), 'data-database-card-size-menu')}
							</>
						)}
						{config.view === 'calendar' && line('date', TYPE_ICONS.date, calendarColumn(config)?.name ?? t('无'), 'data-database-calendar-by-menu')}
						{line('open', PanelRight, config.openAs === 'page' ? t('整页') : t('侧边预览'), 'data-database-open-as-menu')}
					</>
				)}
				{page === 'chart' && <ChartChoices config={config} change={change} />}
				{page === 'shown' && <ShownColumns database={database} />}
				{page === 'filter' && (
					<>
						{config.filter.map((filter, index) => (
							<MenuRow
								key={index}
								icon={TYPE_ICONS[filter.column === TITLE ? 'title' : (config.columns.find((column) => column.name === filter.column)?.type ?? 'text')]}
								note={<ChevronRight aria-hidden />}
								onClick={() => {
									close();
									// Its chip under the toolbar opened, once this one is closed.
									requestAnimationFrame(() => database.setOpenFilter(index));
								}}
								data-database-settings-filter={filter.column}
							>
								{chipText(config, filter)}
							</MenuRow>
						))}
						{config.filter.length === 0 && !config.filterGroup && <div className="db-menu-caption">{t('还没有筛选，显示所有行')}</div>}
						<MenuRow
							icon={Plus}
							onClick={() => {
								close();
								requestAnimationFrame(() => database.setPickingFilter(true));
							}}
							data-database-settings-add-filter
						>
							{t('添加筛选')}
						</MenuRow>
						<MenuRow
							icon={ListFilter}
							note={<ChevronRight aria-hidden />}
							onClick={() => {
								close();
								requestAnimationFrame(() => database.setOpenFilter('advanced'));
							}}
							data-database-settings-advanced
						>
							{advancedName(config)}
						</MenuRow>
					</>
				)}
				{page === 'sort' && <SortEditor config={config} change={change} />}
				{page === 'group' && <GroupChoices config={config} change={change} />}
				{page === 'open' && (
					<>
						<Choice on={config.openAs === 'peek'} icon={PanelRight} pick={() => change({ ...config, openAs: 'peek' })} mark={{ 'data-database-open-as': 'peek' }}>
							{t('侧边预览')}
						</Choice>
						<Choice on={config.openAs === 'page'} icon={Maximize2} pick={() => change({ ...config, openAs: 'page' })} mark={{ 'data-database-open-as': 'page' }}>
							{t('整页')}
						</Choice>
					</>
				)}
				{page === 'cover' && (
					<>
						<Choice on={config.cover === 'page'} pick={() => change({ ...config, cover: 'page' })} mark={{ 'data-database-cover': 'page' }}>
							{t('页面里的图')}
						</Choice>
						{config.columns
							.filter((column) => column.type === 'url')
							.map((column) => (
								<Choice
									key={column.name}
									on={typeof config.cover === 'object' && config.cover.column === column.name}
									pick={() => change({ ...config, cover: { column: column.name } })}
									mark={{ 'data-database-cover': column.name }}
								>
									{column.name}
								</Choice>
							))}
						<Choice on={config.cover === 'none'} pick={() => change({ ...config, cover: 'none' })} mark={{ 'data-database-cover': 'none' }}>
							{t('不显示')}
						</Choice>
					</>
				)}
				{page === 'size' &&
					CARD_SIZES.map((size) => (
						<Choice key={size} on={config.cardSize === size} pick={() => change({ ...config, cardSize: size })} mark={{ 'data-database-card-size': size }}>
							{cardSizeName(size)}
						</Choice>
					))}
				{page === 'date' && <DateChoices config={config} change={change} />}
				{page === 'template' && (
					<>
						<Choice on={config.template === null} pick={() => change({ ...config, template: null })}>
							{t('空白页')}
						</Choice>
						{templates.map((each) => (
							<Choice key={each.id} on={config.template === each.id} pick={() => change({ ...config, template: each.id })}>
								{each.name}
							</Choice>
						))}
					</>
				)}
			</div>
		</Pop>
	);
}

/** One of several, the one it is now ticked. */
function Choice({ on, icon, pick, mark = {}, children }: { on: boolean; icon?: typeof Plus; pick(): void; mark?: Record<`data-${string}`, string>; children: ReactNode }) {
	return (
		<MenuRow icon={icon} active={on} note={on ? <Check aria-hidden /> : null} onClick={pick} {...mark}>
			{children}
		</MenuRow>
	);
}

const coverName = (config: DatabaseConfig) => (config.cover === 'none' ? t('不显示') : config.cover === 'page' ? t('页面里的图') : config.cover.column);

/** 全部换行显示: every column and the titles on as many lines as they take, or on one. */
function WrapAll({ config, change }: { config: DatabaseConfig; change(next: DatabaseConfig): void }) {
	const all = config.titleWrap && config.columns.every((column) => column.wrap);
	return (
		<label className="db-menu-row db-switch-row">
			<span className="db-menu-label">{t('全部换行显示')}</span>
			<Switch
				size="sm"
				checked={all}
				data-database-wrap-all
				onCheckedChange={(on) => change({ ...config, titleWrap: on, columns: config.columns.map(({ wrap: _, ...column }) => (on ? { ...column, wrap: true } : column)) })}
			/>
		</label>
	);
}

/** What the board's lists, or the table's groups, are by. */
function GroupChoices({ config, change }: { config: DatabaseConfig; change(next: DatabaseConfig): void }) {
	const columns = groupColumns(config);
	const board = config.view === 'board';
	return (
		<>
			{!board && (
				<Choice on={config.tableGroup === null} pick={() => change({ ...config, tableGroup: null })}>
					{t('不分组')}
				</Choice>
			)}
			{columns.length === 0 && <div className="db-menu-caption">{t('先加一个单选或勾选属性')}</div>}
			{columns.map((column) => (
				<Choice
					key={column.name}
					icon={TYPE_ICONS[column.type]}
					on={(board ? config.group : config.tableGroup) === column.name}
					pick={() => change(board ? { ...config, group: column.name } : { ...config, tableGroup: column.name })}
					mark={{ 'data-database-table-group': column.name }}
				>
					{column.name}
				</Choice>
			))}
		</>
	);
}

/** The date column a calendar's rows are put on the days by. */
function DateChoices({ config, change }: { config: DatabaseConfig; change(next: DatabaseConfig): void }) {
	const dates = config.columns.filter((column) => column.type === 'date');
	if (!dates.length) return <div className="db-menu-caption">{t('先加一个日期属性')}</div>;
	return dates.map((column) => (
		<Choice key={column.name} icon={TYPE_ICONS.date} on={calendarColumn(config)?.name === column.name} pick={() => change({ ...config, calendarBy: column.name })} mark={{ 'data-database-calendar-by': column.name }}>
			{column.name}
		</Choice>
	));
}

const SHOWN_DRAG = 'text/x-retainnote-shown';

/** 显示的属性, as Notion's: those shown, then those hidden, each its eye to hide or show it; its ⋮⋮ dragged, its place among the columns. */
function ShownColumns({ database }: { database: Database }) {
	const { config, change } = database;
	const [drop, setDrop] = useState<{ name: string; after: boolean } | null>(null);
	const shown = config.columns.filter((column) => !column.hidden);
	const hidden = config.columns.filter((column) => column.hidden);
	const hideAll = (hide: boolean) => change({ ...config, columns: config.columns.map(({ hidden: _, ...column }) => (hide ? { ...column, hidden: true } : column)) });
	const over = (name: string) => (event: DragEvent) => {
		if (!event.dataTransfer.types.includes(SHOWN_DRAG)) return;
		event.preventDefault();
		const after = belowMiddle(event);
		if (drop?.name !== name || drop.after !== after) setDrop({ name, after });
	};
	const row = (column: Column) => {
		const Icon = TYPE_ICONS[column.type];
		return (
			<div
				key={column.name}
				className={cn('db-shown-row', drop?.name === column.name && (drop.after ? 'is-drop-after' : 'is-drop-before'))}
				draggable
				data-database-shown-row={column.name}
				onDragStart={(event) => {
					event.dataTransfer.setData(SHOWN_DRAG, column.name);
					event.dataTransfer.effectAllowed = 'move';
				}}
				onDragOver={over(column.name)}
				onDragLeave={() => setDrop(null)}
				onDragEnd={() => setDrop(null)}
				onDrop={(event) => {
					const moved = event.dataTransfer.getData(SHOWN_DRAG);
					setDrop(null);
					if (!moved) return;
					event.preventDefault();
					database.moveColumn(moved, column.name, belowMiddle(event));
				}}
			>
				<GripVertical aria-hidden className="db-option-grip" />
				<button type="button" className="db-menu-row" aria-pressed={!column.hidden} title={column.hidden ? t('显示') : t('隐藏')} data-database-shown={column.name} onClick={() => database.hideColumn(column, !column.hidden)}>
					<Icon aria-hidden className="db-menu-icon" />
					<span className="db-menu-label">{column.name}</span>
					<span className="db-menu-note">{column.hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}</span>
				</button>
			</div>
		);
	};
	const head = (text: string, action: string, hide: boolean) => (
		<div className="db-menu-caption db-shown-head">
			{text}
			<button type="button" data-database-shown-all={hide ? 'hide' : 'show'} onClick={() => hideAll(hide)}>
				{action}
			</button>
		</div>
	);
	if (!config.columns.length) return <div className="db-menu-caption">{t('还没有属性')}</div>;
	return (
		<>
			{shown.length > 0 && head(t('显示'), t('全部隐藏'), true)}
			{shown.map(row)}
			{hidden.length > 0 && head(t('隐藏'), t('全部显示'), false)}
			{hidden.map(row)}
		</>
	);
}
