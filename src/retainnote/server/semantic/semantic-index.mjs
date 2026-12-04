import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { chunkEmbeddingInput, chunkMarkdown, embeddingMarkdown } from './chunker.mjs';
import { embedInputs, embeddingsUrl, EmbeddingError } from './embedding-client.mjs';
import { computeIndexPlan, diffChunks } from './index-plan.mjs';
import { SemanticStore } from './semantic-store.mjs';
import { cacheFolder } from '../own-names.mjs';

/**
 * 按意思搜: the notes (blog/), the drive's files as text (drive-text.mjs) and the AI panel's conversations (chats/) cut
 * into passages (chunker.mjs), each given a vector by the model of 设置 › AI › 按意思搜, kept in SQLite
 * (semantic-store.mjs) and searched by a question's vector.
 *
 * Indexing goes one pass at a time, in the background of the RetainNote's server: after an edit (debounced: `schedule`), as
 * the server starts, when the settings change. A pass looks at what each source is now (its size and time, cheap),
 * reads only those changed, and asks the model only for passages whose words are new (index-plan.mjs): typing in one
 * paragraph costs one passage's vector. Those listening (`subscribe`) hear how far it has got.
 *
 * Nothing is indexed until a model is set, and a search then says so; the `retainnote` command searches what the RetainNote's
 * server has indexed, and never indexes itself (two processes asking the model for the same passages).
 */

/** Changes with the way passages are cut: an index of the old way is made again. */
const CHUNKING = 'c1';
/** The most of a source's words indexed (a book's PDF: its first ~200 passages). */
const MAX_SOURCE_CHARS = 300_000;
/** How long the drive's words are taken as they are before it is looked through again. */
const DRIVE_STALE_MS = 5 * 60_000;
const CHAT_ID = /^chat-\d{8}-\d{6}(-\d+)?$/u;
/** Drive files whose words are Markdown, with headings (the others' `#` lines are a script's comments). */
const MARKDOWN_TEXT = new Set(['.md', '.markdown', '.docx', '.pptx', '.xlsx', '.xlsm', '.xls', '.ods']);

/** Where the index is kept: the notes' `.retainnote-cache/` (out of git), as the browser tests' beside their blog. */
export const semanticIndexFile = (privateRoot) => cacheFolder(privateRoot, 'semantic-index.sqlite');

const sha1 = (text) => createHash('sha1').update(text).digest('hex');

/** A page's title and the text after its properties. */
function pageParts(source) {
	const front = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(source);
	const said = front ? /^title:[ \t]*(.*)$/mu.exec(front[1])?.[1]?.trim() ?? '' : '';
	let title = said;
	if (/^".*"$/u.test(said)) {
		try {
			title = JSON.parse(said);
		} catch {
			title = said.slice(1, -1);
		}
	} else if (/^'.*'$/u.test(said)) title = said.slice(1, -1).replaceAll("''", "'");
	return { title, body: front ? source.slice(front[0].length) : source };
}

