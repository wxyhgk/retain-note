import { calcKinds, CARD_SIZES, CHART_CALCS, CHART_KINDS, chartOf, COLUMN_TYPES, filterOps, fitsBy, foldedFilters, hasOptions, isRelativeDay, keptViews, layoutName, newChart, newView, ownColumn, readChart, readConfig, renamedInViews, seriesColumns, showView, TIMELINE_SCALES, TITLE, VIEW_TYPES, viewName, visibleRows, withoutFiltersOn, writeConfig } from '@blog/database/config.ts';
import { calendarColumn, endColumn } from '@blog/database/calendar.ts';
import { t } from '@blog/i18n/index.mjs';

/**
 * A database (数据库: a page `type: database`, its rows the pages under it, databases.mjs) as an AI reads and changes it
 * (the operations read_database, set_row_props, edit_database: ops/retainnote-ops.mjs): its rows picked out and ordered
 * as a view, or as asked; a value checked against its column's kind before anything is written; the columns changed
 * as the table's menus change them (DatabaseView.tsx), the settings worked out here, written by the same code the
 * page's writes go through (Databases.setConfig, changeColumns, setValues, addRow).
 *
 * The shape of the tools (filters as a list of conditions, a whole batch of changes refused for one wrong step) is
 * Ramet's: packages/server/src/mcp/tools/collections.mjs (read_collection, set_props, edit_collection).
 */

export class DatabaseToolError extends Error {
	constructor(message) {
		super(message);
		this.name = 'DatabaseToolError';
		this.statusCode = 400;
	}
}
const refuse = (message) => new DatabaseToolError(message);

/** The most rows read at once. */
export const ROWS_MAX = 200;
const ROWS_DEFAULT = 50;
/** The most rows changed by one set_row_props, and steps of one edit_database. */
export const CHANGED_MAX = 100;

/**
 * The words a condition's `op` may be said in, besides RetainNote's own (filterOps): as Ramet's read_collection takes
 * them (packages/server/src/mcp/tools/collections.mjs: = != > < >= <= 包含 不包含 为空 不为空). For a choice `=` is
 * one of (`any`); for a date `>` is after.
 */
const OP_WORDS = {
	'=': 'is', '==': 'is', '!=': 'is-not', '>': 'gt', '<': 'lt', '>=': 'ge', '<=': 'le',
	包含: 'contains', 不包含: 'not-contains', 为空: 'empty', 不为空: 'not-empty', 是: 'is', 不是: 'is-not', // i18n-ignore: words an AI may write
};

/** A column of `config` by its name (`标题` the title's: `{ name: TITLE, type: 'title' }`); null: none so named. */
function columnOf(config, name) {
	if (name === TITLE) return { name: TITLE, type: 'title' };
	return config.columns.find((column) => column.name === name) ?? null;
}

const names = (config) => [TITLE, ...config.columns.map((column) => column.name)].join(t('、'));

/** A condition as asked (`{ column, op, value }`), as a filter of the table (config.ts's Filter). */
function filterOf(config, asked) {
	if (!asked || typeof asked !== 'object' || Array.isArray(asked)) throw refuse(t('where 的每一条要写成 {"column": 列名, "op": 运算, "value": 值}'));
	const column = columnOf(config, asked.column);
	if (!column) throw refuse(t('数据库没有列「{name}」：有 {names}', { name: String(asked.column ?? ''), names: names(config) }));
	const strange = Object.keys(asked).filter((key) => !['column', 'op', 'value'].includes(key));
	if (strange.length) throw refuse(t('条件里不认识 {names}：只写 column、op、value', { names: strange.join(t('、')) }));
	const allowed = filterOps(column.type === 'title' ? 'title' : column.type);
	const said = typeof asked.op === 'string' ? asked.op.trim() : '';
	let op = OP_WORDS[said] ?? said;
	if (column.type === 'select' || column.type === 'multi') op = op === 'is' || op === 'contains' ? 'any' : op === 'is-not' || op === 'not-contains' ? 'none' : op;
	if (column.type === 'date') op = { gt: 'after', ge: 'after', lt: 'before', le: 'before' }[op] ?? op;
	if (column.type === 'checkbox' && (op === 'is' || !op)) op = 'checked';
	if (!op) op = allowed[0];
	if (!allowed.includes(op)) throw refuse(t('「{name}」这一列不能用 {op}：能用 {ops}', { name: column.name, op: said, ops: allowed.join(t('、')) }));
	const value = asked.value;
	if (op === 'checked') return { column: column.name, op, value: value === false || value === 'false' ? 'false' : 'true' };
	if (op === 'any' || op === 'none') return { column: column.name, op, value: (Array.isArray(value) ? value : [value]).filter((each) => each !== null && each !== undefined && each !== '').map(String) };
	return { column: column.name, op, value: value === null || value === undefined ? '' : Array.isArray(value) ? value.map(String).join(', ') : String(value) };
}

/**
 * Conditions as asked (`where`: all of them hold), as a view keeps them: those by themselves its `filter`, the groups
 * among them (`{ match: 'any' | 'all', rules }`, in them groups of conditions once more) its `filterGroup`. `one` reads a condition.
 */
