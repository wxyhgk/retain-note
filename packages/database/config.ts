/**
 * A database's settings (as Notion's: its columns and view), kept as JSON in a ```database block in its own page (a
 * page `type: database`, its rows the pages under it; blocks.mjs):
 *
 *     ```database
 *     {
 *       "columns": [{ "name": "方法", "type": "select", "options": ["B3LYP", "PBE0"] }, { "name": "能量", "type": "number", "width": 140 }],
 *       "view": "table",
 *       "sorts": [{ "column": "能量", "dir": "asc" }],
 *       "filter": [{ "column": "方法", "op": "any", "value": ["B3LYP"] }],
 *       "group": "状态",
 *       "template": "calculation"
 *     }
 *     ```
 *
 * Its name is its page's title. The rows are the pages under its page (server/articles/databases.mjs), each row's
 * values its own.
 *
 * Several views (as Notion's: 表格, 看板, 画廊, 日历, 时间线, 列表, 图表, each its own filters, order, groups, workings, hidden columns and widths): the
 * columns (names, kinds, choices) and the template stay the database's, the rest each view's own, in `views`:
 *
 *     { "columns": [...], "views": [{ "id": "a1b2c3", "name": "全部", "type": "table" }, { "id": "d4e5f6", "name": "按状态", "type": "board", "group": "状态", "hidden": ["能量"] }] }
 *
 * One view only: written as before (its settings at the top, the columns' hidden, width, wrap in them).
 */

import { t } from '@blog/i18n/index.mjs';
import { DATABASE_ID, settingsProblem } from './blocks.mjs';
import { newChart, readChart, renamedChart, type ChartSettings } from './chart-settings.ts';
import { asks, dayText, isGroup, isRelativeDay, mapFilters, readGroup, relativeDays, type Filter, type FilterGroup, type FilterOp, type FilterRule } from './filters.ts';

export * from './filters.ts';
export * from './chart-settings.ts';

/** `ai`: words an AI writes for each row (as Ramet's AI 属性), kept as a text column keeps them; typed over by hand too. */
export type ColumnType = 'text' | 'number' | 'select' | 'multi' | 'date' | 'checkbox' | 'url' | 'ai';
export type Column = {
	name: string;
	type: ColumnType;
	/** A choice's (单选, 多选) choices, in their order. */
	options?: string[];
	/** The colours given to its choices by hand, by name; those not here have their name's own (database-parts.tsx toneOf). */
	colors?: Record<string, OptionColor>;
	/** Its width in the table, as dragged (px); none: as a new one. */
	width?: number;
	/** Not in the table nor on the cards (still the rows'). */
	hidden?: boolean;
	/** Its values in the table on as many lines as they take (else one, cut short). */
	wrap?: boolean;
	/** An AI column's: what the AI is asked to fill each row's cell with (「用一句话总结这篇文献的结论」). */
	prompt?: string;
	/** An AI column's: a row's cell filled again by itself once the row is added or its other values change (自动更新). */
	auto?: boolean;
};
/** A choice's colours, in the order design.css and database.css number them (`[data-tone]`). */
export const OPTION_COLORS = ['gray', 'blue', 'orange', 'brown', 'yellow', 'pink', 'green', 'purple', 'red'] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];
export type Sort = { column: string; dir: 'asc' | 'desc' };
export type ViewType = 'table' | 'board' | 'gallery' | 'calendar' | 'timeline' | 'list' | 'chart';
export const VIEW_TYPES: ViewType[] = ['table', 'board', 'gallery', 'calendar', 'timeline', 'list', 'chart'];
/**
 * What a gallery's cards show at their top (as Notion's 卡片预览): the row's page's picture (its cover, else the first
 * picture in it), a 网址 column's (a picture's address), or nothing.
 */
export type CoverSource = 'page' | 'none' | { column: string };
/** How big a gallery's cards are (as Notion's 卡片大小). */
export type CardSize = 'small' | 'medium' | 'large';
export const CARD_SIZES: CardSize[] = ['small', 'medium', 'large'];
/** How much of the time a timeline shows at once (timeline.ts); none said: month. */
export type TimelineScale = 'week' | 'month' | 'quarter' | 'year';
export const TIMELINE_SCALES: TimelineScale[] = ['week', 'month', 'quarter', 'year'];
/** What a calendar and a timeline keep besides `calendarBy`; each left out when not said. */
export type DateSettings = {
	/** The date column their rows end on; none: each on one day. */
	endBy?: string;
	timelineScale?: TimelineScale;
	/** Said (false) when a timeline's titles at its left are folded away. */
	timelineTitles?: false;
};
/** A view's own settings (the shown one's are also `DatabaseConfig`'s own fields, its columns' hidden, width, wrap). */
export type ViewSettings = DateSettings & {
	/** Its own (6 letters and digits); '' for the one view of a database written before there were several. */
	id: string;
	/** As its tab says it; '' : by its kind (表格, 看板). */
	name: string;
	type: ViewType;
	sorts: Sort[];
	filter: Filter[];
	/** 高级筛选: conditions with 或, or in groups; those of `filter` must hold besides (filters.ts). */
	filterGroup?: FilterGroup;
	group: string | null;
	tableGroup: string | null;
	calcs: Record<string, CalcKind>;
	titleWrap: boolean;
	titleWidth: number | null;
	openAs: 'peek' | 'page';
	/** The columns not shown in it, those on as many lines as they take, and the widths dragged, by name. */
	hidden: string[];
	wrap: string[];
	widths: Record<string, number>;
	/** A gallery's: what its cards show at their top, and how big they are. */
	cover: CoverSource;
	cardSize: CardSize;
	/** A calendar's or a timeline's: the date column its rows are put on the days by (start on); none said: the first there is (calendar.ts). */
	calendarBy?: string;
	/** A chart's: what it shows, and how (chart-settings.ts). */
	chart?: ChartSettings;
};

