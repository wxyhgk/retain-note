import { createHash } from 'node:crypto';

import { hashText } from '@blog/answer-text/hash.ts';
import { RULES_VERSION } from '@blog/answer-text/rules.ts';
import { AnswerHtmlCache } from './answer-html-cache.mjs';
import { renderAnswerHtml } from './answer-html.mjs';
import { resolveAnswerMacros } from './answer-macros.mjs';

const MAX_IDS = 16;
const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const PAGE_INDEX_TTL = 5_000;

export const answerHtmlVersion = (text) => `r1.${RULES_VERSION}.${hashText(text)}`;

function pageKey(pages) {
	return createHash('sha256').update(JSON.stringify(pages)).digest('hex');
}

function completedMessageIds(items, state) {
	const complete = new Set();
	let answers = [];
	let turn = null;
	const finish = (atEnd = false) => {
		const legacyTurn = !turn?.turn;
		if (turn && (turn.turn?.endedAt || (legacyTurn && (!atEnd || ['idle', 'saved', 'closed', 'failed'].includes(state))))) {
			for (const message of answers) complete.add(message.id);
		}
		answers = [];
	};
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) {
			finish(false);
			turn = item;
		} else if (item.kind === 'message') answers.push(item);
	}
	finish(true);
	return complete;
}

/** Renders only completed answers. HTML is private, disposable and always backed by the original Markdown. */
export class AnswerRendering {
	#pages = null;
	#pagesAt = 0;

	constructor({ articles, cacheDirectory, render = renderAnswerHtml, cache = null, pageIndexTtl = PAGE_INDEX_TTL } = {}) {
		if (!articles || typeof articles.list !== 'function' || typeof articles.readMacros !== 'function') throw new TypeError('AnswerRendering needs articles.list and articles.readMacros');
		this.articles = articles;
		this.render = render;
		this.cache = cache ?? new AnswerHtmlCache(cacheDirectory);
		this.pageIndexTtl = pageIndexTtl;
	}

	async #pageRefs() {
		if (this.#pages && Date.now() - this.#pagesAt < this.pageIndexTtl) return this.#pages;
		const listed = await this.articles.list();
		this.#pages = listed.map(({ slug, title, icon }) => ({ slug, title, ...(icon ? { icon } : {}) }));
		this.#pagesAt = Date.now();
		return this.#pages;
	}

	/** Returns up to sixteen validated, completed answers, newest first when ids are omitted. */
	async renderFor(session, requestedIds = null) {
		if (!session || !Array.isArray(session.items)) throw Object.assign(new Error('Conversation is invalid'), { statusCode: 400 });
		const completed = completedMessageIds(session.items, session.state);
		const byId = new Map(session.items.filter((item) => item.kind === 'message' && completed.has(item.id)).map((item) => [item.id, item]));
		let ids;
		if (requestedIds === null || requestedIds === undefined) ids = [...byId.keys()].slice(-8).reverse();
		else {
			if (!Array.isArray(requestedIds) || requestedIds.length > MAX_IDS || requestedIds.some((id) => typeof id !== 'string')) throw Object.assign(new Error('Answer item IDs are invalid'), { statusCode: 400 });
			ids = [...new Set(requestedIds)];
		}
		if (ids.some((id) => !byId.has(id))) throw Object.assign(new Error('Only completed answer items can be rendered'), { statusCode: 409 });
		const pages = await this.#pageRefs();
		const pagesHash = pageKey(pages);
		const macros = await resolveAnswerMacros(session.items, { readArticle: (slug) => this.articles.readMacros(slug), messageIds: new Set(ids) });
		const output = [];
		let totalBytes = 0;
		for (const id of ids) {
			const item = byId.get(id);
			const resolved = macros.get(id);
			if (!item || !resolved) continue;
			const htmlVersion = answerHtmlVersion(item.text);
			const key = JSON.stringify([id, htmlVersion, resolved.macrosHash, pagesHash]);
			let html = await this.cache.get(key);
			if (html === null) {
				html = this.render(item.text, { macros: { ...resolved.macros }, macrosHash: resolved.macrosHash, pages, htmlVersion, answerId: item.id });
				await this.cache.put(key, html);
			}
			const bytes = Buffer.byteLength(html);
			if (totalBytes + bytes > MAX_BATCH_BYTES) break;
			totalBytes += bytes;
			output.push({ id, html, htmlVersion });
		}
		return { answers: output };
	}
}