function filtersOf(where, one) {
	const group = (asked, inner) => {
		if (asked.match !== 'any' && asked.match !== 'all') throw refuse(t('条件组的 match 要写 "any"（满足一条就行）或 "all"（都要满足）'));
		if (!Array.isArray(asked.rules) || !asked.rules.length) throw refuse(t('条件组的 rules 要写成条件的列表，至少一条'));
		return { match: asked.match, rules: asked.rules.map((each) => {
			if (!grouped(each)) return one(each);
			if (inner) throw refuse(t('条件组最多套两层'));
			return group(each, true);
		}) };
	};
	const grouped = (each) => Boolean(each) && typeof each === 'object' && ('rules' in each || 'match' in each);
	const groups = where.filter(grouped).map((each) => group(each, false));
	return foldedFilters({
		filter: where.filter((each) => !grouped(each)).map(one),
		filterGroup: groups.length > 1 ? { match: 'all', rules: groups } : groups[0],
	});
}

/** A sort as asked (`{ column, dir }`). */
function sortOf(config, asked) {
	const column = asked && typeof asked === 'object' ? columnOf(config, asked.column) : null;
	if (!column) throw refuse(t('sort 的每一条要写成 {"column": 列名, "dir": "asc" 或 "desc"}，列名是 {names} 之一', { names: names(config) }));
	// Written otherwise (`direction: "desc"`), it was sorted the other way round and said to be done.
	const strange = Object.keys(asked).filter((key) => key !== 'column' && key !== 'dir');
	if (asked.dir !== undefined) oneOf('dir', asked.dir, ['asc', 'desc']);
	if (strange.length) throw refuse(t('sort 的每一条只写 column 和 dir，dir 是 "asc"（从小到大）或 "desc"（从大到小）'));
	return { column: column.name, dir: asked.dir ?? 'asc' };
}

/** The view named `asked` (its id, its name, or its tab's words) of `config`: its index, or a refusal saying those there are. */
function viewIndex(config, asked) {
	const views = keptViews(config);
	const wanted = String(asked).trim();
	const at = views.findIndex((view) => view.id === wanted || view.name === wanted || viewName(view) === wanted);
	if (at < 0) throw refuse(t('没有视图「{name}」：有 {views}', { name: wanted, views: views.map((view) => viewName(view)).join(t('、')) }));
	return at;
}

/** The views whose rows are on days. */
const onDays = (type) => type === 'calendar' || type === 'timeline';

/** The date columns such a view goes by, as it is shown (those not said among them). */
function daysOf(config, view) {
	const said = { ...config, calendarBy: view.calendarBy, endBy: view.endBy };
	const [start, end] = [calendarColumn(said), endColumn(said)];
	return { ...(start ? { calendarBy: start.name } : {}), ...(end ? { endBy: end.name } : {}) };
}

/** What read_database says of a database's columns and views. */
export function described(config) {
	return {
		// An AI column's instruction and 自动更新 too (ownColumn).
		columns: config.columns.map(ownColumn),
		views: keptViews(config).map((view) => ({
			...(view.id ? { id: view.id } : {}),
			name: viewName(view),
			type: view.type,
			...(view.filter.length ? { filter: view.filter } : {}),
			...(view.filterGroup ? { filterGroup: view.filterGroup } : {}),
			...(view.sorts.length ? { sorts: view.sorts } : {}),
			...(view.group ? { group: view.group } : {}),
			...(view.hidden.length ? { hidden: view.hidden } : {}),
			// The rest as update_view takes it, 标题 named as the columns are; what is as a new view has it left out.
			...((view.type === 'table' || view.type === 'timeline') && view.tableGroup ? { tableGroup: view.tableGroup } : {}),
			...(view.titleWrap || view.wrap.length ? { wrap: [...(view.titleWrap ? [TITLE] : []), ...view.wrap] } : {}),
			...(view.titleWidth || Object.keys(view.widths).length ? { widths: { ...(view.titleWidth ? { [TITLE]: view.titleWidth } : {}), ...view.widths } } : {}),
			...(Object.keys(view.calcs).length ? { calcs: view.calcs } : {}),
			...(view.openAs !== 'peek' ? { openAs: view.openAs } : {}),
			...(view.cover !== 'page' ? { cover: view.cover } : {}),
			...(view.cardSize !== 'medium' ? { cardSize: view.cardSize } : {}),
			...(onDays(view.type) ? daysOf(config, view) : {}),
			...(view.type === 'timeline' && view.timelineScale ? { timelineScale: view.timelineScale } : {}),
			...(view.type === 'timeline' && view.timelineTitles === false ? { timelineTitles: false } : {}),
			...(view.type === 'chart' ? { chart: chartSaid(config, view.chart) } : {}),
		})),
	};
}

/** A chart's settings as chart in update_view takes them, what is not written in the view said too: what it shows now. */
function chartSaid(config, settings) {
	const { kind, x, by, calc, y, series, logX, logY } = chartOf({ ...config, chart: settings });
	return {
		kind,
		...(x ? { x: x.name } : {}),
		...(by ? { by } : {}),
		...(kind === 'scatter' ? {} : { calc }),
		...(y ? { y: y.name } : {}),
		...(series ? { series: series.name } : {}),
		...(settings?.grouped ? { grouped: true } : {}),
		...(settings?.hideEmpty ? { hideEmpty: true } : {}),
		...(logX ? { logX } : {}),
		...(logY ? { logY } : {}),
	};
}