export type DatabaseConfig = DateSettings & {
	/** The id of a block from before databases were pages (its rows said it): kept, to find the page made of it. */
	id: string | null;
	/** The name of a block from before (now its page's title). */
	title: string;
	columns: Column[];
	view: ViewType;
	/** The order, the first deciding, the next between those equal by it…; none: the tree's. */
	sorts: Sort[];
	filter: Filter[];
	filterGroup?: FilterGroup;
	/** The column the board's lists are by (a single choice, a box). */
	group: string | null;
	/** The template a new row is made from (templates/), or none. */
	template: string | null;
	/** The titles in the table on as many lines as they take. */
	titleWrap: boolean;
	/** The title column's width in the table, as dragged (px); none: TITLE_WIDTH. */
	titleWidth: number | null;
	/** How a row is opened (its 打开, a card clicked): beside the table, as Notion's side peek, or as its whole page. */
	openAs: 'peek' | 'page';
	/** The column the table's rows are grouped by (a single choice, a box), as the board's lists; none: not grouped. */
	tableGroup: string | null;
	/** What is worked out of each column under the table (by its name; 标题's count unless said otherwise). */
	calcs: Record<string, CalcKind>;
	/** A gallery's: what its cards show at their top, and how big they are. */
	cover: CoverSource;
	cardSize: CardSize;
	/** A calendar's or a timeline's: the date column its rows are put on the days by. */
	calendarBy?: string;
	/** A chart's: what it shows, and how. */
	chart?: ChartSettings;
	/**
	 * All its views, the one shown (`viewIndex`; the first, as read and as handed around) among them: the fields above
	 * are that one's, and are what is kept of it when written.
	 */
	views: ViewSettings[];
	viewIndex: number;
	/** Its settings could not be read (broken JSON): what is here is a new database's, not to be shown nor written over them. */
	broken?: true;
};

/** What is worked out of a column's values under the table, as Notion's 计算. */
export type CalcKind =
	| 'none'
	| 'count'
	| 'filled'
	| 'empty'
	| 'unique'
	| 'filled-percent'
	| 'empty-percent'
	| 'sum'
	| 'average'
	| 'median'
	| 'min'
	| 'max'
	| 'range'
	| 'earliest'
	| 'latest'
	| 'span'
	| 'checked'
	| 'unchecked'
	| 'checked-percent';
const CALC_KINDS: CalcKind[] = ['none', 'count', 'filled', 'empty', 'unique', 'filled-percent', 'empty-percent', 'sum', 'average', 'median', 'min', 'max', 'range', 'earliest', 'latest', 'span', 'checked', 'unchecked', 'checked-percent'];
export type Row = {
	slug: string;
	title: string;
	icon: string;
	props: Record<string, unknown>;
	/** Its page's picture as written in it (its cover, else the first picture in it: `./img/a.png`); none: ''. */
	cover?: string;
};

/** The title column: every row's own, not among `columns`. */
export const TITLE = '标题'; // i18n-ignore: a column's name, as it is written into the article

export const COLUMN_TYPES: ColumnType[] = ['text', 'number', 'select', 'multi', 'date', 'checkbox', 'url', 'ai'];
/** How long an AI column's instruction may be. */
export const AI_PROMPT_MOST = 2000;
export const DEFAULT_WIDTH = 180;
export const TITLE_WIDTH = 280;
const OPS: FilterOp[] = ['contains', 'not-contains', 'is', 'is-not', 'gt', 'lt', 'ge', 'le', 'before', 'after', 'any', 'none', 'checked', 'empty', 'not-empty'];

const isType = (type: unknown): type is ColumnType => COLUMN_TYPES.includes(type as ColumnType);
export const hasOptions = (type: ColumnType) => type === 'select' || type === 'multi';

/**
 * What of a column is the database's (the same in every view): its name, kind, choices and their colours, an AI column's instruction and
 * 自动更新; not its width, hidden, wrap (each view's own).
 */
export function ownColumn({ name, type, options, colors, prompt, auto }: Column): Column {
	return { name, type, ...(options ? { options } : {}), ...(options && colors && Object.keys(colors).length ? { colors } : {}), ...(type === 'ai' && prompt ? { prompt } : {}), ...(type === 'ai' && auto ? { auto: true } : {}) };
}

/** A column's choices as written, and their colours. */
function readOptions({ options, colors }: Column): Pick<Column, 'options' | 'colors'> {
	const kept = Array.isArray(options) ? [...new Set(options.filter((option) => typeof option === 'string' && option.trim()))] : [];
	return { options: kept, ...readColors(colors, kept) };
}

/** The colours of a column's choices as written: those of the nine, for the choices there are. */
function readColors(raw: unknown, options: string[]): { colors?: Record<string, OptionColor> } {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const kept = Object.entries(raw).filter(([option, color]) => options.includes(option) && OPTION_COLORS.includes(color as OptionColor));
	return kept.length ? { colors: Object.fromEntries(kept) as Record<string, OptionColor> } : {};
}

/** What `op`s a column of `type` is filtered by, the first the one a new filter starts with. */
export function filterOps(type: ColumnType | 'title'): FilterOp[] {
	switch (type) {
		case 'number':
			return ['is', 'is-not', 'gt', 'lt', 'ge', 'le', 'empty', 'not-empty'];
		case 'date':
			return ['is', 'before', 'after', 'empty', 'not-empty'];
		case 'select':
		case 'multi':
			return ['any', 'none', 'empty', 'not-empty'];
		case 'checkbox':
			return ['checked'];
		default:
			return ['contains', 'not-contains', 'is', 'is-not', 'empty', 'not-empty'];
	}
}

