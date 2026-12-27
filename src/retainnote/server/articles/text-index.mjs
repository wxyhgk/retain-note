/*
 * The pages' words, kept for ⌘K and the AI's search_pages: read once, then again only for a page whose index.md changed
 * (its size or time), kept on disk between runs, so that a search does not read every page again.
 *
 * After ArcMD (https://github.com/Ciao1019/ArcMD): internal/search/search.go (the snapshot kept by size and time, every
 * word required, the line where most of the words are together for the snippet) and internal/search/cache.go (kept on
 * disk, written atomically, private). Copyright (c) 2026 ArcMD contributors, MIT License (see THIRD_PARTY_NOTICES.md).
 */
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';

import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';
import { watchWrites } from '../files/atomic-write.mjs';
import { t } from '@blog/i18n/index.mjs';
import { cacheFolder } from '../own-names.mjs';

/** Where the index is kept: in the notes' (the browser tests': beside their blog/) .retainnote-cache/. */
export const textIndexFile = (privateRoot) => cacheFolder(privateRoot, 'text-index.json');

/** What is kept on disk changes shape: one of another version is read as none. */
const VERSION = 1;
/** How many files are looked at together. */
const AT_ONCE = 64;
/** The line shown: so long at most, from a little before the first word found when that is far in. */
const SHOWN = 240;
const BEFORE = 30;
/** Times a word is counted in one page at most (a word in every line of an OCR'd book). */
const MOST_COUNTED = 10_000;