/**
 * The rows of a database (`rows` as Databases.rows reads them) picked out and ordered: as the view `view` shows them
 * (its filters and order), the conditions `where` added (all of them), ordered by `sort` instead when given; `query`,
 * words in the title or a value. Then `offset`, `limit` of them; `next` where the rest begin.
 */
export function pickedRows(rows, config, { view, where, sort, query, offset = 0, limit = ROWS_DEFAULT } = {}) {
	const shown = view === undefined || view === null || view === '' ? { ...config, filter: [], filterGroup: undefined, sorts: [] } : showView({ ...config, views: keptViews(config) }, viewIndex(config, view));
	if (where !== undefined && !Array.isArray(where)) throw refuse(t('where 要写成列表'));
	if (sort !== undefined && !Array.isArray(sort)) throw refuse(t('sort 要写成列表'));
	const asked = filtersOf(where ?? [], (each) => filterOf(config, each));
	const filter = [...shown.filter, ...asked.filter];
	const filterGroup = shown.filterGroup && asked.filterGroup ? { match: 'all', rules: [shown.filterGroup, asked.filterGroup] } : (shown.filterGroup ?? asked.filterGroup);
	const sorts = sort?.length ? sort.map((each) => sortOf(config, each)) : shown.sorts;
	const from = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
	const count = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, ROWS_MAX) : ROWS_DEFAULT;
	const kept = visibleRows(rows, { ...shown, filter, filterGroup, sorts }, typeof query === 'string' ? query : '');
	const part = kept.slice(from, from + count);
	return {
		...(shown.views.length > 1 || view ? { view: viewName(shown.views[shown.viewIndex]) } : {}),
		...(filter.length ? { filter } : {}),
		...(filterGroup ? { filterGroup } : {}),
		...(sorts.length ? { sorts } : {}),
		total: kept.length,
		rows: part.map(({ slug, title, icon, props }) => ({ slug, title, ...(icon ? { icon } : {}), props })),
		...(from + part.length < kept.length ? { next: from + part.length } : {}),
	};
}

/**
 * `value` as the column `column` keeps it, or a refusal saying why not: a number a number (or words that are one), a
 * box true or false, a date YYYY-MM-DD, a choice one word (several: a list, or words split by commas), its choices not
 * yet the column's (`added`, to be made its own). Nothing (null, '') takes the value away (`value` null).
 * @returns {{ value: unknown, added: string[] }}
 */
export function checkedValue(column, value) {
	if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return { value: null, added: [] };
	const wrong = (kind) => refuse(t('「{name}」是{kind}列，{value} 不行', { name: column.name, kind, value: JSON.stringify(value) }));
	switch (column.type) {
		case 'number': {
			const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim().replace(/,/gu, '')) : Number.NaN;
			if (!Number.isFinite(number)) throw wrong(t('数字'));
			return { value: number, added: [] };
		}
		case 'checkbox':
			if (value === true || value === 'true') return { value: true, added: [] };
			if (value === false || value === 'false') return { value: false, added: [] };
			throw wrong(t('勾选（true 或 false）'));
		case 'date': {
			const text = typeof value === 'string' ? value.trim() : '';
			const day = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text);
			const date = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : null;
			if (!date || date.getUTCMonth() !== Number(day[2]) - 1 || date.getUTCDate() !== Number(day[3])) throw wrong(t('日期（YYYY-MM-DD）'));
			return { value: text, added: [] };
		}
		case 'select': {
			if (typeof value !== 'string' && typeof value !== 'number') throw wrong(t('单选'));
			const choice = String(value).trim();
			return { value: choice, added: (column.options ?? []).includes(choice) ? [] : [choice] };
		}
		case 'multi': {
			const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，]/u) : null;
			if (!list || list.some((each) => typeof each !== 'string' && typeof each !== 'number')) throw wrong(t('多选'));
			const choices = [...new Set(list.map((each) => String(each).trim()).filter(Boolean))];
			if (!choices.length) return { value: null, added: [] };
			return { value: choices, added: choices.filter((choice) => !(column.options ?? []).includes(choice)) };
		}
		default:
			if (typeof value === 'object') throw wrong(column.type === 'url' ? t('网址') : t('文字'));
			return { value: String(value), added: [] };
	}
}

/**
 * Values asked for a row (`props`: column name → value), each checked against `config`'s columns: the entries to write
 * (Databases.setValues' `{ column, type, value }`), and the choices each column gets (not among its own yet).
 */
export function checkedValues(config, props) {
	if (!props || typeof props !== 'object' || Array.isArray(props)) throw refuse(t('props 要写成 {"列名": 值}'));
	const entries = [];
	const added = {};
	for (const [name, value] of Object.entries(props)) {
		const column = config.columns.find((each) => each.name === name);
		if (!column) throw refuse(name === TITLE ? t('标题不在 props 里：用 title') : t('数据库没有列「{name}」：有 {names}', { name, names: names(config).replace(`${TITLE}${t('、')}`, '') }));
		const checked = checkedValue(column, value);
		entries.push({ column: name, type: column.type, value: checked.value });
		if (checked.added.length) added[name] = [...new Set([...(added[name] ?? []), ...checked.added])];
	}
	return { entries, added };
}