/** The block's text read as settings: what is not there, or not right, as a new database has it. */
export function readConfig(text: string): DatabaseConfig {
	let raw: Record<string, unknown> = {};
	try {
		const parsed = JSON.parse(text || '{}');
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed;
	} catch {
		// Written by hand and broken: said so (`broken`), its text kept until it is mended.
	}
	const columns = Array.isArray(raw.columns)
		? (raw.columns as Column[])
				.filter((column) => Boolean(column) && typeof column.name === 'string' && column.name.trim() !== '' && column.name.trim() !== TITLE && isType(column.type))
				.map((column) => ({
					name: column.name.trim(),
					type: column.type,
					...(hasOptions(column.type) ? readOptions(column) : {}),
					...(typeof column.width === 'number' && column.width >= 60 ? { width: Math.round(Math.min(column.width, 1200)) } : {}),
					...(column.hidden === true ? { hidden: true } : {}),
					...(column.wrap === true ? { wrap: true } : {}),
					...(column.type === 'ai' && typeof column.prompt === 'string' && column.prompt.trim() ? { prompt: column.prompt.trim().slice(0, AI_PROMPT_MOST) } : {}),
					...(column.type === 'ai' && column.auto === true ? { auto: true } : {}),
				}))
		: [];
	const unique = columns.filter((column, index) => columns.findIndex((other) => other.name === column.name) === index);
	const shared = unique.map(ownColumn);
	const several = Array.isArray(raw.views) && raw.views.some((each) => each && typeof each === 'object');
	// A second view added by a RetainNote from before these settings: it left the first one's at the top.
	const left = Object.fromEntries(LATER_FIELDS.filter((name) => raw[name] !== undefined).map((name) => [name, raw[name]]));
	if (several && !('view' in raw) && Object.keys(left).length) {
		const first = (raw.views as unknown[]).findIndex((each) => each && typeof each === 'object' && !Array.isArray(each));
		raw.views = (raw.views as object[]).map((each, index) => (index === first ? { ...left, ...each } : each));
	}
	const viewsOwn = Object.fromEntries(Object.entries(raw).filter(([name]) => VIEW_FIELDS.has(name)));
	/** The settings at the top (as written with one view; a view's, handed around as `DatabaseConfig`) as a view's. */
	const atTop = (view: Record<string, unknown>) =>
		readView({ ...unknownIn(view, VIEW_FIELDS), ...viewsOwn, name: view.name, id: view.id, type: raw.view, hidden: unique.filter((each) => each.hidden).map((each) => each.name), wrap: unique.filter((each) => each.wrap).map((each) => each.name), widths: Object.fromEntries(unique.filter((each) => each.width).map((each) => [each.name, each.width])) }, shared);
	const views = several
		? (raw.views as unknown[]).filter((each): each is Record<string, unknown> => Boolean(each) && typeof each === 'object' && !Array.isArray(each)).map((each) => readView(each, shared))
		: [atTop({ name: '', id: '' })];
	// Several, and one's settings at the top too (a `DatabaseConfig` sent whole, `viewIndex` the one shown): those.
	if (several && 'view' in raw && views.length) {
		const at = typeof raw.viewIndex === 'number' && Number.isInteger(raw.viewIndex) && raw.viewIndex >= 0 && raw.viewIndex < views.length ? raw.viewIndex : 0;
		views[at] = atTop(views[at] as unknown as Record<string, unknown>);
	}
	const ids = new Set<string>();
	for (const view of views) {
		if (view.id && ids.has(view.id)) view.id = '';
		if (view.id) ids.add(view.id);
	}
	const config = showView(
		{
			...unknownIn(raw, CONFIG_FIELDS),
			id: typeof raw.id === 'string' && DATABASE_ID.test(raw.id) ? raw.id : null,
			title: typeof raw.title === 'string' ? raw.title : '',
			columns: shared,
			template: typeof raw.template === 'string' && raw.template ? raw.template : null,
			views,
			viewIndex: 0,
		},
		0,
	);
	return settingsProblem(text) ? { ...config, broken: true } : config;
}

const VIEW_ID = /^[a-z0-9]{6}$/u;

/**
 * The settings known here, of a view and of a database (`sort`: from before `sorts`). Any other (a program's own, a
 * later RetainNote's) is handed around and written back as it is: what does not know it must not throw it away.
 */
/** Those of a view that came later: a RetainNote from before them keeps them where they were (readConfig). */
const LATER_FIELDS = ['filterGroup', 'endBy', 'timelineScale', 'timelineTitles', 'chart'];
const VIEW_FIELDS = new Set([...LATER_FIELDS, 'id', 'name', 'type', 'sorts', 'sort', 'filter', 'group', 'tableGroup', 'calcs', 'titleWrap', 'titleWidth', 'openAs', 'hidden', 'wrap', 'widths', 'cover', 'cardSize', 'calendarBy']);
const CONFIG_FIELDS = new Set([...LATER_FIELDS, 'id', 'title', 'columns', 'view', 'sorts', 'sort', 'filter', 'group', 'template', 'titleWrap', 'titleWidth', 'openAs', 'tableGroup', 'calcs', 'cover', 'cardSize', 'calendarBy', 'views', 'viewIndex', 'broken']);
const unknownIn = (settings: object | undefined, known: Set<string>) => Object.fromEntries(Object.entries(settings ?? {}).filter(([name]) => !known.has(name)));