/** One line of a passage, for a list: its words without Markdown's marks, spaces made one. */
export function passageLine(content, length = 240) {
	const line = content
		.replace(/^#{1,6}\s+/gmu, '')
		.replace(/[*_`>~]+/gu, '')
		.replace(/\s+/gu, ' ')
		.trim();
	return line.length > length ? `${line.slice(0, length)}…` : line;
}

/** The last heading of `## A > ### B`: `B`. */
export const lastHeading = (path) => (path ? path.slice(path.lastIndexOf('>') + 1).replace(/^\s*#+\s*/u, '').trim() : '');

export class SemanticIndex {
	/**
	 * @param {object} options
	 * @param {string} options.file the SQLite file (semanticIndexFile)
	 * @param {{ config(): Promise<{ baseUrl: string, model: string, apiKey: string, configured: boolean }> }} options.settings
	 * @param {string | null} [options.blogRoot] the pages; none: not indexed (the `retainnote` command only searches)
	 * @param {string | null} [options.chatsRoot] the conversations
	 * @param {import('../drive/drive-text.mjs').DriveText | null} [options.driveText] the drive's words
	 * @param {typeof fetch} [options.fetchImpl]
	 * @param {number} [options.delay] how long after the last edit a pass begins
	 */
	constructor({ file, settings, blogRoot = null, chatsRoot = null, driveText = null, fetchImpl = globalThis.fetch, delay = 2000, warn = () => {} }) {
		this.file = file;
		this.settings = settings;
		this.blogRoot = blogRoot;
		this.chatsRoot = chatsRoot;
		this.driveText = driveText;
		this.fetchImpl = fetchImpl;
		this.delay = delay;
		this.warn = warn;
		/** How far indexing is: off (no model set), idle, indexing (`done` of `total` sources); the last pass's error. */
		this.progress = { state: 'idle', done: 0, total: 0, error: null };
		/** How many passages have been sent to the model, all told (for the tests: what an edit cost). */
		this.embedded = 0;
		this.listeners = new Set();
		this.store = null;
		this.timer = null;
		this.running = null;
		this.again = false;
		this.closed = false;
		this.driveLooked = 0;
	}

	/** Calls `listener` with the progress each time it changes; returns the function that stops it. */
	subscribe(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	#set(change) {
		const next = { ...this.progress, ...change };
		if (JSON.stringify(next) === JSON.stringify(this.progress)) return;
		this.progress = next;
		for (const listener of this.listeners) listener(this.progress);
	}

	/** The store, opened once; a Node without node:sqlite says so. */
	async #open() {
		if (this.store) return this.store;
		try {
			this.store = await SemanticStore.open(this.file);
		} catch (error) {
			throw Object.assign(new Error(t('这个 Node 打不开按意思搜的索引（要有 node:sqlite，Node 22.13 以上）：{message}', { message: error instanceof Error ? error.message : String(error) })), { statusCode: 503 });
		}
		return this.store;
	}

	/** A pass in `wait` ms (the server's default after an edit), the timer begun again by each edit before then. */
	schedule(wait = this.delay) {
		if (this.closed) return;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.refresh().catch((error) => this.warn(error instanceof Error ? error.message : String(error))), wait);
		this.timer.unref?.();
	}

	/** A pass now (or, one running, another once it is over); resolves when the index is as the notes are. */
	refresh() {
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = (async () => {
			try {
				do {
					this.again = false;
					await this.#pass();
				} while (this.again && !this.closed);
			} finally {
				this.running = null;
			}
		})();
		return this.running;
	}

	/** Everything forgotten and indexed again (another model, or the author asked). */
	async rebuild() {
		const store = await this.#open();
		await this.running?.catch(() => {});
		store.clear();
		return this.refresh();
	}

	/** Every source there is now, with what changes when it does (its size and time), and how to read it. */
	async #scan() {
		const rows = [];
		const stamp = async (file) => {
			const info = await stat(file).catch(() => null);
			return info?.isFile() ? `${CHUNKING}:${info.size}:${Math.round(info.mtimeMs)}` : null;
		};
		const markdownFile = async (kind, id, file) => {
			const fingerprint = await stamp(file);
			if (!fingerprint) return;
			rows.push({
				sourceId: `${kind}:${id}`,
				kind,
				path: id,
				fingerprint,
				async read() {
					const { title, body } = pageParts(await readFile(file, 'utf8'));
					return { title, markdown: embeddingMarkdown(body.slice(0, MAX_SOURCE_CHARS)), headings: true };
				},
			});
		};
		const folders = async (root) => (root ? (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name) : []);
		for (const slug of await folders(this.blogRoot)) await markdownFile('page', slug, join(this.blogRoot, slug, 'index.md'));
		for (const id of (await folders(this.chatsRoot)).filter((name) => CHAT_ID.test(name))) await markdownFile('chat', id, join(this.chatsRoot, id, 'index.md'));
		if (this.driveText) {
			// The drive looked through again now and then, in the background: its words, once read, bring another pass.
			if (Date.now() - this.driveLooked > DRIVE_STALE_MS) {
				this.driveLooked = Date.now();
				void this.driveText.refresh().then(() => this.schedule(0), () => {});
			}
			const { root, files } = await this.driveText.texts();
			for (const { path, stamp: version } of files) {
				rows.push({
					sourceId: `drive:${path}`,
					kind: 'drive',
					path,
					fingerprint: `${CHUNKING}:${version}`,
					read: async () => {
						const text = (await this.driveText.text(root, path)).slice(0, MAX_SOURCE_CHARS);
						const markdown = MARKDOWN_TEXT.has(extname(path).toLowerCase());
						// PDFs' layout (columns of spaces) is not words.
						return { title: path.slice(path.lastIndexOf('/') + 1), markdown: markdown ? embeddingMarkdown(text) : text.replace(/[ \t]{2,}/gu, ' '), headings: markdown };
					},
				});
			}
		}
		return rows;
	}

	async #pass() {
		const config = await this.settings.config();
		if (!config.configured) {
			this.#set({ state: 'off', done: 0, total: 0, error: null });
			return;
		}
		const store = await this.#open();
		// Another model's vectors are not comparable with this one's: all of it again.
		const model = `${embeddingsUrl(config.baseUrl)}|${config.model}`;
		if (store.state('model') !== model) {
			store.clear();
			store.setState('model', model);
		}
		const plan = computeIndexPlan(await this.#scan(), store.sources());
		store.removeSources(plan.toDelete);
		if (!plan.toIndex.length) {
			this.#set({ state: 'idle', done: 0, total: 0, error: null });
			return;
		}
		this.#set({ state: 'indexing', done: 0, total: plan.toIndex.length, error: null });
		let error = null;
		for (const [done, row] of plan.toIndex.entries()) {
			if (this.closed) return;
			try {
				await this.#index(store, row, config);
			} catch (failed) {
				const message = failed instanceof Error ? failed.message : String(failed);
				// The service not there, or the key or model wrong: the rest would fail the same; tried again next pass.
				if (failed instanceof EmbeddingError && failed.connection) {
					error = message;
					break;
				}
				store.markError({ ...row, title: row.path }, message);
			}
			this.#set({ done: done + 1 });
		}
		this.#set({ state: 'idle', done: 0, total: 0, error });
	}

	/** One source indexed anew: its passages now, those with the same words keeping their vectors. */
	async #index(store, row, config) {
		const { title, markdown, headings } = await row.read();
		const source = { sourceId: row.sourceId, kind: row.kind, title: title || row.path, path: row.path, fingerprint: row.fingerprint };
		const chunks = chunkMarkdown(markdown, { headings }).map((chunk) => {
			const input = chunkEmbeddingInput(chunk, title);
			return { ...chunk, input, inputKey: sha1(input) };
		});
		const { reusable, toEmbed } = diffChunks(store.chunksOf(row.sourceId), chunks, (chunk) => chunk.inputKey);
		if (toEmbed.length) {
			const { vectors } = await embedInputs(config, toEmbed.map((index) => chunks[index].input), { fetchImpl: this.fetchImpl });
			toEmbed.forEach((index, at) => (reusable[index] = vectors[at]));
			this.embedded += toEmbed.length;
		}
		if (this.closed) return;
		store.replaceSource(source, chunks.map((chunk, index) => ({ headingPath: chunk.headingPath, content: chunk.content, inputKey: chunk.inputKey, embedding: reusable[index] })));
	}

	/** Whether a model is set, how far indexing is, how much is indexed. */
	async describe() {
		const config = await this.settings.config();
		const base = { configured: config.configured, model: config.model, ...this.progress, state: config.configured ? this.progress.state : 'off' };
		// No model and no index yet: none made only to say it is empty (it would be a folder in the notes for nothing).
		if (!this.store && !config.configured && !existsSync(this.file)) return { ...base, available: true, sources: 0, chunks: 0, failed: 0, firstError: null };
		try {
			return { ...base, available: true, ...(await this.#open()).counts() };
		} catch (error) {
			return { ...base, available: false, error: error instanceof Error ? error.message : String(error), sources: 0, chunks: 0, failed: 0, firstError: null };
		}
	}

	/**
	 * The passages nearest in meaning to `query`, the nearest first: each with where it is (a page's folder name and
	 * heading, a drive file's path, a conversation's id) and its words. By default, searches pages and drive files; pass
	 * `['chat']` to search conversations explicitly, or a list of kinds to search another combination.
	 * @param {string} query
	 * @param {{ limit?: number, kinds?: string[] | null }} [options]
	 */
	async search(query, { limit = 20, kinds = ['page', 'drive'] } = {}) {
		const config = await this.settings.config();
		const asked = String(query ?? '').trim();
		const about = () => ({ configured: config.configured, indexing: this.progress.state === 'indexing', done: this.progress.done, total: this.progress.total });
		if (!config.configured || !asked) return { ...about(), results: [] };
		const store = await this.#open();
		// Not yet indexed with this model (just changed): nothing to compare with until the pass that is on its way.
		if (store.state('model') !== `${embeddingsUrl(config.baseUrl)}|${config.model}`) {
			if (this.blogRoot) this.schedule(0);
			return { ...about(), indexing: true, results: [] };
		}
		const { vectors } = await embedInputs(config, [asked], { fetchImpl: this.fetchImpl }).catch((error) => {
			throw Object.assign(error, { statusCode: 502 });
		});
		let hits;
		try {
			hits = store.search(vectors[0], { limit, kinds: kinds?.length ? kinds : ['page', 'drive'] });
		} catch (error) {
			if (error?.code !== 'DIMS') throw error;
			throw Object.assign(new Error(t('索引是用另一个向量模型建的：在 设置 › AI › 按意思搜 里点「重建索引」')), { statusCode: 409 });
		}
		const results = hits.map((hit) => ({
			kind: hit.kind,
			...(hit.kind === 'page' ? { slug: hit.path } : hit.kind === 'drive' ? { path: hit.path } : { chat: hit.path }),
			title: hit.title,
			headingPath: hit.headingPath,
			heading: lastHeading(hit.headingPath),
			passage: hit.content,
			score: Math.round(hit.score * 10_000) / 10_000,
		}));
		return { ...about(), results };
	}

	close() {
		this.closed = true;
		clearTimeout(this.timer);
		const store = this.store;
		this.store = null;
		// A pass at work finishes its source first (the file closed under it would fail it).
		void (this.running ?? Promise.resolve()).catch(() => {}).finally(() => store?.close());
	}
}