/** `config` with these choices added to its columns (`added`: name → choices). */
export function withOptions(config, added) {
	if (!Object.keys(added).length) return config;
	return { ...config, columns: config.columns.map((column) => (added[column.name] ? { ...column, options: [...new Set([...(column.options ?? []), ...added[column.name]])] } : column)) };
}

/** What every view says of the column `name` (taken away) gone: its sorts, filters, groups, workings, widths… */
function withoutColumn(views, name, columns) {
	const other = (each) => each !== name;
	const drop = (record) => Object.fromEntries(Object.entries(record).filter(([key]) => other(key)));
	return views.map(({ calendarBy, chart, endBy, ...view }) => ({
		...view,
		...(calendarBy && other(calendarBy) ? { calendarBy } : {}),
		...(readChart(chart, columns) ? { chart: readChart(chart, columns) } : {}),
		...(endBy && other(endBy) ? { endBy } : {}),
		sorts: view.sorts.filter((each) => other(each.column)),
		...withoutFiltersOn(view, name),
		group: view.group === name ? null : view.group,
		tableGroup: view.tableGroup === name ? null : view.tableGroup,
		calcs: drop(view.calcs),
		hidden: view.hidden.filter(other),
		wrap: view.wrap.filter(other),
		widths: drop(view.widths),
		cover: typeof view.cover === 'object' && view.cover?.column === name ? 'page' : view.cover,
	}));
}

/** A column's name as asked: words, not the title's, none other so named (`but`: the one being renamed). */
function freshName(config, asked, but = null) {
	const name = typeof asked === 'string' ? asked.trim() : '';
	if (!name) throw refuse(t('列名不能为空'));
	if (name === TITLE) throw refuse(t('「{name}」是每行的标题，不能当列名', { name: TITLE }));
	if (name !== but && config.columns.some((column) => column.name === name)) throw refuse(t('已经有一列叫「{name}」', { name }));
	return name;
}

function typeOf(asked) {
	if (!COLUMN_TYPES.includes(asked)) throw refuse(t('没有这种列：{type}（能用 {types}）', { type: String(asked ?? ''), types: COLUMN_TYPES.join(t('、')) }));
	return asked;
}

function optionsOf(asked) {
	if (asked === undefined) return [];
	if (!Array.isArray(asked) || asked.some((each) => typeof each !== 'string')) throw refuse(t('options 要写成选项名的列表'));
	return [...new Set(asked.map((each) => each.trim()).filter(Boolean))];
}

function existing(config, asked) {
	const column = config.columns.find((each) => each.name === asked);
	if (!column) throw refuse(t('数据库没有列「{name}」：有 {names}', { name: String(asked ?? ''), names: config.columns.map((each) => each.name).join(t('、')) || t('（没有列）') }));
	return column;
}

/** What add_view and update_view set of a view, besides which one (`view`) and where (`after`). */
const VIEW_SETTINGS = ['name', 'type', 'where', 'sort', 'group', 'columns', 'hidden', 'wrap', 'widths', 'calcs', 'openAs', 'cover', 'cardSize', 'calendarBy', 'chart', 'endBy', 'timelineScale', 'timelineTitles'];
/** The longest name a view keeps (config.ts cuts it there), and the widths a column may be dragged to. */
const VIEW_NAME_MAX = 80;
const WIDTH_MAX = 1200;

const groupable = (column) => column?.type === 'select' || column?.type === 'checkbox';

/**
 * The view of `views` a step names (its id, its name, or its tab's words). Unlike the one read_database shows, never a
 * guess: with two of the name, the wrong one would be changed.
 */
function viewNamed(views, asked) {
	const wanted = typeof asked === 'string' ? asked.trim() : '';
	const byId = wanted && views.find((view) => view.id === wanted);
	if (byId) return byId;
	const found = wanted ? views.filter((view) => viewName(view) === wanted) : [];
	if (found.length > 1) throw refuse(t('有 {count} 个视图都叫「{name}」：用 id 指明（{ids}）', { count: found.length, name: wanted, ids: found.map((view) => view.id).join(t('、')) }));
	if (!found.length) throw refuse(t('没有视图「{name}」：有 {views}', { name: wanted, views: views.map((view) => viewName(view)).join(t('、')) }));
	return found[0];
}

/** A view's name as asked: words, none other's (`but`: the one being renamed), as steps and read_database name views by it. */
function freshViewName(views, asked, but = null) {
	const name = typeof asked === 'string' ? asked.trim() : '';
	if (!name) throw refuse(t('视图的 name 不能为空'));
	if (name.length > VIEW_NAME_MAX) throw refuse(t('视图的 name 最多 {count} 个字', { count: VIEW_NAME_MAX }));
	if (views.some((view) => view !== but && viewName(view) === name)) throw refuse(t('已经有一个视图叫「{name}」', { name }));
	return name;
}

/**
 * A condition a view keeps: as read_database's (`filterOf`), its value looked at too. There a wrong one only finds
 * nothing once; kept, it would leave the view empty, or let every row through (`passes`), for as long as it is there.
 */