/** A view's settings as written, checked against the database's columns: what is not right, as a new view has it. */
function readView(raw: Record<string, unknown>, columns: Column[]): ViewSettings {
	const named = new Set([TITLE, ...columns.map((column) => column.name)]);
	const choice = (name: unknown) => typeof name === 'string' && columns.some((column) => column.name === name && (column.type === 'select' || column.type === 'checkbox'));
	const names = (list: unknown) => (Array.isArray(list) ? [...new Set(list.filter((name): name is string => typeof name === 'string' && named.has(name) && name !== TITLE))] : []);
	// `sort` (one) as it was written before `sorts`.
	const sorts = (Array.isArray(raw.sorts) ? raw.sorts : raw.sort ? [raw.sort] : []) as Sort[];
	const readFilter = (asked: unknown): Filter | null => {
		const each = asked as Partial<Filter> | null;
		if (!each || typeof each.column !== 'string' || !named.has(each.column)) return null;
		return { column: each.column, op: OPS.includes(each.op as FilterOp) ? (each.op as FilterOp) : 'contains', value: Array.isArray(each.value) ? each.value.map(String) : typeof each.value === 'string' ? each.value : '' };
	};
	const filterGroup = readGroup(raw.filterGroup, readFilter);
	const chart = readChart(raw.chart, columns);
	const widths = raw.widths && typeof raw.widths === 'object' && !Array.isArray(raw.widths) ? (raw.widths as Record<string, unknown>) : {};
	return {
		...unknownIn(raw, VIEW_FIELDS),
		id: typeof raw.id === 'string' && VIEW_ID.test(raw.id) ? raw.id : '',
		name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '',
		type: VIEW_TYPES.includes(raw.type as ViewType) ? (raw.type as ViewType) : 'table',
		sorts: sorts.filter((sort, index) => sort && named.has(sort.column) && (sort.dir === 'asc' || sort.dir === 'desc') && sorts.findIndex((other) => other?.column === sort.column) === index).map((sort) => ({ column: sort.column, dir: sort.dir })),
		filter: (Array.isArray(raw.filter) ? raw.filter : []).map(readFilter).filter((each): each is Filter => each !== null),
		...(filterGroup ? { filterGroup } : {}),
		group: choice(raw.group) ? (raw.group as string) : null,
		tableGroup: choice(raw.tableGroup) ? (raw.tableGroup as string) : null,
		calcs: Object.fromEntries(
			Object.entries(raw.calcs && typeof raw.calcs === 'object' && !Array.isArray(raw.calcs) ? (raw.calcs as Record<string, unknown>) : {}).filter(
				([name, kind]) => named.has(name) && CALC_KINDS.includes(kind as CalcKind) && calcKinds(name === TITLE ? 'title' : columns.find((column) => column.name === name)!.type).includes(kind as CalcKind),
			),
		) as Record<string, CalcKind>,
		titleWrap: raw.titleWrap === true,
		titleWidth: typeof raw.titleWidth === 'number' && raw.titleWidth >= 80 ? Math.round(Math.min(raw.titleWidth, 1200)) : null,
		openAs: raw.openAs === 'page' ? 'page' : 'peek',
		hidden: names(raw.hidden),
		wrap: names(raw.wrap),
		widths: Object.fromEntries(
			Object.entries(widths)
				.filter(([name, width]) => named.has(name) && name !== TITLE && typeof width === 'number' && width >= 60)
				.map(([name, width]) => [name, Math.round(Math.min(width as number, 1200))]),
		),
		cover: readCover(raw.cover, columns),
		cardSize: CARD_SIZES.includes(raw.cardSize as CardSize) ? (raw.cardSize as CardSize) : 'medium',
		...(columns.some((column) => column.name === raw.calendarBy && column.type === 'date') ? { calendarBy: raw.calendarBy as string } : {}),
		...(chart ? { chart } : {}),
		...readDates(raw, columns),
	};
}

/** A calendar's and a timeline's settings as written: an end that is a date column there is, a scale there is. */
function readDates(raw: Record<string, unknown>, columns: Column[]): DateSettings {
	return {
		...(columns.some((column) => column.name === raw.endBy && column.type === 'date') ? { endBy: raw.endBy as string } : {}),
		...(TIMELINE_SCALES.includes(raw.timelineScale as TimelineScale) ? { timelineScale: raw.timelineScale as TimelineScale } : {}),
		...(raw.timelineTitles === false ? { timelineTitles: false } : {}),
	};
}

/** Those of them said, as they are kept and handed around. */
function datesOf({ endBy, timelineScale, timelineTitles }: DateSettings): DateSettings {
	return { ...(endBy ? { endBy } : {}), ...(timelineScale && timelineScale !== 'month' ? { timelineScale } : {}), ...(timelineTitles === false ? { timelineTitles } : {}) };
}

/** A gallery's cover as written: nothing, a 网址 column there is, else the page's picture. */
function readCover(raw: unknown, columns: Column[]): CoverSource {
	if (raw === 'none') return 'none';
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		const name = (raw as { column?: unknown }).column;
		if (typeof name === 'string' && columns.some((column) => column.name === name && column.type === 'url')) return { column: name };
	}
	return 'page';
}

/** The view `index` shown: its settings the config's own fields (its columns' hidden, width, wrap among them). */
export function showView(config: Pick<DatabaseConfig, 'id' | 'title' | 'columns' | 'template' | 'views'> & Partial<DatabaseConfig>, index: number): DatabaseConfig {
	const at = Math.max(0, Math.min(index, config.views.length - 1));
	const view = config.views[at]!;
	return {
		...unknownIn(config, CONFIG_FIELDS),
		id: config.id,
		title: config.title,
		template: config.template,
		columns: config.columns.map((column) => ({
			...ownColumn(column),
			...(view.widths[column.name] ? { width: view.widths[column.name] } : {}),
			...(view.hidden.includes(column.name) ? { hidden: true } : {}),
			...(view.wrap.includes(column.name) ? { wrap: true } : {}),
		})),
		view: view.type,
		sorts: view.sorts,
		filter: view.filter,
		...(view.filterGroup ? { filterGroup: view.filterGroup } : {}),
		group: view.group,
		tableGroup: view.tableGroup,
		calcs: view.calcs,
		titleWrap: view.titleWrap,
		titleWidth: view.titleWidth,
		openAs: view.openAs,
		cover: view.cover,
		cardSize: view.cardSize,
		...(view.calendarBy ? { calendarBy: view.calendarBy } : {}),
		...(view.chart ? { chart: view.chart } : {}),
		...datesOf(view),
		views: config.views,
		viewIndex: at,
	} as DatabaseConfig;
}

