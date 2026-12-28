/*
 * The passages of the pages that best answer a question in words (for an AI: search_passages), without a model:
 * each block of a page (with the heading it is under) scored as BM25 does, by how rare each word of the question is
 * among the pages and how often the block has it; Chinese in pairs of characters (bigrams), so 「怎么确认过渡态」 finds
 * 「过渡态的确认」; the title, the heading and the question's words together worth more.
 *
 * Ported from ArcMD (https://github.com/Ciao1019/ArcMD): internal/spacefs/tools.go (Search, searchTokens,
 * splitQueryTerms, tokenWeight). Copyright (c) 2026 ArcMD contributors, MIT License (see THIRD_PARTY_NOTICES.md).
 */

/** Characters too common in Chinese to be a word alone, nor a pair of them (ArcMD's cjkStopRunes, one by one). */
const STOP = new Set('的了是在有和与及或把被让给对从向到于着过吗呢吧啊呀么什么怎么为什么哪些哪个哪里多少'); // i18n-ignore: matched in the text
/**
 * Those that end a run of characters: particles, never inside a term. Not 过、对、有… as ArcMD has it: they are in
 * terms (过渡态, 对称性), whose pairs are kept.
 */
const BREAK = new Set('的了吗呢吧啊呀么'); // i18n-ignore: matched in the text
/** Question words, taken out before anything (怎么确认过渡态 → 确认过渡态). */
const ASKING = /什么|怎么样?|为什么|哪些|哪个|哪里|多少|如何/gu;
const CJK = /[\p{Script=Han}぀-ヿ가-힯]/u;
const WORD = /[\p{L}\p{N}_-]/u;
/** Lines of a passage given back at most. */
const SHOWN_LINES = 6;
/** Passages of one page at most, when others match too. */
const PER_PAGE = 3;