function viewFilter(config, values, asked) {
	const filter = filterOf(config, asked);
	const column = columnOf(config, filter.column);
	const { op } = filter;
	if (op === 'empty' || op === 'not-empty') return { ...filter, value: '' };
	if (op === 'checked') {
		if (![undefined, true, false, 'true', 'false'].includes(asked.value)) throw refuse(t('「{name}」是勾选列，value 要写 true 或 false', { name: column.name }));
		return filter;
	}
	if (!filter.value.length) throw refuse(t('「{name}」的条件 {op} 要给 value', { name: column.name, op }));
	if (op === 'any' || op === 'none') {
		// Those a row has though not among the choices too: the board has a list for them as well.
		const had = [...values.values()].flatMap((props) => props[column.name] ?? []).map(String);
		const options = [...new Set([...(column.options ?? []), ...had])];
		const missing = filter.value.filter((each) => !options.includes(each));
		if (missing.length) throw refuse(t('「{name}」没有选项 {missing}：有 {options}（要新选项先用 add_options 加）', { name: column.name, missing: missing.join(t('、')), options: options.join(t('、')) || t('（没有选项）') }));
		return filter;
	}
	if (column.type === 'date' && isRelativeDay(filter.value)) return filter;
	return column.type === 'number' || column.type === 'date' ? { ...filter, value: String(checkedValue(column, filter.value).value) } : filter;
}

/** The columns a setting `key` names, each there (标题 only where `title`: it is always shown). */
function columnNames(config, key, asked, { title = false } = {}) {
	if (!Array.isArray(asked)) throw refuse(t('{key} 要写成列名的列表', { key }));
	for (const name of asked) {
		if (name === TITLE && !title) throw refuse(t('{key} 里不能写「{name}」：它总是显示', { key, name: TITLE }));
		if (!columnOf(config, name)) throw refuse(t('数据库没有列「{name}」：有 {names}', { name: String(name ?? ''), names: names(config) }));
	}
	return [...new Set(asked)];
}

/** A setting `key` given by column (`{ 列名: value }`), each column there. */
function byColumn(config, key, asked) {
	if (!asked || typeof asked !== 'object' || Array.isArray(asked)) throw refuse(t('{key} 要写成 {"列名": 值}', { key }));
	columnNames(config, key, Object.keys(asked), { title: true });
	return Object.entries(asked);
}

function oneOf(key, asked, allowed) {
	if (!allowed.includes(asked)) throw refuse(t('{key} 不能是 {value}：能用 {allowed}', { key, value: JSON.stringify(asked) ?? '', allowed: allowed.join(t('、')) }));
	return asked;
}

const CHART_SETTINGS = ['kind', 'x', 'by', 'calc', 'y', 'series', 'grouped', 'hideEmpty', 'logX', 'logY'];

/** A chart's settings as asked (all of them: what is not said is as a new chart has it), each checked against the columns. */
function chartAsked(config, asked) {
	if (!asked || typeof asked !== 'object' || Array.isArray(asked)) throw refuse(t('chart 要写成 {"kind": 图形, "x": 列名, …}'));
	const strange = Object.keys(asked).filter((key) => !CHART_SETTINGS.includes(key));
	if (strange.length) throw refuse(t('chart 里不认识 {names}：能用 {allowed}', { names: strange.join(t('、')), allowed: CHART_SETTINGS.join(t('、')) }));
	const kind = asked.kind === undefined ? 'column' : oneOf('chart.kind', asked.kind, CHART_KINDS);
	const x = asked.x === undefined ? null : asked.x === TITLE ? { name: TITLE, type: 'title' } : existing(config, asked.x);
	const y = asked.y === undefined ? null : existing(config, asked.y);
	if (y && y.type !== 'number') throw refuse(t('「{name}」不是数字列，不能当 chart.y', { name: y.name }));
	if (kind === 'scatter') {
		if (x?.type !== 'number' || !y || x.name === y.name) throw refuse(t('散点图（scatter）的 chart.x 和 chart.y 要是两个不同的数字列'));
		if (asked.calc !== undefined || asked.by !== undefined) throw refuse(t('散点图（scatter）一行一个点，没有 calc 和 by'));
	} else {
		const calc = asked.calc === undefined ? 'count' : oneOf('chart.calc', asked.calc, kind === 'donut' ? ['count', 'sum'] : CHART_CALCS);
		if ((calc === 'count') !== !y) throw refuse(y ? t('给了 chart.y 就要写 chart.calc（{allowed}）', { allowed: CHART_CALCS.filter((each) => each !== 'count').join(t('、')) }) : t('chart.calc 是 {calc} 时要用 chart.y 说是哪个数字列', { calc }));
		if (asked.logX !== undefined) throw refuse(t('chart.logX 只有散点图（scatter）能用'));
		if (kind === 'donut' && (asked.series !== undefined || asked.logY !== undefined)) throw refuse(t('环形图（donut）没有 series 和 logY'));
	}
	if (asked.by !== undefined && !fitsBy(x?.type, asked.by)) throw refuse(t('chart.by 不能是 {value}：x 是日期列写 day、week、month、year，是数字列写 "value" 或每段的宽度（正数），别的列没有 by', { value: JSON.stringify(asked.by) ?? '' }));
	if (asked.series !== undefined) {
		const series = existing(config, asked.series);
		if (!seriesColumns(config.columns, kind).some((column) => column.name === series.name) || series.name === x?.name) throw refuse(t('「{name}」不能当 chart.series：要单选、多选（散点图不行）、勾选或文本列，而且不是 x', { name: series.name }));
	}
	for (const key of ['grouped', 'hideEmpty', 'logX', 'logY']) if (asked[key] !== undefined) oneOf(`chart.${key}`, asked[key], [true, false]);
	return newChart(config.columns, readChart(asked, config.columns) ?? {});
}