/** The views, the one shown as its fields now have it (the others checked against the columns as they are now). */
export function keptViews(config: DatabaseConfig): ViewSettings[] {
	const columns = config.columns;
	const shownView: ViewSettings = {
		...unknownIn(config.views[config.viewIndex], VIEW_FIELDS),
		id: config.views[config.viewIndex]?.id ?? '',
		name: config.views[config.viewIndex]?.name ?? '',
		type: config.view,
		sorts: config.sorts,
		filter: config.filter,
		...(config.filterGroup ? { filterGroup: config.filterGroup } : {}),
		group: config.group,
		tableGroup: config.tableGroup,
		calcs: config.calcs,
		titleWrap: config.titleWrap,
		titleWidth: config.titleWidth,
		openAs: config.openAs,
		hidden: columns.filter((column) => column.hidden).map((column) => column.name),
		wrap: columns.filter((column) => column.wrap).map((column) => column.name),
		widths: Object.fromEntries(columns.filter((column) => column.width).map((column) => [column.name, column.width!])),
		cover: config.cover ?? 'page',
		cardSize: config.cardSize ?? 'medium',
		...(config.calendarBy ? { calendarBy: config.calendarBy } : {}),
		...(config.chart ? { chart: config.chart } : {}),
		...datesOf(config),
	};
	const shared = columns.map(ownColumn);
	const views = config.views.length ? config.views : [shownView];
	return views.map((view, index) => (index === config.viewIndex ? shownView : readView(view as unknown as Record<string, unknown>, shared)));
}

/** The settings with the view shown being another (`index`), what was changed in the one shown before kept. */
export function switchView(config: DatabaseConfig, index: number): DatabaseConfig {
	return showView({ ...config, views: keptViews(config) }, index);
}

/** A column renamed in every view's settings (what they sort, filter, group by, hide…). */
export function renamedInViews(views: ViewSettings[], from: string, to: string): ViewSettings[] {
	const named = (name: string) => (name === from ? to : name);
	return views.map((view) => ({
		...view,
		sorts: view.sorts.map((each) => ({ ...each, column: named(each.column) })),
		...mapFilters(view, (each) => ({ ...each, column: named(each.column) })),
		group: view.group === null ? null : named(view.group),
		tableGroup: view.tableGroup === null ? null : named(view.tableGroup),
		calcs: Object.fromEntries(Object.entries(view.calcs).map(([name, kind]) => [named(name), kind])),
		hidden: view.hidden.map(named),
		wrap: view.wrap.map(named),
		widths: Object.fromEntries(Object.entries(view.widths).map(([name, width]) => [named(name), width])),
		cover: typeof view.cover === 'object' ? { column: named(view.cover.column) } : view.cover,
		...(view.calendarBy ? { calendarBy: named(view.calendarBy) } : {}),
		...(view.chart ? { chart: renamedChart(view.chart, from, to) } : {}),
		...(view.endBy ? { endBy: named(view.endBy) } : {}),
	}));
}

/** A new view's id: 6 letters and digits, none of `taken`. */
export function freeViewId(taken: ViewSettings[]): string {
	for (;;) {
		const id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
		if (VIEW_ID.test(id) && !taken.some((view) => view.id === id)) return id;
	}
}

/** A new view of `type`: all rows, all columns, the tree's order (a board by the first choice column, a calendar or a timeline by the first of days, a chart by the first of choices). */
export function newView(config: DatabaseConfig, type: ViewType, name: string): ViewSettings {
	const views = keptViews(config);
	const dated = (type === 'calendar' || type === 'timeline') && config.columns.find((column) => column.type === 'date');
	return {
		id: freeViewId(views),
		name,
		type,
		sorts: [],
		filter: [],
		group: type === 'board' ? (config.columns.find((column) => column.type === 'select' || column.type === 'checkbox')?.name ?? null) : null,
		tableGroup: null,
		calcs: {},
		titleWrap: false,
		titleWidth: null,
		openAs: config.openAs,
		hidden: [],
		wrap: [],
		widths: {},
		cover: 'page',
		cardSize: 'medium',
		...(dated ? { calendarBy: dated.name } : {}),
		...(type === 'chart' ? { chart: newChart(config.columns) } : {}),
	};
}

/** How a view's tab names it: its name, else its kind. */
export function viewName(view: Pick<ViewSettings, 'name' | 'type'>): string {
	return view.name || layoutName(view.type);
}

/** A layout's name: 表格, 看板, 画廊, 日历, 时间线, 列表, 图表. */
export function layoutName(type: ViewType): string {
	return { table: t('表格'), board: t('看板'), gallery: t('画廊'), calendar: t('日历'), timeline: t('时间线'), list: t('列表'), chart: t('图表') }[type];
}

/** The settings as the block keeps them: what is as a new one has it left out. */
export function writeConfig(config: DatabaseConfig): string {
	const views = keptViews(config);
	const kept: Record<string, unknown> = {};
	if (config.id) kept.id = config.id;
	if (config.title) kept.title = config.title;
	// One view, never named: as before there were several (its settings at the top, the columns' own in them).
	if (views.length === 1 && !views[0]!.id && !views[0]!.name) {
		const shown = showView({ ...config, views }, 0);
		kept.columns = shown.columns;
		kept.view = shown.view;
		if (shown.sorts.length) kept.sorts = shown.sorts;
		if (shown.filter.length) kept.filter = shown.filter;
		if (shown.filterGroup) kept.filterGroup = shown.filterGroup;
		if (shown.group) kept.group = shown.group;
		if (config.template) kept.template = config.template;
		if (shown.titleWrap) kept.titleWrap = true;
		if (shown.titleWidth) kept.titleWidth = shown.titleWidth;
		if (shown.tableGroup) kept.tableGroup = shown.tableGroup;
		if (shown.openAs === 'page') kept.openAs = 'page';
		if (Object.keys(shown.calcs).length) kept.calcs = shown.calcs;
		if (shown.cover !== 'page') kept.cover = shown.cover;
		if (shown.cardSize !== 'medium') kept.cardSize = shown.cardSize;
		if (shown.calendarBy) kept.calendarBy = shown.calendarBy;
		if (shown.chart) kept.chart = shown.chart;
		Object.assign(kept, datesOf(shown));
		return JSON.stringify({ ...kept, ...unknownIn(views[0], VIEW_FIELDS), ...unknownIn(config, CONFIG_FIELDS) }, null, 2);
	}
	kept.columns = config.columns.map(ownColumn);
	if (config.template) kept.template = config.template;
	const ids: ViewSettings[] = [];
	kept.views = views.map((view) => {
		const id = view.id || freeViewId([...views, ...ids]);
		ids.push({ ...view, id });
		return { ...viewText(view), id };
	});
	return JSON.stringify({ ...kept, ...unknownIn(config, CONFIG_FIELDS) }, null, 2);
}

