import { COLUMN_TYPES, filterOps, hasOptions, keptViews, readConfig, renamedInViews, showView, TITLE, viewName, visibleRows, writeConfig } from '@blog/database/config.ts';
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

/** A sort as asked (`{ column, dir }`). */
function sortOf(config, asked) {
	const column = asked && typeof asked === 'object' ? columnOf(config, asked.column) : null;
	if (!column) throw refuse(t('sort 的每一条要写成 {"column": 列名, "dir": "asc" 或 "desc"}，列名是 {names} 之一', { names: names(config) }));
	return { column: column.name, dir: asked.dir === 'desc' ? 'desc' : 'asc' };
}

/** The view named `asked` (its id, its name, or its tab's words) of `config`: its index, or a refusal saying those there are. */
function viewIndex(config, asked) {
	const views = keptViews(config);
	const wanted = String(asked).trim();
	const at = views.findIndex((view) => view.id === wanted || view.name === wanted || viewName(view) === wanted);
	if (at < 0) throw refuse(t('没有视图「{name}」：有 {views}', { name: wanted, views: views.map((view) => viewName(view)).join(t('、')) }));
	return at;
}

/** What read_database says of a database's columns and views. */
export function described(config) {
	return {
		columns: config.columns.map(({ name, type, options }) => ({ name, type, ...(options ? { options } : {}) })),
		views: keptViews(config).map((view) => ({
			...(view.id ? { id: view.id } : {}),
			name: viewName(view),
			type: view.type,
			...(view.filter.length ? { filter: view.filter } : {}),
			...(view.sorts.length ? { sorts: view.sorts } : {}),
			...(view.group ? { group: view.group } : {}),
			...(view.hidden.length ? { hidden: view.hidden } : {}),
		})),
	};
}

/**
 * The rows of a database (`rows` as Databases.rows reads them) picked out and ordered: as the view `view` shows them
 * (its filters and order), the conditions `where` added (all of them), ordered by `sort` instead when given; `query`,
 * words in the title or a value. Then `offset`, `limit` of them; `next` where the rest begin.
 */
export function pickedRows(rows, config, { view, where, sort, query, offset = 0, limit = ROWS_DEFAULT } = {}) {
	const shown = view === undefined || view === null || view === '' ? { ...config, filter: [], sorts: [] } : showView({ ...config, views: keptViews(config) }, viewIndex(config, view));
	if (where !== undefined && !Array.isArray(where)) throw refuse(t('where 要写成列表'));
	if (sort !== undefined && !Array.isArray(sort)) throw refuse(t('sort 要写成列表'));
	const filter = [...shown.filter, ...(where ?? []).map((each) => filterOf(config, each))];
	const sorts = sort?.length ? sort.map((each) => sortOf(config, each)) : shown.sorts;
	const from = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
	const count = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, ROWS_MAX) : ROWS_DEFAULT;
	const kept = visibleRows(rows, { ...shown, filter, sorts }, typeof query === 'string' ? query : '');
	const part = kept.slice(from, from + count);
	return {
		...(shown.views.length > 1 || view ? { view: viewName(shown.views[shown.viewIndex]) } : {}),
		...(filter.length ? { filter } : {}),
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
function withoutColumn(views, name) {
	const other = (each) => each !== name;
	const drop = (record) => Object.fromEntries(Object.entries(record).filter(([key]) => other(key)));
	return views.map((view) => ({
		...view,
		sorts: view.sorts.filter((each) => other(each.column)),
		filter: view.filter.filter((each) => other(each.column)),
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

/**
 * The steps of edit_database (`steps`, in order, each seeing what those before it did) worked out on the database's
 * settings `config` and rows `rows` (Databases.rows'), nothing written: the settings after them (normalized, as the
 * block keeps them), what changes in every row's values (changeColumns'), its new title, the rows to add (title, values
 * checked against the columns as they are by then) and to take away, and a line for each step. One step not right:
 * refused, saying which.
 *
 * As the table's menus do it (DatabaseView.tsx): a column renamed, in every view's settings too; one of another kind,
 * the filters on it dropped, its choices those the rows have; one taken away, from the views too.
 */
export function plannedEdits(config, rows, steps) {
	if (!Array.isArray(steps) || !steps.length) throw refuse(t('ops 要写成步骤的列表，至少一步'));
	if (steps.length > CHANGED_MAX) throw refuse(t('一次最多 {count} 步', { count: CHANGED_MAX }));
	const original = config.columns.map(({ name, type, options }) => ({ name, type, ...(options ? { options } : {}) }));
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
					views = withoutColumn(views, column.name);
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
					const next = { name: column.name, type, ...(hasOptions(type) ? { options: [...new Set([...(column.options ?? []), ...optionsOf(step.options), ...had])] } : {}) };
					columns = columns.map((each) => (each === column ? next : each));
					views = views.map((view) => ({ ...view, filter: view.filter.filter((each) => each.column !== column.name) }));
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
					throw refuse(t('不认识的步骤：{op}（能用 add_column、rename_column、remove_column、set_type、add_options、rename、add_row、remove_row）', { op: String(step.op ?? '') }));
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
	const settings = readConfig(writeConfig(showView({ id: config.id, title: config.title, template: config.template, columns, views }, 0)));
	return { config: settings, removed, renames, types, title, adds, removes, said };
}