/** What `view` is grouped by, as asked: a board's lists and a table's (a timeline's) groups are two settings, as in the view's menu. */
function groupedBy(config, view, asked) {
	if (view.type !== 'board' && view.type !== 'table' && view.type !== 'timeline') {
		if (asked === null) return {};
		throw refuse(t('{layout}不能分组', { layout: layoutName(view.type) }));
	}
	if (asked === null) {
		if (view.type === 'board') throw refuse(t('看板一定要按一列分组，group 不能是 null'));
		return { tableGroup: null };
	}
	const column = existing(config, asked);
	if (!groupable(column)) throw refuse(t('「{name}」不能用来分组：只能按单选或勾选列', { name: column.name }));
	return view.type === 'board' ? { group: column.name } : { tableGroup: column.name };
}

/**
 * `view` with what the step `step` says of it, checked against the columns as they are by then; what it does not say
 * stays, whatever else is written in the view among it. `own`: what the step has besides (`view`, `after`).
 */
function viewWith(config, values, view, step, own) {
	const strange = Object.keys(step).filter((key) => key !== 'op' && !own.includes(key) && !VIEW_SETTINGS.includes(key));
	if (strange.length) throw refuse(t('不认识的设置 {names}：能用 {allowed}', { names: strange.join(t('、')), allowed: [...own, ...VIEW_SETTINGS].join(t('、')) }));
	let next = { ...view };
	if (step.type !== undefined && step.type !== view.type) {
		next.type = oneOf('type', step.type, VIEW_TYPES);
		// A board by the column it was by, else the first choice there is (DatabaseSettings.tsx laidOut).
		if (next.type === 'board') next.group = view.group ?? config.columns.find(groupable)?.name ?? null;
		// A calendar and a timeline the same, of days.
		if (onDays(next.type)) Object.assign(next, daysOf(config, view));
		if (next.type === 'chart') next.chart = newChart(config.columns, view.chart);
	}
	if (step.where !== undefined) {
		if (!Array.isArray(step.where)) throw refuse(t('where 要写成列表'));
		next = { ...next, ...filtersOf(step.where, (each) => viewFilter(config, values, each)) };
	}
	if (step.sort !== undefined) {
		if (!Array.isArray(step.sort)) throw refuse(t('sort 要写成列表'));
		next.sorts = step.sort.map((each) => sortOf(config, each));
		const twice = next.sorts.find((sort, index) => next.sorts.findIndex((other) => other.column === sort.column) !== index);
		if (twice) throw refuse(t('sort 里「{name}」写了两次', { name: twice.column }));
	}
	if (step.group !== undefined) next = { ...next, ...groupedBy(config, next, step.group) };
	if (step.columns !== undefined && step.hidden !== undefined) throw refuse(t('columns（只显示这些列）和 hidden（不显示这些列）只能给一个'));
	if (step.columns !== undefined) {
		const shown = columnNames(config, 'columns', step.columns, { title: true });
		next.hidden = config.columns.map((column) => column.name).filter((name) => !shown.includes(name));
	}
	if (step.hidden !== undefined) next.hidden = columnNames(config, 'hidden', step.hidden);
	if (step.wrap !== undefined) {
		const wrapped = columnNames(config, 'wrap', step.wrap, { title: true });
		next.titleWrap = wrapped.includes(TITLE);
		next.wrap = wrapped.filter((name) => name !== TITLE);
	}
	if (step.widths !== undefined) {
		const widths = byColumn(config, 'widths', step.widths).map(([name, width]) => {
			const least = name === TITLE ? 80 : 60;
			if (typeof width !== 'number' || !(width >= least && width <= WIDTH_MAX)) throw refuse(t('「{name}」的宽度要是 {least} 到 {most} 的数', { name, least, most: WIDTH_MAX }));
			return [name, Math.round(width)];
		});
		next.titleWidth = widths.find(([name]) => name === TITLE)?.[1] ?? null;
		next.widths = Object.fromEntries(widths.filter(([name]) => name !== TITLE));
	}
	if (step.calcs !== undefined) {
		next.calcs = Object.fromEntries(byColumn(config, 'calcs', step.calcs).map(([name, kind]) => [name, oneOf(`calcs.${name}`, kind, calcKinds(columnOf(config, name).type))]));
	}
	if (step.openAs !== undefined) next.openAs = oneOf('openAs', step.openAs, ['peek', 'page']);
	if (step.cardSize !== undefined) next.cardSize = oneOf('cardSize', step.cardSize, CARD_SIZES);
	if (step.calendarBy !== undefined) {
		const column = existing(config, step.calendarBy);
		if (column.type !== 'date') throw refuse(t('「{name}」不是日期列，日历和时间线不能按它排', { name: column.name }));
		next.calendarBy = column.name;
	}
	if (step.chart !== undefined) next.chart = chartAsked(config, step.chart);
	if (step.endBy === null) delete next.endBy;
	else if (step.endBy !== undefined) {
		const column = existing(config, step.endBy);
		if (column.type !== 'date') throw refuse(t('「{name}」不是日期列，不能当结束日期', { name: column.name }));
		next.endBy = column.name;
	}
	if ((step.endBy || step.calendarBy !== undefined) && next.endBy && next.endBy === calendarColumn({ ...config, ...next, columns: config.columns })?.name) throw refuse(t('calendarBy（开始）和 endBy（结束）不能是同一列「{name}」', { name: next.endBy }));
	if (step.timelineScale !== undefined) next.timelineScale = oneOf('timelineScale', step.timelineScale, TIMELINE_SCALES);
	if (step.timelineTitles !== undefined) next.timelineTitles = oneOf('timelineTitles', step.timelineTitles, [true, false]) ? undefined : false;
	if (step.cover !== undefined) {
		if (step.cover === 'page' || step.cover === 'none') next.cover = step.cover;
		else {
			const column = existing(config, step.cover?.column);
			if (column.type !== 'url') throw refuse(t('「{name}」不是网址列，不能当卡片预览', { name: column.name }));
			next.cover = { column: column.name };
		}
	}
	return next;
}