/** A line's words as the page shows them: no stars round bold, no link's address, no picture's size (`{width=…}`). */
export function asRead(line) {
	return line
		.replace(/!\[([^\]]*)\]\([^)]*\)(?:\{[^{}]*\})?/gu, '$1')
		.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
		.replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/gu, '$2')
		.replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/gu, '$1$2')
		.replace(/`([^`]+)`/gu, '$1');
}

/** A line found, as read: without the marks that make it a heading, quote or list item. */
const shownLine = (text) => asRead(text.trim().replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/u, '').replace(/^\[[ xX]\]\s+/u, ''));

/** Lower case (as zh-CN's, which is no different from the default's; the locale's own is many times slower). */
const lower = (text) => text.toLowerCase();
const titleOrder = new Intl.Collator('zh-CN', { numeric: true });

/**
 * Whether a word is worth looking for in the text (ArcMD's Worth): two characters, or one that is not a Latin letter
 * or digit (a single Chinese character is a word). A single letter is looked for in titles only.
 */
const worth = (word) => [...word].length >= 2 || /[^\x00-\x7f]/u.test(word);

/** The page's text after its properties, those lines left blank (the lines keep their numbers). */
const bodyOf = (source) => source.replace(/^(?:﻿)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, (block) => block.replace(/[^\n]/gu, ''));

/** One page as kept: when its file was as read (size, time), its title, mark and text. */
function entryOf(slug, source, info) {
	const { title, icon } = articleSummary(source, '');
	return { slug, size: Number(info.size), mtime: String(info.mtimeNs), title, icon, body: bodyOf(source) };
}

/** Index of the first of `starts` after `at` (the line `at` is on, counted from 0). */
function lineAt(starts, at) {
	let low = 0;
	let high = starts.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (starts[middle] <= at) low = middle;
		else high = middle - 1;
	}
	return low;
}

/** Where each word is in `text` (lower case already compared): sorted [start, end) ranges, overlaps joined. */
function rangesIn(text, words) {
	const shown = lower(text);
	if (shown.length !== text.length) return [];
	const ranges = [];
	for (const word of words) for (let at = shown.indexOf(word); at !== -1; at = shown.indexOf(word, at + word.length)) ranges.push([at, at + word.length]);
	ranges.sort((a, b) => a[0] - b[0]);
	const merged = [];
	for (const range of ranges) {
		const last = merged.at(-1);
		if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
		else merged.push(range);
	}
	return merged;
}

/** The line shown, cut round its first word when long, with where the words are in what is shown. */
function snippet(text, words) {
	const ranges = rangesIn(text, words);
	const first = ranges[0]?.[0] ?? 0;
	if (text.length <= SHOWN && first + 20 <= SHOWN) return { text, ranges };
	const from = first > BEFORE + 10 ? first - BEFORE : 0;
	const cut = `${from ? '…' : ''}${text.slice(from, from + SHOWN)}`;
	const shift = from ? 1 - from : 0;
	return { text: cut, ranges: ranges.map(([start, end]) => [start + shift, Math.min(end + shift, cut.length)]).filter(([start, end]) => start >= 0 && end > start) };
}

/** The lines (from 0) that are headings: `#` at their start, not in a fence of code (a comment of a script). */
function headingsOf(entry) {
	if (entry.headings) return entry.headings;
	entry.headings = new Set();
	let fence = '';
	entry.body.split('\n').forEach((line, at) => {
		const mark = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
		if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? '' : mark;
		else if (!fence && /^#{1,6}\s/u.test(line)) entry.headings.add(at);
	});
	return entry.headings;
}

export class ArticleTextIndex {
	/** Per page (its folder name), as last read. */
	#entries = new Map();
	#loaded = false;
	/** Pages told changed (the folder watcher, the RetainNote's own writes) since they were last looked at. */
	#dirty = new Set();
	/** When every page was last looked at; with no watcher, each search looks at every page (only its size and time). */
	#swept = 0;
	#watching = false;
	#refreshing = null;
	#saveTimer = null;
	#saving = Promise.resolve();
	#unwatch = [];

	/**
	 * @param {string} blogRoot
	 * @param {{ cacheFile?: string | null, sweepEvery?: number, saveAfter?: number }} [options] `cacheFile`: where it is
	 * kept between runs (none: not kept). `sweepEvery`: with a watcher, every page is looked at again so often anyway
	 * (ms), for what it missed. `saveAfter`: how long after a change it is written (ms; 0: before the search answers).
	 */
	constructor(blogRoot, { cacheFile = null, sweepEvery = 60_000, saveAfter = 2000 } = {}) {
		this.blogRoot = resolve(blogRoot);
		this.cacheFile = cacheFile;
		this.sweepEvery = sweepEvery;
		this.saveAfter = saveAfter;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { entries: this.#entries, loaded: this.#loaded, dirty: this.#dirty, swept: this.#swept, saving: this.#saving };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#entries = state.entries;
		this.#loaded = state.loaded;
		this.#dirty = state.dirty;
		this.#swept = state.swept;
		this.#saving = state.saving;
	}

	/**
	 * Told of changes by `watcher` (BlogWatcher) and of the RetainNote's own writes at once (atomicWriteText): only the pages
	 * changed are looked at for the next search. Returns the function that stops it.
	 */
	watch(watcher) {
		this.#watching = true;
		const prefix = this.blogRoot + sep;
		this.#unwatch.push(
			watcher.subscribe((changes) => {
				for (const { slug, paths } of changes) if (paths.includes('') || paths.includes('index.md')) this.#dirty.add(slug);
			}),
			watchWrites((path) => {
				if (!path.startsWith(prefix)) return;
				const [slug, file, ...more] = path.slice(prefix.length).split(sep);
				if (file === 'index.md' && !more.length) this.#dirty.add(slug);
			}),
		);
		return () => this.close();
	}

	close() {
		for (const stop of this.#unwatch.splice(0)) stop();
		this.#watching = false;
		clearTimeout(this.#saveTimer);
		this.#saveTimer = null;
	}

	/** How many pages it holds. */
	get size() {
		return this.#entries.size;
	}

	/** The index brought up to date with the disk; one at a time (a search while one runs waits for it). */
	refresh() {
		this.#refreshing ??= this.#refresh().finally(() => {
			this.#refreshing = null;
		});
		return this.#refreshing;
	}

	async #refresh() {
		if (!this.#loaded) {
			await this.#load();
			this.#loaded = true;
		}
		const sweep = !this.#watching || !this.#swept || Date.now() - this.#swept >= this.sweepEvery;
		let changed = false;
		if (sweep) {
			const started = Date.now();
			const told = new Set(this.#dirty);
			this.#dirty.clear();
			let entries = [];
			try {
				entries = await readdir(this.blogRoot, { withFileTypes: true });
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
			}
			const slugs = entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && SLUG_PATTERN.test(entry.name)).map((entry) => entry.name);
			const there = new Set(slugs);
			for (const slug of this.#entries.keys()) {
				if (there.has(slug)) continue;
				this.#entries.delete(slug);
				changed = true;
			}
			for (let at = 0; at < slugs.length; at += AT_ONCE) {
				const results = await Promise.all(slugs.slice(at, at + AT_ONCE).map((slug) => this.#look(slug, told.has(slug))));
				changed ||= results.some(Boolean);
			}
			this.#swept = started;
		} else if (this.#dirty.size) {
			const slugs = [...this.#dirty];
			this.#dirty.clear();
			const results = await Promise.all(slugs.map((slug) => this.#look(slug, true)));
			changed = results.some(Boolean);
		}
		if (changed) await this.#saveSoon();
	}

	/**
	 * One page looked at: read again if its file is not as read before, or it was told changed (`told`: two writes of as
	 * many bytes within one tick of the file's time, some ms on Linux, look the same), forgotten if gone. Whether it changed.
	 */
	async #look(slug, told = false) {
		if (!SLUG_PATTERN.test(slug)) return false;
		const file = join(this.blogRoot, slug, 'index.md');
		const known = this.#entries.get(slug);
		let info;
		try {
			info = await stat(file, { bigint: true });
		} catch (error) {
			if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error;
			return this.#entries.delete(slug);
		}
		if (!told && known && known.size === Number(info.size) && known.mtime === String(info.mtimeNs)) return false;
		let source;
		try {
			source = await readFile(file, 'utf8');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
			return this.#entries.delete(slug);
		}
		this.#entries.set(slug, entryOf(slug, source, info));
		return true;
	}

	async #load() {
		if (!this.cacheFile) return;
		try {
			// Not a link to elsewhere: the notes' text is read only from a file of its own.
			if (!(await lstat(this.cacheFile)).isFile()) return;
			const kept = JSON.parse(await readFile(this.cacheFile, 'utf8'));
			if (kept?.version !== VERSION || !Array.isArray(kept.pages)) return;
			for (const page of kept.pages) {
				if (!page || typeof page.slug !== 'string' || !SLUG_PATTERN.test(page.slug) || typeof page.body !== 'string') continue;
				this.#entries.set(page.slug, { slug: page.slug, size: Number(page.size), mtime: String(page.mtime), title: String(page.title ?? ''), icon: String(page.icon ?? ''), body: page.body });
			}
		} catch {
			// None kept, or not readable: every page is read.
			this.#entries.clear();
		}
	}

	#saveSoon() {
		if (!this.cacheFile) return;
		if (!this.saveAfter) return this.save();
		clearTimeout(this.#saveTimer);
		this.#saveTimer = setTimeout(() => {
			this.#saveTimer = null;
			void this.save().catch(() => {});
		}, this.saveAfter);
		this.#saveTimer.unref?.();
	}

	/** Writes the index where it is kept: whole or not at all (a file written aside, then put in its place), for the author only. */
	save() {
		this.#saving = this.#saving.then(async () => {
			if (!this.cacheFile) return;
			const pages = [...this.#entries.values()].map(({ slug, size, mtime, title, icon, body }) => ({ slug, size, mtime, title, icon, body }));
			await mkdir(dirname(this.cacheFile), { recursive: true });
			// The notes' .retainnote-cache/ out of git even where the notes' own .gitignore does not say so (as the semantic index's).
			const ignore = join(dirname(this.cacheFile), '.gitignore');
			await writeFile(ignore, '*\n', { flag: 'wx' }).catch(() => {});
			const aside = `${this.cacheFile}.${randomUUID()}.tmp`;
			try {
				await writeFile(aside, JSON.stringify({ version: VERSION, pages }), { encoding: 'utf8', mode: 0o600 });
				await rename(aside, this.cacheFile);
			} catch (error) {
				await rm(aside, { force: true }).catch(() => {});
				throw error;
			}
		});
		return this.#saving;
	}

	/** Every page as it is now (`{ slug, title, body }`; `body` with its properties' lines left blank), for passage-search.mjs. */
	async pages() {
		await this.refresh();
		return [...this.#entries.values()].map(({ slug, title, body }) => ({ slug, title: title || t('无标题'), body }));
	}

	/**
	 * The pages that hold every word of `query` (apart by spaces), in the title, the folder name or the text, ignoring
	 * case: those whose title holds them all first, then those with more of them in headings, then those with more of
	 * them on one line, then those with more of them. Each with the lines they are on (the one with most of them first,
	 * cut round them when long) and where they are in each line (`ranges`).
	 */
	async search(query, { limit = 30, perArticle = 3 } = {}) {
		const words = [...new Set((typeof query === 'string' ? lower(query.trim()) : '').split(/\s+/u).filter(Boolean))];
		if (!words.length) return [];
		await this.refresh();
		const inText = words.filter(worth);
		const results = [];
		for (const entry of this.#entries.values()) {
			const found = this.#match(entry, words, inText, perArticle);
			if (found) results.push(found);
		}
		results.sort((a, b) => b.score - a.score || titleOrder.compare(a.title, b.title));
		// The lines shown worked out only for those shown.
		return results.slice(0, limit).map(({ score: _score, matches, ...result }) => ({ ...result, matches: matches() }));
	}

	#match(entry, words, inText, perArticle) {
		const title = entry.title || t('无标题');
		const titleLow = lower(title);
		const inTitle = words.filter((word) => titleLow.includes(word) || entry.slug.includes(word));
		const missing = words.filter((word) => !inTitle.includes(word));
		entry.lower ??= lower(entry.body);
		const text = entry.lower;
		// Every word somewhere: those not in the title, in the text (a single letter is not looked for there).
		if (missing.some((word) => !inText.includes(word) || !text.includes(word))) return null;
		const looked = inText.filter((word) => text.includes(word));
		/** Per line found (from 0): which words are on it (a bit each), how many times. */
		const lines = new Map();
		let count = 0;
		if (looked.length) {
			if (!entry.starts) {
				entry.starts = [0];
				for (let at = entry.body.indexOf('\n'); at !== -1; at = entry.body.indexOf('\n', at + 1)) entry.starts.push(at + 1);
			}
			// Lower case kept the length (it does but for a few letters): a line is where it is in the text.
			const sameLength = text.length === entry.body.length;
			looked.forEach((word, bit) => {
				let times = 0;
				for (let at = text.indexOf(word); at !== -1 && times < MOST_COUNTED; at = text.indexOf(word, at + word.length), times += 1) {
					const line = sameLength ? lineAt(entry.starts, at) : lineAt(entry.starts, Math.min(at, entry.body.length - 1));
					const known = lines.get(line) ?? { words: 0, times: 0 };
					known.words |= 1 << Math.min(bit, 30);
					known.times += 1;
					lines.set(line, known);
				}
				count += times;
			});
		}
		const bits = (mask) => {
			let n = 0;
			for (let rest = mask; rest; rest &= rest - 1) n += 1;
			return n;
		};
		let together = 0;
		let headingWords = 0;
		for (const [line, { words: mask }] of lines) {
			together = Math.max(together, bits(mask));
			if (headingsOf(entry).has(line)) headingWords |= mask;
		}
		const all = missing.length === 0;
		const lineText = (line) => entry.body.slice(entry.starts[line], (entry.starts[line + 1] ?? entry.body.length + 1) - 1).replace(/\r$/u, '');
		const matches = () =>
			[...lines]
				.sort((a, b) => bits(b[1].words) - bits(a[1].words) || a[0] - b[0])
				.slice(0, perArticle)
				.map(([line]) => ({ line: line + 1, ...snippet(shownLine(lineText(line)).slice(0, 4000), looked) }));
		const score = (all ? 1e12 : 0) + inTitle.length * 1e10 + bits(headingWords) * 1e8 + together * 1e6 + Math.min(count, 999_999);
		return { slug: entry.slug, title, icon: entry.icon, inTitle: all, matches, score };
	}
}
