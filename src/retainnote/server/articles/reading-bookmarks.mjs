import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 书签 in the margin (reading/bookmarks.ts): places in articles the author wants to come back to, a top-level block
 * each. The reader's, not the article's: kept in the RetainNote's settings (.retainnote-settings.json, `readingBookmarks`),
 * never in the Markdown, so marking a place changes no file. Each is `{ slug, block, excerpt, label, created }`: the
 * block by its index among the article's top-level blocks, and its excerpt (the start of its text), which finds it
 * again when the article was edited elsewhere (reading/bookmark-model.ts). An article renamed takes its bookmarks along
 * (ArticleRepository's `renamed`).
 *
 * After ArcMD's bookmarks (internal/space/bookmark.go, internal/app/bookmarks.go; MIT, Copyright (c) 2026 ArcMD
 * contributors).
 */

const KEY = 'readingBookmarks';
/** As long as an excerpt (80 characters and the ellipsis) or a label may be, kept: more is cut. */
const TEXT_LIMIT = 200;
const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u;

/** @typedef {{ slug: string, block: number, excerpt: string, label: string, created: string }} ReadingBookmark */

/** @returns {ReadingBookmark | null} */
function clean(entry, slug = entry?.slug) {
	if (!entry || typeof entry !== 'object') return null;
	if (typeof slug !== 'string' || !SLUG.test(slug)) return null;
	const block = Number(entry.block);
	if (!Number.isInteger(block) || block < 0) return null;
	const created = typeof entry.created === 'string' && entry.created ? entry.created.slice(0, 40) : null;
	if (!created) return null;
	const text = (value) => (typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : '');
	return { slug, block, excerpt: text(entry.excerpt), label: text(entry.label).trim(), created };
}

export class ReadingBookmarks {
	/** @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json) */
	constructor(settingsFile) {
		this.settingsFile = settingsFile;
	}

	/** Every bookmark, of every article, oldest first. @returns {Promise<ReadingBookmark[]>} */
	async list() {
		const saved = (await readSettings(this.settingsFile))[KEY];
		return Array.isArray(saved) ? saved.map((entry) => clean(entry)).filter(Boolean) : [];
	}

	/**
	 * The bookmarks of one article, as the page has them now (added, taken away, named, their blocks found again): in
	 * place of those kept for it. The others' are left as they are. @returns {Promise<ReadingBookmark[]>} the article's
	 */
	async setFor(slug, bookmarks) {
		if (typeof slug !== 'string' || !SLUG.test(slug)) throw Object.assign(new Error(t('页面名不对')), { statusCode: 400 });
		if (!Array.isArray(bookmarks)) throw Object.assign(new Error(t('书签要是一个列表')), { statusCode: 400 });
		const mine = [];
		for (const entry of bookmarks) {
			const kept = clean(entry, slug);
			if (kept && !mine.some((other) => other.created === kept.created)) mine.push(kept);
		}
		// None, and none kept: nothing to write (not even a settings file made for it).
		if (!mine.length && !(await this.list()).some((entry) => entry.slug === slug)) return mine;
		await updateSettings(this.settingsFile, (settings) => {
			const all = Array.isArray(settings[KEY]) ? settings[KEY] : [];
			const others = all.filter((entry) => entry?.slug !== slug);
			const next = [...others, ...mine];
			if (next.length) settings[KEY] = next;
			else delete settings[KEY];
			return settings;
		});
		return mine;
	}

	/** An article given another folder name: its bookmarks follow it. */
	async renamed(from, to) {
		if (from === to) return;
		const all = await this.list();
		if (!all.some((entry) => entry.slug === from)) return;
		await updateSettings(this.settingsFile, (settings) => {
			if (!Array.isArray(settings[KEY])) return settings;
			settings[KEY] = settings[KEY].map((entry) => (entry?.slug === from ? { ...entry, slug: to } : entry));
			return settings;
		});
	}
}