/** Markdown's marks taken out of a line: links to their words, bold, code. */
const plain = (text) =>
	text
		.replace(/<[^>]+>/gu, '')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
		.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/gu, '$2')
		.replace(/\[\[([^\]]+)\]\]/gu, '$1')
		.replace(/\*\*|__|~~|==|`/gu, '');

/** The words looked for: Latin words of two letters or more (or a digit), Chinese runs whole (up to 6) and in pairs. */
export function searchTokens(query) {
	const clean = plain(query).toLowerCase().replace(ASKING, ' ');
	const out = [];
	const add = (token) => {
		const trimmed = token.trim();
		if (trimmed && !out.includes(trimmed)) out.push(trimmed);
	};
	let word = [];
	let cjk = [];
	const flushWord = () => {
		if (word.length >= 2 || (word.length === 1 && /\p{N}/u.test(word[0]))) add(word.join(''));
		word = [];
	};
	const flushCjk = () => {
		if (cjk.length === 1) {
			if (!STOP.has(cjk[0])) add(cjk[0]);
		} else if (cjk.length >= 2) {
			if (cjk.length <= 6) add(cjk.join(''));
			for (let at = 0; at + 1 < cjk.length; at += 1) {
				if (STOP.has(cjk[at]) && STOP.has(cjk[at + 1])) continue;
				add(cjk[at] + cjk[at + 1]);
			}
		}
		cjk = [];
	};
	for (const char of clean) {
		if (CJK.test(char)) {
			flushWord();
			if (BREAK.has(char)) flushCjk();
			else cjk.push(char);
		} else if (WORD.test(char)) {
			flushCjk();
			word.push(char);
		} else {
			flushWord();
			flushCjk();
		}
	}
	flushWord();
	flushCjk();
	if (!out.length && clean.trim()) add(clean);
	return out;
}

/** The question's own words, apart by spaces and punctuation (all of them in a passage are worth more). */
function queryTerms(query) {
	return [...new Set(plain(query).toLowerCase().split(/[\s,，。！？；：、()（）[\]【】"'“”‘’/|]+/u).filter(Boolean))];
}

/** A longer word says more than a shorter one: a single character least. */
const weight = (token) => {
	const length = [...token].length;
	return length >= 3 ? 1.35 : length === 2 ? 1 : 0.55;
};

const count = (text, token) => {
	let times = 0;
	for (let at = text.indexOf(token); at !== -1; at = text.indexOf(token, at + token.length)) times += 1;
	return times;
};

/**
 * A page's blocks (lines apart by blank ones; a fence of code one block), each with the heading it is under, its lines
 * counted from 1. A heading alone is not a block of its own when the page has others (it is theirs).
 */
function blocksOf(body) {
	const lines = body.split('\n');
	const blocks = [];
	let section = '';
	/** The block being gathered: its first line and the heading it is under; none (0) between blocks. */
	let from = 0;
	let under = '';
	let fence = '';
	const open = (number) => {
		if (from) return;
		from = number;
		under = section;
	};
	const close = (to, heading = false) => {
		if (from && to >= from) blocks.push({ from, to, section: under, heading });
		from = 0;
	};
	lines.forEach((line, index) => {
		const number = index + 1;
		const mark = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
		if (fence) {
			if (mark && mark[0] === fence[0] && mark.length >= fence.length) {
				fence = '';
				close(number);
			}
			return;
		}
		if (mark) {
			close(number - 1);
			open(number);
			fence = mark;
			return;
		}
		const heading = /^#{1,6}\s+(.*)$/u.exec(line);
		if (heading) {
			close(number - 1);
			section = plain(heading[1]).trim();
			open(number);
			close(number, true);
			return;
		}
		// What says the heading under it is a toggle heading: no words of the page (remark-toggle-headings.mjs).
		if (!line.trim() || /^\s*<!--\s*toggle\s*-->\s*$/u.test(line)) close(number - 1);
		else open(number);
	});
	close(lines.length);
	const bodies = blocks.filter((block) => !block.heading);
	return { lines, blocks: bodies.length ? bodies : blocks };
}

/**
 * The passages of `pages` (`{ slug, title, body }`) that best answer `query`, best first: at most `limit`, at most 3 of
 * one page while others match too. Each with its page, the heading it is under, its lines (`from`, `to`, counted in
 * the whole file: `body` has its properties' lines left blank) and their words (the first few lines).
 */
export function searchPassages(pages, query, { limit = 10 } = {}) {
	const tokens = searchTokens(query);
	if (!tokens.length) return [];
	const phrase = plain(query).toLowerCase().trim();
	// A short, uninterrupted Han query has its entire phrase as the first token
	// and bigrams after it. An isolated prefix is weak evidence for such a query.
	const minimumMatches = /^\p{Script=Han}{3,6}$/u.test(phrase) && tokens[0] === phrase
		? Math.ceil((tokens.length - 1) * 2 / 3)
		: 0;
	const terms = queryTerms(query);
	const documents = pages.map((page) => ({ page, low: page.body.toLowerCase(), titleLow: `${page.title} ${page.slug}`.toLowerCase() }));
	const frequency = new Map(tokens.map((token) => [token, 0]));
	for (const { low, titleLow } of documents) for (const token of tokens) if (low.includes(token) || titleLow.includes(token)) frequency.set(token, frequency.get(token) + 1);
	const total = Math.max(1, documents.length);
	const idf = (token) => Math.log(1 + (total - frequency.get(token) + 0.5) / (frequency.get(token) + 0.5));

	const hits = [];
	for (const { page, low, titleLow } of documents) {
		// Not one word of the question in it: none of its blocks need looking at.
		if (!tokens.some((token) => low.includes(token))) continue;
		let titleBoost = 0;
		for (const token of tokens) if (titleLow.includes(token)) titleBoost += 1.2 * Math.max(0.35, idf(token));
		if ([...phrase].length >= 2 && titleLow.includes(phrase)) titleBoost += 3;
		const { lines, blocks } = blocksOf(page.body);
		for (const { from, to, section } of blocks) {
			const words = lines.slice(from - 1, to).map(plain).join('\n');
			if (!words.trim()) continue;
			const bodyLow = words.toLowerCase();
			const sectionLow = section.toLowerCase();
			const length = Math.max(24, [...bodyLow].length);
			let score = 0;
			let matched = 0;
			for (const token of tokens) {
				const times = count(bodyLow, token);
				const inSection = Boolean(sectionLow) && sectionLow.includes(token);
				if (!times && !inSection) continue;
				matched += 1;
				const rarity = Math.max(0.25, idf(token));
				if (times) score += rarity * ((times * 2.2) / (times + 1.2 * (0.35 + 0.65 * (length / 120)))) * weight(token);
				if (inSection) score += rarity * 0.9 * weight(token);
			}
			if (matched < minimumMatches) continue;
			if ([...phrase].length >= 2 && bodyLow.includes(phrase)) score += 4.5;
			if (terms.length > 1) {
				const together = terms.filter((term) => bodyLow.includes(term) || sectionLow.includes(term) || titleLow.includes(term)).length;
				if (together === terms.length) score += 3.5;
				else if (together > 1) score += together * 0.8;
			}
			if (score <= 0) continue;
			score += titleBoost * 0.65;
			if (matched >= 2) score *= 1 + 0.12 * Math.min(matched, 6);
			hits.push({ page, from, to, section, score });
		}
	}
	hits.sort((a, b) => b.score - a.score || a.page.slug.localeCompare(b.page.slug) || a.from - b.from);
	const pagesFound = new Set(hits.map((hit) => hit.page.slug));
	const perPage = new Map();
	const picked = [];
	for (const hit of hits) {
		if (picked.length >= limit) break;
		const already = perPage.get(hit.page.slug) ?? 0;
		if (pagesFound.size > 1 && already >= PER_PAGE) continue;
		perPage.set(hit.page.slug, already + 1);
		picked.push(hit);
	}
	return picked.map(({ page, from, to, section, score }) => {
		const lines = page.body.split('\n').slice(from - 1, Math.min(to, from + SHOWN_LINES - 1));
		return {
			slug: page.slug,
			title: page.title,
			...(section && section !== page.title ? { heading: section } : {}),
			from,
			to,
			text: lines.join('\n') + (to - from + 1 > SHOWN_LINES ? `\n…（还有 ${to - from + 1 - SHOWN_LINES} 行，用 read_page 读）` : ''), // i18n-ignore: for the AI
			score: Math.round(score * 100) / 100,
		};
	});
}