/** A view's settings as written: what is as a new view has it left out. */
function viewText(view: ViewSettings): Record<string, unknown> {
	const kept: Record<string, unknown> = {};
	if (view.id) kept.id = view.id;
	if (view.name) kept.name = view.name;
	kept.type = view.type;
	if (view.sorts.length) kept.sorts = view.sorts;
	if (view.filter.length) kept.filter = view.filter;
	if (view.filterGroup) kept.filterGroup = view.filterGroup;
	if (view.group) kept.group = view.group;
	if (view.titleWrap) kept.titleWrap = true;
	if (view.titleWidth) kept.titleWidth = view.titleWidth;
	if (view.tableGroup) kept.tableGroup = view.tableGroup;
	if (view.openAs === 'page') kept.openAs = 'page';
	if (Object.keys(view.calcs).length) kept.calcs = view.calcs;
	if (view.hidden.length) kept.hidden = view.hidden;
	if (view.wrap.length) kept.wrap = view.wrap;
	if (Object.keys(view.widths).length) kept.widths = view.widths;
	if (view.cover !== 'page') kept.cover = view.cover;
	if (view.cardSize !== 'medium') kept.cardSize = view.cardSize;
	if (view.calendarBy) kept.calendarBy = view.calendarBy;
	if (view.chart) kept.chart = view.chart;
	Object.assign(kept, datesOf(view));
	return { ...kept, ...unknownIn(view, VIEW_FIELDS) };
}

/** A row's value in a column: its title for 标题. */
export function valueOf(row: Row, column: string): unknown {
	return column === TITLE ? row.title : row.props[column];
}

/**
 * A value as it is shown and found by: a list's items joined, a box `true`; a number without what a sum leaves at its end
 * (0.1 + 0.2 is 0.3); what no column has (an object, written by hand or by a program) as it is written, not `[object Object]`.
 */
export function shown(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (Array.isArray(value)) return value.map(shown).filter(Boolean).join(', ');
	if (typeof value === 'number') {
		// Only that: digits the author has (a computed energy to 16 of them) are all shown, and are what is edited.
		const [whole, short] = [String(value), String(Number(value.toPrecision(15)))];
		return whole.length - short.length > 4 ? short : whole;
	}
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}

/** The choices a value in a 单选 or 多选 column is (each once), however it was written: one, several, a year as a number. */
export function choicesOf(value: unknown): string[] {
	if (typeof value === 'boolean') return [];
	return [...new Set((Array.isArray(value) ? value : [value]).map(shown).filter(Boolean))];
}

export const nothing = (value: unknown) => value === null || value === undefined || value === '' || value === false || (Array.isArray(value) && value.length === 0);

/**
 * Whether a row's value passes a filter (one not filled in yet lets all through). `type`: its column's kind; a date's is
 * compared by its day, and to the days a word (今天, 本周…) means now.
 */
export function passes(value: unknown, filter: Filter, type?: ColumnType): boolean {
	const { op } = filter;
	if (op === 'empty') return nothing(value);
	if (op === 'not-empty') return !nothing(value);
	if (op === 'checked') return (value === true) === (filter.value !== 'false');
	const wanted = filter.value;
	if (op === 'any' || op === 'none') {
		const list = Array.isArray(wanted) ? wanted : wanted ? [wanted] : [];
		if (!list.length) return true;
		const has = nothing(value) ? [] : (Array.isArray(value) ? value : [value]).map(shown);
		const hit = list.some((each) => has.includes(each));
		return op === 'any' ? hit : !hit;
	}
	const text = Array.isArray(wanted) ? wanted.join(', ') : wanted;
	if (text === '') return true;
	if (type === 'date' && (op === 'is' || op === 'before' || op === 'after')) {
		if (nothing(value)) return false;
		const day = shown(value).replace(/^(\d{4}-\d{2}-\d{2})T.*$/u, '$1');
		const { from, to } = isRelativeDay(text) ? relativeDays(text) : { from: text, to: text };
		return op === 'before' ? day < from : op === 'after' ? day > to : day >= from && day <= to;
	}
	if (op === 'gt' || op === 'lt' || op === 'ge' || op === 'le' || ((op === 'is' || op === 'is-not') && typeof value === 'number')) {
		if (nothing(value) || !Number.isFinite(Number(text))) return op === 'is-not';
		const a = Number(value);
		const b = Number(text);
		return { gt: a > b, lt: a < b, ge: a >= b, le: a <= b, is: a === b, 'is-not': a !== b }[op as 'gt'];
	}
	const has = shown(value).toLocaleLowerCase('zh-CN');
	const said = text.toLocaleLowerCase('zh-CN');
	switch (op) {
		case 'before':
			return !nothing(value) && has < said;
		case 'after':
			return !nothing(value) && has > said;
		case 'is':
			return has === said;
		case 'is-not':
			return has !== said;
		case 'not-contains':
			return !has.includes(said);
		default:
			return has.includes(said);
	}
}

/** Whether a row passes a group; null: nothing is asked in it yet (it has no say). */
function passesGroup(row: Row, group: FilterGroup, typeOf: (column: string) => ColumnType): boolean | null {
	const said = group.rules
		.map((rule) => (isGroup(rule) ? passesGroup(row, rule, typeOf) : asks(rule) ? passes(valueOf(row, rule.column), rule, typeOf(rule.column)) : null))
		.filter((each) => each !== null);
	if (!said.length) return null;
	return group.match === 'any' ? said.includes(true) : !said.includes(false);
}

