import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { atomicWriteText } from '../files/atomic-write.mjs';

/**
 * 出错记录 (设置 › 维护): what went wrong in RetainNote's pages that nothing caught (an error thrown, a promise rejected
 * with no one waiting, a part of the shell that React gave up drawing), told by the page (page/early-watch.mjs,
 * common/page-errors.ts) and kept in the notes' cache (out of git) for the author, or an AI, to look into. The same
 * error again is counted, not kept twice; only the latest {@link LIMIT} different ones are kept, each cut short.
 */

/** How many different errors are kept, the latest seen. */
export const LIMIT = 100;
const MESSAGE = 1000;
const STACK = 4000;
const TEXT = 300;

/**
 * @typedef {object} PageError
 * @property {string} key what makes two the same: the message and the first line of the stack that says where
 * @property {string} message
 * @property {string} stack
 * @property {string} kind `error` (thrown), `rejection` (a promise), `react` (a part of the shell no longer drawn), `start` (the page did not start)
 * @property {string} where which page (`retainnote`, `window`) and, for a part, which
 * @property {string} page the address it happened at, without the host
 * @property {string} agent the browser (`Tauri` when RetainNote.app's)
 * @property {string} first when it was first seen
 * @property {string} last when it was last seen
 * @property {number} count
 */

const cut = (value, length) => {
	const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
	return text.length > length ? `${text.slice(0, length)}…` : text;
};

/**
 * Where in the code the error was: the first line of its stack naming a file, without what changes from one load of
 * the page to the next (Vite's `?v=…`/`?t=…`, the server's address).
 */
export function errorKey(message, stack) {
	const place = String(stack ?? '')
		.split('\n')
		.map((line) => line.trim())
		.find((line) => /\.(?:m?[jt]sx?|html)\b/u.test(line) || /:\d+:\d+/u.test(line));
	const shortened = (place ?? '').replace(/https?:\/\/[^/\s]+/gu, '').replace(/\?[^:\s)]*/gu, '');
	return `${String(message ?? '').trim()}\n${shortened}`;
}

export class PageErrors {
	/** @type {PageError[]} */
	#entries = [];
	/** @type {Promise<PageError[]> | null} */
	#loaded = null;
	#writing = Promise.resolve();

	/**
	 * @param {string} file where they are kept (the notes' `.retainnote-cache/page-errors.json`)
	 * @param {{ now?: () => Date }} [options]
	 */
	constructor(file, { now = () => new Date() } = {}) {
		this.file = file;
		this.now = now;
	}

	/** Read once (those told meanwhile waiting for it); from then on, as kept here. */
	#read() {
		this.#loaded ??= readFile(this.file, 'utf8').then(
			(text) => {
				const kept = JSON.parse(text);
				this.#entries = Array.isArray(kept?.errors) ? kept.errors.filter((entry) => entry && typeof entry.key === 'string') : [];
				return this.#entries;
			},
			// None yet, or not readable: begun again.
			() => this.#entries,
		).catch(() => this.#entries);
		return this.#loaded.then(() => this.#entries);
	}

	#write() {
		const text = `${JSON.stringify({ errors: this.#entries }, null, '\t')}\n`;
		this.#writing = this.#writing
			.then(async () => {
				await mkdir(dirname(this.file), { recursive: true });
				await atomicWriteText(this.file, text);
			})
			.catch(() => {});
		return this.#writing;
	}

	/**
	 * One told by a page: counted when it was seen before, else kept (the oldest let go past {@link LIMIT}).
	 * @param {{ message?: unknown, stack?: unknown, kind?: unknown, where?: unknown, page?: unknown, agent?: unknown }} told
	 * @returns {Promise<{ kept: boolean, count: number }>}
	 */
	async record(told) {
		const message = cut(told?.message, MESSAGE).trim();
		if (!message) return { kept: false, count: 0 };
		const stack = cut(told.stack, STACK);
		const kind = ['error', 'rejection', 'react', 'start'].includes(String(told.kind)) ? String(told.kind) : 'error';
		const key = errorKey(message, stack);
		const at = this.now().toISOString();
		const entries = await this.#read();
		const index = entries.findIndex((entry) => entry.key === key);
		let entry;
		if (index >= 0) {
			entry = { ...entries[index], last: at, count: entries[index].count + 1, where: cut(told.where, TEXT) || entries[index].where, page: cut(told.page, TEXT) || entries[index].page };
			entries.splice(index, 1);
		} else {
			entry = { key, message, stack, kind, where: cut(told.where, TEXT), page: cut(told.page, TEXT), agent: cut(told.agent, TEXT), first: at, last: at, count: 1 };
		}
		entries.unshift(entry);
		entries.splice(LIMIT);
		await this.#write();
		return { kept: true, count: entry.count };
	}

	/** Those kept, the latest seen first. */
	async list() {
		return [...(await this.#read())];
	}

	/** All let go (清空). */
	async clear() {
		await this.#read();
		this.#entries = [];
		await this.#write();
		return { cleared: true };
	}
}