/**
 * The steps of edit_database (`steps`, in order, each seeing what those before it did) worked out on the database's
 * settings `config` and rows `rows` (Databases.rows'), nothing written: the settings after them (normalized, as the
 * block keeps them), what changes in every row's values (changeColumns'), its new title, the rows to add (title, values
 * checked against the columns as they are by then) and to take away, and a line for each step. One step not right:
 * refused, saying which.
 *
 * As the table's menus do it (DatabaseView.tsx): a column renamed, in every view's settings too; one of another kind,
 * the filters on it dropped, its choices those the rows have; one taken away, from the views too; the last view stays.
 */
const STEP_KEYS = {
	add_column: ['name', 'type', 'options', 'after'], rename_column: ['column', 'name'], remove_column: ['column'],
	set_type: ['column', 'type', 'options'], add_options: ['column', 'options'], remove_view: ['view'], rename: ['title'],
	add_row: ['title', 'props'], remove_row: ['row'],
};
/** A step saying what it has no use for (`values` for `props`: a row made with nothing in it) is refused. A view's settings: viewWith. */
function refuseStrange(step) {
	const allowed = STEP_KEYS[step.op];
	const strange = allowed ? Object.keys(step).filter((key) => key !== 'op' && step[key] !== undefined && !allowed.includes(key)) : [];
	if (strange.length) throw refuse(t('不认识的设置 {names}：能用 {allowed}', { names: strange.join(t('、')), allowed: allowed.join(t('、')) }));
}