/** The rows shown: those the filters and the words searched for let through, in the sorts' order (else the tree's). */
export function visibleRows(rows: Row[], config: DatabaseConfig, search = ''): Row[] {
	const sought = search.trim().toLocaleLowerCase('zh-CN');
	const typeOf = (name: string) => config.columns.find((column) => column.name === name)?.type ?? 'text';
	const { filterGroup } = config;
	const kept = rows.filter(
		(row) =>
			config.filter.every((filter) => passes(valueOf(row, filter.column), filter, typeOf(filter.column))) &&
			(!filterGroup || passesGroup(row, filterGroup, typeOf) !== false) &&
			(!sought || [row.title, ...Object.values(row.props).map(shown)].some((text) => text.toLocaleLowerCase('zh-CN').includes(sought))),
	);
	if (!config.sorts.length) return kept;
	return [...kept].sort((left, right) => {
		for (const sort of config.sorts) {
			const a = valueOf(left, sort.column);
			const b = valueOf(right, sort.column);
			// Rows with nothing in the column go last, whichever way.
			if (nothing(a) && nothing(b)) continue;
			if (nothing(a)) return 1;
			if (nothing(b)) return -1;
			const sign = sort.dir === 'asc' ? 1 : -1;
			const type = typeOf(sort.column);
			// A choice by the order of the choices (as Notion's), a number as a number.
			const options = config.columns.find((column) => column.name === sort.column)?.options ?? [];
			const order = type === 'number' ? Number(a) - Number(b) : type === 'select' && options.includes(String(a)) && options.includes(String(b)) ? options.indexOf(String(a)) - options.indexOf(String(b)) : shown(a).localeCompare(shown(b), 'zh-CN', { numeric: true });
			if (order) return order * sign;
		}
		return 0;
	});
}

/** The rows shown (`shown`, of visibleRows), and those just made (`made`) though they do not pass, where they would be. */
export function withMade(shown: Row[], rows: Row[], config: DatabaseConfig, made: ReadonlySet<string>): Row[] {
	const here = new Set(shown.map((row) => row.slug));
	if (!rows.some((row) => made.has(row.slug) && !here.has(row.slug))) return shown;
	return visibleRows(rows, { ...config, filter: [], filterGroup: undefined }).filter((row) => here.has(row.slug) || made.has(row.slug));
}

/**
 * The values a new row has to pass the filters in force (as Notion fills them in): a choice asked for, a box ticked, a
 * value it is to be, a day (today, when it is among those asked for). Of conditions any of which will do, none: which
 * one is meant is not known (withMade keeps the row in sight).
 */
export function askedFor(config: Pick<DatabaseConfig, 'columns' | 'filter' | 'filterGroup'>): Record<string, unknown> {
	const props: Record<string, unknown> = {};
	const ask = (rule: FilterRule): void => {
		if (isGroup(rule)) {
			const said = rule.rules.filter(asks);
			if (rule.match === 'all' || said.length === 1) said.forEach(ask);
			return;
		}
		const { column: name, op, value } = rule;
		const column = config.columns.find((each) => each.name === name);
		if (!column || props[name] !== undefined) return;
		if (op === 'any' && Array.isArray(value) && value[0]) props[name] = column.type === 'multi' ? [value[0]] : value[0];
		else if (op === 'checked' && value !== 'false') props[name] = true;
		else if (op === 'is' && column.type === 'date' && isRelativeDay(value)) {
			const [{ from, to }, today] = [relativeDays(value), dayText(new Date())];
			props[name] = from <= today && today <= to ? today : from;
		} else if (op === 'is' && typeof value === 'string' && value.trim()) {
			const kept = coerceValue(column.type, value.trim());
			if (kept !== null) props[name] = kept;
		}
	};
	config.filter.forEach(ask);
	if (config.filterGroup) ask(config.filterGroup);
	return props;
}

/**
 * The board's lists: one for each choice of the column (a box: ticked, not), those a row has though not among them
 * after (written in its page), and one for the rows with none (not for a box).
 */
export function boardLists(rows: Row[], config: DatabaseConfig): Array<{ value: string | null; rows: Row[] }> {
	const column = config.columns.find((each) => each.name === config.group);
	if (!column) return [{ value: null, rows }];
	if (column.type === 'checkbox') {
		return [
			{ value: 'false', rows: rows.filter((row) => row.props[column.name] !== true) },
			{ value: 'true', rows: rows.filter((row) => row.props[column.name] === true) },
		];
	}
	const had = rows.map((row) => shown(row.props[column.name])).filter(Boolean);
	const values = [...new Set([...(column.options ?? []), ...had])];
	const lists = values.map((value) => ({ value, rows: rows.filter((row) => shown(row.props[column.name]) === value) }));
	const none = rows.filter((row) => !values.includes(shown(row.props[column.name])));
	return [{ value: null, rows: none }, ...lists];
}

/** `2026-10-20` as it is shown: 2026年10月20日. */
export function shownDate(value: unknown): string {
	// (A day with no quotes round it in the page's properties is read as midnight of it.)
	const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/u.exec(value) : null;
	return match ? t('{year}年{month}月{day}日', { year: match[1], month: Number(match[2]), day: Number(match[3]) }) : shown(value);
}

