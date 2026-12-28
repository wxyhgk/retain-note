import { setFrontmatterDatabase, setFrontmatterField, setFrontmatterProps, setFrontmatterTitle } from '@blog/document/frontmatter.ts';
import { carriedValue, coerceValue, COLUMN_TYPES, readConfig, writeConfig } from '@blog/database/config.ts';
import { articleSummary, parseArticleSource } from '../../../articles/schemas.mjs';
import { databaseBlocks, definitionText, mapDatabaseBlocks, referenceText, settingsProblem, sourceOf, withDefinitionText } from '@blog/database/blocks.mjs';
import { autoSlug, freeSlug } from '@blog/document/page-names.ts';
import { t } from '@blog/i18n/index.mjs';

/**
 * A database (数据库, as Notion's): a page of its own (`type: database`), its rows the pages under it, each row's values
 * that page's own (`props:` at its top, `{"方法": "B3LYP", "能量": -76.4}`), its title the row's title; what columns
 * there are, of what kind, and how the rows are shown its ```database block (@blog/database/blocks.mjs). Opened, it is the
 * database the whole page; a ```database block naming it shows it in any other page. A database is asked for by its
 * page's folder name. A block from before databases were pages (its columns in it, in an ordinary page) is made one:
 * `detach`, all of them at once when the server starts (`migrate`).
 */

export { coerceValue, COLUMN_TYPES };

class DatabaseError extends Error {
	constructor(message, statusCode = 400) {
		super(message);
		this.statusCode = statusCode;
	}
}

/**
 * The first picture a page's text shows (`![…](./img/a.png)`, `<img src="…">`), as written; '' : none. Not one in a
 * code block (a ``` or ~~~ fence), not a web page's address that is not a picture's.
 */
