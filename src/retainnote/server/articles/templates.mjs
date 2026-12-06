import { constants } from 'node:fs';
import { mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveInside } from '../../../articles/bundle-paths.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * Page templates, as SiYuan's and Notion's: `templates/<id>.md` at the project's root (in git), each a page's body to
 * start from, with a few lines of its own at the top:
 *
 *     ---
 *     name: 计算记录
 *     description: 体系、方法、输入、结果、问题
 *     title: '{{date}} 计算记录'
 *     tags: [计算记录]
 *     ---
 *
 * In it (the body and the title) `{{date}}` (2026-10-29), `{{time}}` (14:03), `{{datetime}}`, `{{year}}`, `{{month}}`,
 * `{{day}}`, `{{weekday}}` (星期四) and `{{title}}` (the new page's) are filled in; `tags` are the new page's.
 *
 * Besides the author's, the RetainNote's own (内置模板, `builtin-templates/`, for a researcher's notes): read-only,
 * listed after the author's with `builtin: true` and an id `builtin:<name>`, never written into the notes unless one is
 * copied there to be changed (复制为我的模板). From Ramet: packages/web/src/templates-builtin.ts (its built-in
 * templates beside a space's own; 周报、读书笔记、项目计划 after its, the rest written here).
 */

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const BUILTIN = 'builtin:';
/** The RetainNote's own templates, in the order they are listed. */
const BUILTINS = ['experiment', 'literature', 'group-meeting', 'weekly', 'reading', 'project'];
const BUILTIN_FOLDER = fileURLToPath(new URL('./builtin-templates/', import.meta.url));
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']; // i18n-ignore: written into the page

class TemplateError extends Error {
	constructor(message, statusCode = 400) {
		super(message);
		this.statusCode = statusCode;
	}
}

/** A template's own lines (`key: value`, a value quoted or not) and its body. */
export function parseTemplate(source) {
	const text = String(source).replace(/^﻿/u, '');
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(text);
	const fields = {};
	for (const line of (match?.[1] ?? '').split(/\r?\n/u)) {
		const field = /^([a-z]+):\s*(.*)$/u.exec(line.trim());
		if (field) fields[field[1]] = field[2].replace(/^(['"])(.*)\1$/u, '$2');
	}
	// `tags: [组会, 周报]` (or without the brackets): each a word.
	const tags = (fields.tags ?? '')
		.replace(/^\[(.*)\]$/u, '$1')
		.split(/[,，]/u)
		.map((tag) => tag.trim().replace(/^(['"])(.*)\1$/u, '$2'))
		.filter(Boolean);
	return { name: fields.name ?? '', description: fields.description ?? '', title: fields.title ?? '', tags, body: match ? text.slice(match[0].length) : text };
}

/** `text` with its `{{…}}` filled in, for a page made at `now` called `title`. */
export function fillTemplate(text, { now = new Date(), title = '' } = {}) {
	const two = (number) => String(number).padStart(2, '0');
	const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
	const time = `${two(now.getHours())}:${two(now.getMinutes())}`;
	const values = {
		date,
		time,
		datetime: `${date} ${time}`,
		year: String(now.getFullYear()),
		month: two(now.getMonth() + 1),
		day: two(now.getDate()),
		weekday: `星期${WEEKDAYS[now.getDay()]}`, // i18n-ignore: written into the page
		title,
	};
	return String(text).replace(/\{\{\s*([a-z]+)\s*\}\}/gu, (whole, key) => values[key] ?? whole);
}

export class ArticleTemplates {
	static forNotes(notesRoot, testBlogRoot = null) {
		return new ArticleTemplates(testBlogRoot ? resolve(testBlogRoot, '.retainnote-templates') : resolve(notesRoot, 'templates'));
	}

	/** @param {string} folder where the author's templates are (`templates/`) */
	constructor(folder) {
		this.folder = folder;
	}

	#file(id) {
		if (typeof id !== 'string' || !ID.test(id)) throw new TemplateError(t('模板的名字无效'));
		return resolveInside(this.folder, `${id}.md`);
	}

	/** A template's text: the author's (`templates/<id>.md`) or the RetainNote's own (`builtin:<name>`). */
	async #source(id) {
		const builtin = typeof id === 'string' && id.startsWith(BUILTIN) ? id.slice(BUILTIN.length) : null;
		if (builtin !== null && !BUILTINS.includes(builtin)) throw new TemplateError(t('没有模板「{id}」', { id }), 404);
		try {
			const path = builtin === null ? this.#file(id) : resolveInside(BUILTIN_FOLDER, `${builtin}.md`);
			const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
			try {
				if (!(await handle.stat()).isFile()) throw new TemplateError(t('没有模板「{id}」', { id }), 404);
				return await handle.readFile('utf8');
			} finally {
				await handle.close();
			}
		} catch (error) {
			if (error?.code === 'ENOENT' || error?.code === 'ELOOP') throw new TemplateError(t('没有模板「{id}」', { id }), 404);
			throw error;
		}
	}

	/**
	 * Every template: `{ id, name, description, title, builtin }`, the author's by name, then the RetainNote's own in
	 * their order.
	 */
	async list() {
		let names = [];
		try {
			names = await readdir(this.folder, { withFileTypes: true });
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		const found = [];
		for (const entry of names) {
			if (!entry.isFile()) continue;
			const { name } = entry;
			const id = name.replace(/\.md$/u, '');
			if (id === name || !ID.test(id)) continue;
			try {
				const { name: shown, description, title } = parseTemplate(await this.#source(id));
				found.push({ id, name: shown || id, description, title, builtin: false });
			} catch (error) {
				if (!(error instanceof TemplateError && error.statusCode === 404)) throw error;
			}
		}
		found.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN') || left.id.localeCompare(right.id));
		for (const name of BUILTINS) {
			const id = `${BUILTIN}${name}`;
			const { name: shown, description, title } = parseTemplate(await this.#source(id));
			found.push({ id, name: shown || name, description, title, builtin: true });
		}
		return found;
	}

	/** One template, filled in for a page made now: its title (the one given, else the template's), its tags and its body. */
	async render(id, { title = '', now = new Date(), useNameAsTitle = false } = {}) {
		const template = parseTemplate(await this.#source(id));
		const filledTitle = title || fillTemplate(template.title, { now }) || (useNameAsTitle ? template.name || id : '');
		return { id, name: template.name || id, title: filledTitle, tags: template.tags, body: fillTemplate(template.body, { now, title: filledTitle }) };
	}

	/**
	 * 复制为我的模板: one of the RetainNote's own copied, as it is (its `{{…}}` not filled in), into the author's
	 * templates/ to be changed there; a new file named after it (`weekly.md`, `weekly-1.md`…), never one written over.
	 */
	async copy(id) {
		if (typeof id !== 'string' || !id.startsWith(BUILTIN)) throw new TemplateError(t('只能复制内置模板'));
		const source = await this.#source(id);
		const base = id.slice(BUILTIN.length);
		await mkdir(this.folder, { recursive: true });
		const existing = new Set((await readdir(this.folder)).map((file) => file.replace(/\.md$/u, '')));
		let copied = base;
		for (let number = 1; existing.has(copied); number += 1) copied = `${base}-${number}`;
		await writeFile(this.#file(copied), source, { flag: 'wx' });
		return { id: copied, name: parseTemplate(source).name || copied };
	}

	/**
	 * A page's body kept as a template called `name` (存为模板): a new file, never one written over. Its pictures and
	 * files stay the page's (their links would not lead anywhere from another page), so they are left out.
	 */
	async save(name, body) {
		const shown = String(name ?? '').trim();
		if (!shown || shown.length > 60 || /[\r\n]/u.test(shown)) throw new TemplateError(t('模板要有一个名字（一行，60 字以内）'));
		const kept = String(body ?? '').replace(/^\s*!\[[^\]]*\]\(\.\/(?:img|assets)\/[^)]*\)\s*$/gmu, '').replace(/\n{3,}/gu, '\n\n').trim();
		await mkdir(this.folder, { recursive: true });
		const existing = new Set((await readdir(this.folder)).map((file) => file.replace(/\.md$/u, '')));
		let id = 'template';
		for (let number = 1; existing.has(id); number += 1) id = `template-${number}`;
		await writeFile(this.#file(id), `---\nname: ${shown}\n---\n\n${kept}\n`, { flag: 'wx' });
		return { id, name: shown };
	}
}