export function plannedEdits(config, rows, steps) {
	if (!Array.isArray(steps) || !steps.length) throw refuse(t('ops 要写成步骤的列表，至少一步'));
	if (steps.length > CHANGED_MAX) throw refuse(t('一次最多 {count} 步', { count: CHANGED_MAX }));
	const original = config.columns.map(ownColumn);
	let columns = original;
	let views = keptViews(config);
	/** What each column now was called before these steps (null: one added by them). */
	const origin = new Map(columns.map((column) => [column.name, column.name]));
	const values = new Map(rows.map((row) => [row.slug, { ...row.props }]));
	const adds = [];
	const removes = [];
	const said = [];
	let title = null;
	const now = () => ({ ...config, columns });
	for (const [index, step] of steps.entries()) {
		try {
			if (!step || typeof step !== 'object' || Array.isArray(step)) throw refuse(t('每一步要写成 {"op": …}'));
			refuseStrange(step);
			switch (step.op) {
				case 'add_column': {
					const name = freshName(now(), step.name);
					const type = typeOf(step.type ?? 'text');
					const column = { name, type, ...(hasOptions(type) ? { options: optionsOf(step.options) } : {}) };
					const at = step.after === undefined ? columns.length : columns.indexOf(existing(now(), step.after)) + 1;
					columns = [...columns.slice(0, at), column, ...columns.slice(at)];
					origin.set(name, null);
					for (const props of values.values()) delete props[name];
					said.push(t('加了列「{name}」（{type}）', { name, type }));
					break;
				}
				case 'rename_column': {
					const column = existing(now(), step.column);
					const name = freshName(now(), step.name, column.name);
					if (name === column.name) break;
					columns = columns.map((each) => (each === column ? { ...each, name } : each));
					views = renamedInViews(views, column.name, name);
					origin.set(name, origin.get(column.name) ?? null);
					origin.delete(column.name);
					for (const props of values.values()) if (column.name in props) (props[name] = props[column.name], delete props[column.name]);
					said.push(t('列「{from}」改名为「{to}」', { from: column.name, to: name }));
					break;
				}
				case 'remove_column': {
					const column = existing(now(), step.column);
					columns = columns.filter((each) => each !== column);
					views = withoutColumn(views, column.name, columns);
					origin.delete(column.name);
					for (const props of values.values()) delete props[column.name];
					said.push(t('删了列「{name}」', { name: column.name }));
					break;
				}
				case 'set_type': {
					const column = existing(now(), step.column);
					const type = typeOf(step.type);
					if (type === column.type) break;
					// To choices: those the rows have become its choices (as the column's menu does).
					const had = [...values.values()].flatMap((props) => {
						const value = props[column.name];
						return Array.isArray(value) ? value.map(String) : value === undefined || value === null || value === '' || typeof value === 'boolean' ? [] : [String(value)];
					});
					const next = { name: column.name, type, ...(hasOptions(type) ? { options: [...new Set([...(column.options ?? []), ...optionsOf(step.options), ...had])], ...(column.colors ? { colors: column.colors } : {}) } : {}) };
					columns = columns.map((each) => (each === column ? next : each));
					// (No longer a choice: nothing is grouped by it, for the steps after to see.)
					const ungrouped = (group) => (group === column.name && !groupable(next) ? null : group);
					views = views.map((view) => ({ ...view, ...withoutFiltersOn(view, column.name), group: ungrouped(view.group), tableGroup: ungrouped(view.tableGroup) }));
					said.push(t('列「{name}」改成 {type}', { name: column.name, type }));
					break;
				}
				case 'add_options': {
					const column = existing(now(), step.column);
					if (!hasOptions(column.type)) throw refuse(t('「{name}」不是单选或多选列，没有选项', { name: column.name }));
					const options = optionsOf(step.options);
					if (!options.length) throw refuse(t('options 不能为空'));
					columns = columns.map((each) => (each === column ? { ...each, options: [...new Set([...(each.options ?? []), ...options])] } : each));
					said.push(t('列「{name}」加了选项 {options}', { name: column.name, options: options.join(t('、')) }));
					break;
				}
				case 'add_view': {
					const name = freshViewName(views, step.name);
					const at = step.after === undefined ? views.length : views.indexOf(viewNamed(views, step.after)) + 1;
					const type = oneOf('type', step.type ?? 'table', VIEW_TYPES);
					const view = viewWith(now(), values, newView({ ...now(), views }, type, name), step, ['after']);
					views = [...views.slice(0, at), view, ...views.slice(at)];
					said.push(t('加了视图「{name}」（{type}）', { name, type }));
					break;
				}
				case 'update_view': {
					const view = viewNamed(views, step.view);
					const asked = viewWith(now(), values, view, step, ['view']);
					// (One never named, called by its kind: given the name it goes by, it stays so.)
					const next = step.name === undefined || step.name === viewName(view) ? asked : { ...asked, name: freshViewName(views, step.name, view) };
					if (Object.keys(step).every((key) => key === 'op' || key === 'view')) throw refuse(t('要给出改什么：{allowed}', { allowed: VIEW_SETTINGS.join(t('、')) }));
					views = views.map((each) => (each === view ? next : each));
					said.push(t('改了视图「{name}」', { name: viewName(next) }));
					break;
				}
				case 'remove_view': {
					const view = viewNamed(views, step.view);
					if (views.length === 1) throw refuse(t('「{name}」是最后一个视图，不能删', { name: viewName(view) }));
					views = views.filter((each) => each !== view);
					said.push(t('删了视图「{name}」', { name: viewName(view) }));
					break;
				}
				case 'rename': {
					const next = typeof step.title === 'string' ? step.title.trim() : '';
					if (!next) throw refuse(t('title 不能为空'));
					title = next;
					said.push(t('数据库改名为「{title}」', { title: next }));
					break;
				}
				case 'add_row': {
					const rowTitle = typeof step.title === 'string' ? step.title.trim() : '';
					const { entries, added } = checkedValues(now(), step.props ?? {});
					columns = withOptions(now(), added).columns;
					adds.push({ title: rowTitle, props: Object.fromEntries(entries.filter(({ value }) => value !== null && value !== false).map(({ column, value }) => [column, value])) });
					said.push(t('加了一行「{title}」', { title: rowTitle || t('无标题') }));
					break;
				}
				case 'remove_row': {
					const row = String(step.row ?? '').trim();
					if (!values.has(row)) throw refuse(t('{row} 不是这个数据库的行', { row }));
					if (removes.includes(row)) break;
					removes.push(row);
					said.push(t('删了一行 {row}', { row }));
					break;
				}
				default:
					throw refuse(t('不认识的步骤：{op}（能用 add_column、rename_column、remove_column、set_type、add_options、add_view、update_view、remove_view、rename、add_row、remove_row）', { op: String(step.op ?? '') }));
			}
		} catch (error) {
			if (error instanceof DatabaseToolError) throw refuse(t('第 {index} 步（{op}）不行，什么都没改：{error}', { index: index + 1, op: String(step?.op ?? ''), error: error.message }));
			throw error;
		}
	}
	// What changes in the rows' values, from the columns as they were to as they are now (the rows written by
	// Databases.changeColumns: first the values of the columns gone, then those renamed, then those of another kind).
	const renames = {};
	const types = {};
	const kept = new Set();
	for (const column of columns) {
		const first = origin.get(column.name);
		if (first === null || first === undefined) continue;
		kept.add(first);
		if (first !== column.name) renames[first] = column.name;
		if (original.find((each) => each.name === first)?.type !== column.type) types[column.name] = column.type;
	}
	// Two names swapped in one go: the values of the one would be written over the other's.
	if (Object.values(renames).some((to) => to in renames)) throw refuse(t('一次不能把列的名字互换或接连改到别的列原来的名字上：分两次做'));
	const removed = original.map((column) => column.name).filter((name) => !kept.has(name));
	// As the block keeps them: what the views say of columns there are no more taken out (readConfig).
	const settings = readConfig(writeConfig(showView({ ...config, columns, views }, 0)));
	return { config: settings, removed, renames, types, title, adds, removes, said };
}