export function firstPicture(body) {
	let fence = null;
	for (const line of String(body).split('\n')) {
		const opens = /^\s{0,3}(`{3,}|~{3,})/u.exec(line);
		if (fence) {
			if (opens && opens[1][0] === fence[0] && opens[1].length >= fence.length && !line.trim().slice(opens[1].length).trim()) fence = null;
			continue;
		}
		if (opens) {
			fence = opens[1];
			continue;
		}
		const markdown = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/u.exec(line);
		const html = /<img\b[^>]*\bsrc=["']([^"']+)["']/iu.exec(line);
		const found = [markdown, html].filter(Boolean).sort((one, other) => one.index - other.index)[0];
		if (found) return found[1];
	}
	return '';
}

/** A database page's text: its settings in a ```database block, nothing else. */
const definitionBody = (config) => `\`\`\`database\n${writeConfig(config)}\n\`\`\``;

export class Databases {
	constructor({ articles, history, site }) {
		this.articles = articles;
		this.history = history;
		this.site = site;
	}

	/** The database `slug`: its settings, title and icon; null when that page is not a database (or not there). */
	async info(slug) {
		let page;
		try {
			page = await this.articles.read(slug);
		} catch {
			return null;
		}
		if (page.properties.type !== 'database') return null;
		return { config: readConfig(definitionText(page.source) ?? ''), title: page.properties.title, icon: page.properties.icon ?? '' };
	}

	/** The settings of the database `slug`, or null: that page is not one. */
	async config(slug) {
		return (await this.info(slug))?.config ?? null;
	}

	/** The database `slug`'s text, changed by `change` (its settings in, its settings out). */
	async #changeConfig(slug, change) {
		let config = null;
		await this.#rewrite(slug, (source) => {
			if (parseArticleSource(source).frontmatter?.type !== 'database') throw new DatabaseError(t('这一页不是数据库'), 404);
			const before = readConfig(definitionText(source) ?? '');
			// Written over, the columns and views it had would be gone.
			if (before.broken) throw new DatabaseError(t('这个数据库的设置写坏了，读不出来；先在它自己的页面里改好'), 409);
			config = change(before);
			return config === before ? source : withDefinitionText(source, writeConfig(config));
		});
		return { config };
	}

	/** The database `slug`'s settings as given (shown from another page, changed there). */
	async setConfig(slug, given) {
		if (!given || typeof given !== 'object' || Array.isArray(given)) throw new DatabaseError(t('数据库的设置无效'));
		return this.#changeConfig(slug, (before) => readConfig(JSON.stringify({ ...given, id: before.id, title: before.title })));
	}

	/** A choice more for a column of the database `slug` (a row's page chose one not among them). */
	async addOption(slug, column, option) {
		const name = String(option ?? '').trim();
		if (!name) throw new DatabaseError(t('选项不能为空'));
		return this.#changeConfig(slug, (before) => {
			const at = before.columns.findIndex((each) => each.name === column && (each.type === 'select' || each.type === 'multi'));
			if (at < 0) throw new DatabaseError(t('数据库里没有这个选项列：{column}', { column }));
			const options = before.columns[at].options ?? [];
			return options.includes(name) ? before : { ...before, columns: before.columns.map((each, index) => (index === at ? { ...each, options: [...options, name] } : each)) };
		});
	}

	/** The rows of the database `slug`: the pages under it, in the tree's order, with their values. */
	async rows(slug) {
		if (!(await this.articles.exists(slug))) throw new DatabaseError(t('页面不存在'), 404);
		const rows = await Promise.all((await this.articles.children(slug)).map(async ({ slug: child, source, modified }) => {
			const parsed = parseArticleSource(source);
			const frontmatter = parsed.frontmatter ?? {};
			const props = frontmatter.props;
			const cover = typeof frontmatter.heroImage === 'string' && frontmatter.heroImage.trim() ? frontmatter.heroImage.trim() : firstPicture(parsed.content ?? '');
			const title = typeof frontmatter.title === 'string' ? frontmatter.title.trim() : '';
			return {
				slug: child,
				title,
				untitled: !title,
				icon: typeof frontmatter.icon === 'string' ? frontmatter.icon.trim() : '',
				order: typeof frontmatter.order === 'number' && Number.isFinite(frontmatter.order) ? frontmatter.order : null,
				modified,
				props: props && typeof props === 'object' && !Array.isArray(props) ? props : {},
				...(cover ? { cover } : {}),
			};
		}));
		return rows.sort((left, right) => (left.order ?? Infinity) - (right.order ?? Infinity) || left.title.localeCompare(right.title, 'zh-CN', { numeric: true }));
	}

	/** Per page, the values it had before it was last moved into a database, for taking the move back. */
	#carried = new Map();

	/**
	 * A page put under another (articles.setParent). Under a database it was not in: a row of it, its values those of the
	 * columns of the same names, as those columns have them (`carriedValue`), a choice new to one added to its choices;
	 * those with no such column stay in the page (`without`: their names), shown once there is one. `back`: its last move
	 * taken back, its values as they were.
	 */
	async movePage(slug, parent, { before = '', after = '', back = false, drawn = false } = {}) {
		const from = (await this.articles.read(slug)).properties.parent ?? '';
		// Into a database, nowhere said: after its last row (rows from before may have no order, then numbered: addRow).
		const last = parent && parent !== from && !before && !after && !back && (await this.info(parent)) ? ((await this.rows(parent)).at(-1)?.slug ?? '') : '';
		const moved = await this.articles.setParent(slug, parent, { before, after: after || last, back, drawn });
		if (from === parent) return moved;
		const had = back ? this.#carried.get(slug) : null;
		this.#carried.delete(slug);
		if (had?.from === parent) {
			await this.#rewrite(slug, (source) => setFrontmatterProps(source, had.props));
			return moved;
		}
		const config = parent ? await this.config(parent) : null;
		if (!config || config.broken) return moved;
		const props = parseArticleSource((await this.articles.read(slug)).source).frontmatter?.props;
		if (!props || typeof props !== 'object' || Array.isArray(props)) return moved;
		const columns = new Map(config.columns.map((column) => [column.name, column]));
		const next = Object.fromEntries(Object.entries(props).map(([name, value]) => [name, columns.has(name) ? carriedValue(columns.get(name).type, value) : value]));
		this.#carried.set(slug, { from, props });
		if (this.#carried.size > 200) this.#carried.delete(this.#carried.keys().next().value);
		if (JSON.stringify(next) !== JSON.stringify(props)) await this.#rewrite(slug, (source) => setFrontmatterProps(source, next));
		const fresh = (column) => {
			const value = next[column.name];
			const asked = column.type === 'multi' && Array.isArray(value) ? value : column.type === 'select' ? [value] : [];
			return asked.filter((each) => typeof each === 'string' && each.trim() && !(column.options ?? []).includes(each));
		};
		if (config.columns.some((column) => fresh(column).length)) {
			await this.#changeConfig(parent, (now) => ({
				...now,
				columns: now.columns.map((column) => {
					const more = fresh(column);
					return more.length ? { ...column, options: [...(column.options ?? []), ...more] } : column;
				}),
			}));
		}
		return { ...moved, without: Object.keys(next).filter((name) => !columns.has(name)) };
	}

	/**
	 * Several pages, in this order, put under `parent`, one after the other when a place is given (else after those
	 * there), as the RetainNote moves rows chosen together (wiring/pages.ts movePagesNow). For an AI, which has no
	 * 撤销: all looked at first, and none moved when one cannot be. `without`: per page, its values with no column there.
	 */
	async movePages(slugs, parent, { before = '', after = '' } = {}) {
		const pages = new Map((await this.articles.list()).map((page) => [page.slug, page]));
		for (const slug of slugs) if (!pages.has(slug)) throw new DatabaseError(t('没有文件夹名为 {slug} 的页面', { slug }), 404);
		if (parent && !pages.has(parent)) throw new DatabaseError(t('上级页面不存在'), 404);
		const above = new Set();
		for (let at = parent; at && !above.has(at); at = pages.get(at)?.parent ?? '') above.add(at);
		const under = slugs.find((slug) => above.has(slug));
		if (under) throw new DatabaseError(t('{slug} 不能放到它自己或它下面的页面下面', { slug: under }));
		const beside = before || after;
		if (beside && (slugs.includes(beside) || !pages.has(beside) || (pages.get(beside).parent ?? '') !== parent)) throw new DatabaseError(t('要放在旁边的页面不在那里'));
		const without = {};
		const moved = [];
		for (const slug of slugs) {
			try {
				const made = await this.movePage(slug, parent, beside && moved.length ? { after: moved.at(-1) } : { before, after });
				if (made.without?.length) without[slug] = made.without;
			} catch (error) {
				if (!moved.length) throw error;
				throw new DatabaseError(t('{slug} 没能移动：{error}。它前面的已经移好了：{moved}', { slug, error: error instanceof Error ? error.message : String(error), moved: moved.join(t('、')) }), 409);
			}
			moved.push(slug);
		}
		return { slugs: moved, parent, ...(Object.keys(without).length ? { without } : {}) };
	}

	/** The writes to each page, one after another (two cells of a row changed at once: both kept). */
	#queues = new Map();

	/** A page's text written anew by `change` (its source in, its source out), the text before it kept as a version. */
	#rewrite(slug, change) {
		const write = async () => {
			const { source, revision } = await this.articles.read(slug);
			const next = change(source);
			if (next === source) return { revision };
			return this.articles.save(slug, { source: next, expectedRevision: revision }, { site: this.site, before: (current) => this.history.keep(slug, current, 'before-change') });
		};
		const done = (this.#queues.get(slug) ?? Promise.resolve()).then(write, write);
		const settled = done.catch(() => {});
		this.#queues.set(slug, settled);
		void settled.then(() => this.#queues.get(slug) === settled && this.#queues.delete(slug));
		return done;
	}

	/** One value of a row set (`column` its column's name, of `type`), or taken out (empty). */
	async setValue(slug, column, type, value) {
		if (typeof column !== 'string' || !column.trim()) throw new DatabaseError(t('列名不能为空'));
		if (!COLUMN_TYPES.includes(type)) throw new DatabaseError(t('没有这种列：{type}', { type }));
		const kept = coerceValue(type, value);
		await this.#rewrite(slug, (source) => {
			const props = { ...(parseArticleSource(source).frontmatter?.props ?? {}) };
			if (kept === null || kept === false) delete props[column];
			else props[column] = kept;
			return setFrontmatterProps(source, props);
		});
		return { value: kept };
	}

	/** Several values of a row set at once (a block pasted): `[{ column, type, value }]`, one write; what each kept. */
	async setValues(slug, values) {
		if (!Array.isArray(values) || !values.length) throw new DatabaseError(t('没有要改的值'));
		const kept = values.map(({ column, type, value }) => {
			if (typeof column !== 'string' || !column.trim()) throw new DatabaseError(t('列名不能为空'));
			if (!COLUMN_TYPES.includes(type)) throw new DatabaseError(t('没有这种列：{type}', { type }));
			return { column, value: coerceValue(type, value) };
		});
		await this.#rewrite(slug, (source) => {
			const props = { ...(parseArticleSource(source).frontmatter?.props ?? {}) };
			for (const { column, value } of kept) {
				if (value === null || value === false) delete props[column];
				else props[column] = value;
			}
			return setFrontmatterProps(source, props);
		});
		return { values: kept.map(({ value }) => value) };
	}

	/** A page's title set (a row's, a database's): its own (the links to it follow, as when it is retitled in the RetainNote). */
	async setTitle(slug, title) {
		await this.#rewrite(slug, (source) => setFrontmatterTitle(source, String(title ?? '')));
		return { title: String(title ?? '').trim() };
	}

	/**
	 * A row made: a page under the database, of this title and these values, its text the template's (when given). Last
	 * of the rows, as Notion's 新建 puts it (not first, untitled, then wherever its title falls once typed): the rows are
	 * numbered (`order:`) in the order they have, and it after them.
	 */
	async addRow(database, { slug, title = '', props = {}, body = '' }) {
		if (!(await this.info(database))) throw new DatabaseError(t('这一页不是数据库'), 404);
		const last = (await this.rows(database)).at(-1)?.slug;
		await this.articles.create({ slug, title, parent: database, body });
		if (last) await this.articles.setParent(slug, database, { after: last });
		const kept = Object.fromEntries(Object.entries(props).filter(([, value]) => value !== null && value !== undefined && value !== ''));
		if (Object.keys(kept).length) {
			const { source, revision } = await this.articles.read(slug);
			await this.articles.save(slug, { source: setFrontmatterProps(source, kept), expectedRevision: revision }, { site: this.site });
		}
		return { slug };
	}

	/**
	 * A database made: a page of its own (`slug`, or one made up), under `parent` when given, of this title, with these
	 * settings (none: no columns yet, a table). Its folder name.
	 */
	async create({ slug, title = '', parent = '', config = {} } = {}) {
		const folder = slug || freeSlug(autoSlug(), (await this.articles.list()).map((page) => page.slug));
		await this.articles.create({ slug: folder, title, parent, type: 'database', body: definitionBody(readConfig(JSON.stringify(config))) });
		return { slug: folder };
	}

	/**
	 * A block from before databases were pages, in the page `page` (its text `text`), made a database of its own: a page
	 * under `page`, of the block's title, with its settings; the pages that were its rows (those under `page` saying its
	 * id; with `unnamed`, for one with none, those under `page` naming no database) put under it. One made of it before
	 * (the block's id said by a database) is taken again, the rows not yet in it put there. Each page's text is kept as a
	 * version first. The database's folder name.
	 */
	async detach(page, text, { unnamed = false } = {}) {
		if (sourceOf(text)) throw new DatabaseError(t('这个块已经指向一个数据库'));
		const config = readConfig(text);
		if (config.broken) throw new DatabaseError(t('这个数据库的设置写坏了，读不出来；先在它自己的页面里改好'), 409);
		const all = await this.articles.list();
		if (!all.some((article) => article.slug === page)) throw new DatabaseError(t('页面不存在'), 404);
		let made = null;
		if (config.id) {
			for (const database of all.filter((article) => article.type === 'database')) {
				if ((await this.config(database.slug))?.id === config.id) {
					made = database.slug;
					break;
				}
			}
		}
		made ??= (await this.create({ title: config.title, parent: page, config: { ...config, title: '' } })).slug;
		const rows = all.filter((article) => article.parent === page && article.slug !== made && article.type !== 'database' && (config.id ? article.database === config.id : unnamed && !article.database));
		for (const row of rows) await this.#rewrite(row.slug, (source) => setFrontmatterDatabase(setFrontmatterField(source, 'parent', made), null));
		return { slug: made, rows: rows.map((row) => row.slug) };
	}

	/**
	 * Every block from before databases were pages made a database of its own (`detach`), the block then naming it;
	 * each page's text kept as a version first. The databases made, by the page they were in.
	 */
	async migrate() {
		const made = {};
		for (const { slug, source } of await this.articles.sources()) {
			if (articleSummary(source, slug).type === 'database') continue;
			const blocks = databaseBlocks(source);
			if (!blocks.some((block) => !block.source)) continue;
			// One that cannot be read is left as it is, and said so where it is shown.
			const broken = blocks.map((block) => !block.source && settingsProblem(block.text) !== null);
			// As before ids: the first block naming no id had the pages under the page naming no database as its rows.
			const firstUnnamed = blocks.findIndex((block) => !block.source && !block.id);
			const slugs = [];
			for (const [at, block] of blocks.entries()) slugs.push(block.source || broken[at] ? null : (await this.detach(slug, block.text, { unnamed: at === firstUnnamed })).slug);
			await this.#rewrite(slug, (current) => mapDatabaseBlocks(current, (inner, at) => (!sourceOf(inner) && slugs[at] ? referenceText(slugs[at]) : undefined)));
			made[slug] = slugs.filter(Boolean);
		}
		return made;
	}

	/**
	 * The columns changed in every row of the database `slug` (each row's text kept as a version first): one renamed
	 * (`renames`: old name → new), its values with it; one taken away (`removed`), its values with it; one of another
	 * kind now (`types`: name → kind), its values as that kind keeps them (those it cannot, gone); a choice renamed or
	 * taken away (`values`: `{ column, from, to }`, `to` null), in the rows that had it.
	 */
	async changeColumns(database, { renames = {}, removed = [], types = {}, values = [] }) {
		for (const type of Object.values(types)) if (!COLUMN_TYPES.includes(type)) throw new DatabaseError(t('没有这种列：{type}', { type }));
		const change = (before) => {
			const props = { ...before };
			for (const [from, to] of Object.entries(renames)) {
				if (!(from in props) || from === to) continue;
				props[to] = props[from];
				delete props[from];
			}
			for (const name of removed) delete props[name];
			for (const [name, type] of Object.entries(types)) {
				if (!(name in props)) continue;
				const had = props[name];
				// A list made one (多选 → 单选, words): its first; one made a list: itself.
				const kept = coerceValue(type, type === 'multi' ? had : Array.isArray(had) ? (type === 'text' ? had.join(', ') : had[0]) : had);
				if (kept === null || kept === false) delete props[name];
				else props[name] = kept;
			}
			for (const { column, from, to = null } of values) {
				const had = props[column];
				if (Array.isArray(had)) {
					const next = [...new Set(had.map((each) => (each === from ? to : each)).filter((each) => each !== null))];
					if (next.length) props[column] = next;
					else delete props[column];
				} else if (had === from) {
					if (to === null) delete props[column];
					else props[column] = to;
				}
			}
			return props;
		};
		const changed = [];
		for (const row of await this.rows(database)) {
			if (JSON.stringify(change(row.props)) === JSON.stringify(row.props)) continue;
			await this.#rewrite(row.slug, (source) => setFrontmatterProps(source, change(parseArticleSource(source).frontmatter?.props ?? {})));
			changed.push(row.slug);
		}
		return { changed };
	}
}