/** A name not taken yet among the columns: `base`, else `base 2`, `base 3`… */
export function freeColumnName(config: DatabaseConfig, base: string): string {
	const taken = new Set([TITLE, ...config.columns.map((column) => column.name)]);
	if (!taken.has(base)) return base;
	for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** `value` as a column of `type` keeps it: a number a number, a date `2026-10-29`, several choices a list; nothing, null. */
export function coerceValue(type: string, value: unknown): unknown {
	if (value === null || value === undefined || value === '') return null;
	switch (type) {
		case 'number': {
			const number = typeof value === 'number' ? value : Number(String(value).trim().replace(/,/gu, ''));
			return Number.isFinite(number) ? number : null;
		}
		case 'checkbox':
			return value === true || value === 'true' || value === 1;
		case 'multi': {
			const list = Array.isArray(value) ? value : String(value).split(/[,，]/u);
			const kept = [...new Set(list.map((each) => String(each).trim()).filter(Boolean))];
			return kept.length ? kept : null;
		}
		case 'date': {
			const text = String(value).trim();
			return /^\d{4}-\d{2}-\d{2}$/u.test(text) ? text : null;
		}
		default:
			return String(value);
	}
}

/**
 * A value a page brings into a database, as the column of its name there (of kind `type`) has it: a choice alone in a
 * list or out of it, a number or a day in words… Only what loses nothing and can be read back; any other stays as it
 * is written (shown so, never thrown away).
 */
export function carriedValue(type: ColumnType, value: unknown): unknown {
	const one = Array.isArray(value) && value.length === 1 ? value[0] : value;
	switch (type) {
		case 'multi':
			return (typeof value === 'string' && value.trim() && !/[,，]/u.test(value)) || typeof value === 'number' ? [String(value)] : value;
		case 'select':
			return typeof one === 'string' || typeof one === 'number' ? String(one) : value;
		case 'number':
			return typeof one === 'string' && one.trim() && String(Number(one)) === one && Number.isFinite(Number(one)) ? Number(one) : value;
		case 'checkbox':
			return one === 'true' ? true : value;
		case 'date':
			return typeof one === 'string' && coerceValue('date', one) ? one : value;
		default:
			if (typeof value === 'number' || typeof value === 'boolean') return String(value);
			return Array.isArray(value) && value.every((each) => typeof each === 'string' && !/[,，]/u.test(each)) ? value.join(', ') : value;
	}
}

/** The workings a column offers under the table, by its kind (none first: 不计算). */
export function calcKinds(type: ColumnType | 'title'): CalcKind[] {
	const common: CalcKind[] = ['none', 'count', 'filled', 'empty', 'unique', 'filled-percent', 'empty-percent'];
	if (type === 'number') return [...common, 'sum', 'average', 'median', 'min', 'max', 'range'];
	if (type === 'date') return [...common, 'earliest', 'latest', 'span'];
	if (type === 'checkbox') return ['none', 'count', 'checked', 'unchecked', 'checked-percent'];
	if (type === 'title') return ['none', 'count', 'unique'];
	return common;
}

/** A working's name, as the menu and the foot of the table say it. */
export function calcName(kind: CalcKind): string {
	return {
		none: t('不计算'),
		count: t('计数'),
		filled: t('已填'),
		empty: t('为空'),
		unique: t('不重复'),
		'filled-percent': t('已填占比'),
		'empty-percent': t('为空占比'),
		sum: t('求和'),
		average: t('平均'),
		median: t('中位数'),
		min: t('最小'),
		max: t('最大'),
		range: t('范围'),
		earliest: t('最早'),
		latest: t('最晚'),
		span: t('跨度'),
		checked: t('已勾选'),
		unchecked: t('未勾选'),
		'checked-percent': t('勾选占比'),
	}[kind];
}

/** A number as the foot shows it: as it is, at most 6 places after the point, no 0.30000000000000004. */
function figure(value: number): string {
	return String(Number(value.toFixed(6)));
}

/** What `kind` works out of the rows' values in `column` (null: their titles), as the foot of the table shows it. */
export function calculate(kind: CalcKind, rows: Row[], column: Column | null): string {
	const values = rows.map((row) => (column ? row.props[column.name] : row.title));
	const filled = values.filter((value) => !nothing(value));
	const percent = (part: number) => (rows.length ? `${figure((part / rows.length) * 100).replace(/(\.\d)\d*$/u, '$1')}%` : '0%');
	switch (kind) {
		case 'none':
			return '';
		case 'count':
			return String(rows.length);
		case 'filled':
			return String(filled.length);
		case 'empty':
			return String(rows.length - filled.length);
		case 'unique':
			return String(new Set(filled.flatMap((value) => (Array.isArray(value) ? value.map(String) : [shown(value)]))).size);
		case 'filled-percent':
			return percent(filled.length);
		case 'empty-percent':
			return percent(rows.length - filled.length);
		case 'checked':
			return String(values.filter((value) => value === true).length);
		case 'unchecked':
			return String(values.filter((value) => value !== true).length);
		case 'checked-percent':
			return percent(values.filter((value) => value === true).length);
	}
	if (kind === 'earliest' || kind === 'latest' || kind === 'span') {
		const days = filled.map(String).filter((day) => /^\d{4}-\d{2}-\d{2}$/u.test(day)).sort();
		if (!days.length) return '';
		if (kind === 'earliest') return shownDate(days[0]);
		if (kind === 'latest') return shownDate(days.at(-1));
		return t('{count} 天', { count: Math.round((Date.parse(days.at(-1)!) - Date.parse(days[0]!)) / 86_400_000) });
	}
	const worked = workedOut(kind, numbersIn(values));
	return worked === null ? '' : figure(worked);
}

/** The numbers among a column's values. */
export const numbersIn = (values: unknown[]): number[] => values.filter((value) => !nothing(value)).map(Number).filter(Number.isFinite);

/** What a working of numbers makes of them, not rounded; null: of none. (The foot's `calculate`, and a chart's: chart.ts.) */
export function workedOut(kind: 'sum' | 'average' | 'median' | 'min' | 'max' | 'range', values: number[]): number | null {
	if (!values.length) return null;
	const numbers = [...values].sort((a, b) => a - b);
	const sum = numbers.reduce((total, value) => total + value, 0);
	const middle = Math.floor(numbers.length / 2);
	switch (kind) {
		case 'sum':
			return sum;
		case 'average':
			return sum / numbers.length;
		case 'median':
			return numbers.length % 2 ? numbers[middle]! : (numbers[middle - 1]! + numbers[middle]!) / 2;
		case 'min':
			return numbers[0]!;
		case 'max':
			return numbers.at(-1)!;
		default:
			return numbers.at(-1)! - numbers[0]!;
	}
}
