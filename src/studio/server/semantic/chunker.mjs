// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/knowledge/chunker.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.

/**
 * A note (or a drive file's words, or a conversation's page) cut into passages for 按意思搜, by its headings:
 *
 * 1. cut at each Markdown heading (`#` to `######`), outside code fences; each part knows the headings it is under
 *    (`## A > ### B`). A text with no heading is one part, under none;
 * 2. a part's paragraphs (split at blank lines; a fence is one paragraph) gathered up to CHUNK_MAX_CHARS a passage;
 * 3. a paragraph longer than that cut at sentence ends (。！？.!? and line ends), each piece taking the last
 *    CHUNK_OVERLAP_CHARS of the one before;
 * 4. a part's last passage shorter than CHUNK_MIN_MERGE_CHARS put with the one before (if they fit together).
 *
 * What a model is given for a passage (chunkEmbeddingInput): where it is (the page's title, its headings), then its
 * words. Before cutting, `embeddingMarkdown` takes out of the Markdown what says nothing to a model (see there).
 */

export const CHUNK_MAX_CHARS = 1500;
export const CHUNK_OVERLAP_CHARS = 100;
export const CHUNK_MIN_MERGE_CHARS = 200;

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/u;
const FENCE = /^\s{0,3}(`{3,}|~{3,})(.*)$/u;

/**
 * Code fences kept as they are written: code and prose a model reads for its meaning. Any other fence (a molecule's
 * xyz, sdf, cube or gjf, a ```job, ```qc, ```energy, a ```widget's page, CSV, JSON…) is numbers and markup to a model,
 * often thousands of lines of them: it is put as one line, `[xyz 水分子]` (its kind and what its first line says), so
 * the passage still says there is a structure there without its coordinates drowning the words around it.
 */
const KEPT_FENCES = new Set(['', 'text', 'txt', 'md', 'markdown', 'python', 'py', 'bash', 'sh', 'zsh', 'shell', 'console', 'js', 'javascript', 'ts', 'typescript', 'tex', 'latex', 'r', 'julia', 'jl', 'c', 'cpp', 'fortran', 'f90', 'rust', 'go', 'java', 'matlab', 'mermaid']);
/** How many lines of a fence kept are given; the rest of a long script says little more about what it is. */
const KEPT_FENCE_LINES = 40;

/**
 * The Markdown a model is given, its meaning kept and its noise taken out:
 *
 * - formulas (`$…$`, `$$…$$`) are kept as written: LaTeX is short, and `\Delta G^\ddagger` means something to models
 *   trained on papers (bge-m3 among them); a passage stripped of them reads as half sentences;
 * - a ```ask fence (what the author asked, on a conversation's page) is their words: kept, unfenced;
 * - fences of structures and data are one line each (KEPT_FENCES); a long script, its first lines;
 * - pictures are their alt text, links their words, HTML comments and `data:` addresses go.
 */
export function embeddingMarkdown(text) {
	const out = [];
	const lines = String(text ?? '').replace(/\r\n?/gu, '\n').split('\n');
	for (let index = 0; index < lines.length; index += 1) {
		const open = FENCE.exec(lines[index]);
		if (!open) {
			out.push(lines[index]);
			continue;
		}
		const marker = open[1];
		const info = open[2].trim();
		const language = info.split(/[\s{]/u, 1)[0].toLowerCase();
		const body = [];
		for (index += 1; index < lines.length; index += 1) {
			const close = FENCE.exec(lines[index]);
			if (close && close[1][0] === marker[0] && close[1].length >= marker.length && !close[2].trim()) break;
			body.push(lines[index]);
		}
		if (language === 'ask') out.push('', ...body, '');
		else if (KEPT_FENCES.has(language)) out.push(`${marker}${info}`, ...body.slice(0, KEPT_FENCE_LINES), ...(body.length > KEPT_FENCE_LINES ? ['…'] : []), marker);
		else {
			const said = (info.slice(language.length).trim() || body.find((line) => line.trim()) || '').trim().slice(0, 60);
			out.push(`[${[language || 'code', said].filter(Boolean).join(' ')}]`);
		}
	}
	return out
		.join('\n')
		.replace(/<!--[\s\S]*?-->/gu, '')
		.replace(/!\[([^\]]*)\]\([^)]*\)(\{[^}]*\})?/gu, (_whole, alt) => alt)
		.replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/gu, '$1')
		.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/gu, '')
		.replace(/\n{3,}/gu, '\n\n');
}

/** The text cut into parts at its headings (fences aside), each with the headings it is under; one part with none. */
function splitSections(text) {
	const sections = [];
	const stack = [];
	let current = { headingPath: '', body: '' };
	let fence = null;
	let math = false;
	let sawHeading = false;
	for (const line of text.split('\n')) {
		const fenced = FENCE.exec(line);
		if (fenced && (!fence || (fenced[1][0] === fence[0] && fenced[1].length >= fence.length && !fenced[2].trim()))) fence = fence ? null : fenced[1];
		// A display formula's lines (`$$` alone on its line, to the next) are no headings either.
		const dollars = !fence && !fenced && /^\s*\$\$/u.test(line) && !/^\s*\$\$.*\S.*\$\$\s*$/u.test(line);
		if (dollars) math = !math;
		const heading = fence || fenced || math || dollars ? null : HEADING.exec(line);
		if (heading) {
			sections.push(current);
			sawHeading = true;
			const level = heading[1].length;
			while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
			stack.push({ level, text: heading[2].trim() });
			current = { headingPath: stack.map((entry) => `${'#'.repeat(entry.level)} ${entry.text}`).join(' > '), body: '' };
			continue;
		}
		current.body += (current.body ? '\n' : '') + line;
	}
	sections.push(current);
	return sawHeading ? sections : [{ headingPath: '', body: text }];
}

/** Text too long for one passage cut at sentence ends, each piece taking the end of the one before. */
function hardSplitBySentence(text, maxChars, overlapChars) {
	const sentences = text.split(/(?<=[。！？.!?\n])/u).filter((sentence) => sentence.length > 0);
	const pieces = [];
	let buffer = '';
	for (const sentence of sentences) {
		// One sentence too long by itself: cut by characters (nothing better to cut at).
		if (sentence.length > maxChars) {
			if (buffer.trim()) {
				pieces.push(buffer);
				buffer = '';
			}
			for (let cursor = 0; cursor < sentence.length; ) {
				const end = Math.min(cursor + maxChars, sentence.length);
				pieces.push(sentence.slice(cursor, end));
				if (end >= sentence.length) break;
				cursor = end - overlapChars;
			}
			continue;
		}
		if (buffer.length + sentence.length > maxChars && buffer.trim()) {
			pieces.push(buffer);
			buffer = buffer.slice(-overlapChars);
		}
		buffer += sentence;
	}
	if (buffer.trim()) pieces.push(buffer);
	return pieces.map((piece) => piece.trim()).filter(Boolean);
}

/** A part's paragraphs (a fence one paragraph, blank lines in it or not), in the order written. */
function paragraphsOf(body) {
	const paragraphs = [];
	let current = [];
	let fence = null;
	for (const line of body.split('\n')) {
		const fenced = FENCE.exec(line);
		if (fenced && (!fence || (fenced[1][0] === fence[0] && fenced[1].length >= fence.length && !fenced[2].trim()))) fence = fence ? null : fenced[1];
		if (!fence && !fenced && !line.trim()) {
			if (current.length) paragraphs.push(current.join('\n').trim());
			current = [];
			continue;
		}
		current.push(line);
	}
	if (current.length) paragraphs.push(current.join('\n').trim());
	return paragraphs.filter(Boolean);
}

/** A part's paragraphs gathered into passages; the last, if short, put with the one before. No overlap between them. */
function sectionChunks(body, maxChars, minChars, overlapChars) {
	const paragraphs = paragraphsOf(body);
	if (!paragraphs.length) return [];
	const blocks = [];
	let buffer = '';
	for (const paragraph of paragraphs) {
		if (paragraph.length > maxChars) {
			if (buffer.trim()) {
				blocks.push(buffer);
				buffer = '';
			}
			blocks.push(...hardSplitBySentence(paragraph, maxChars, overlapChars));
			continue;
		}
		if (buffer.length + paragraph.length + 2 > maxChars && buffer.trim()) {
			blocks.push(buffer);
			buffer = '';
		}
		buffer += (buffer ? '\n\n' : '') + paragraph;
	}
	if (buffer.trim()) {
		const last = blocks[blocks.length - 1];
		if (buffer.trim().length < minChars && last !== undefined && last.length + buffer.length + 2 <= maxChars) blocks[blocks.length - 1] = `${last}\n\n${buffer.trim()}`;
		else blocks.push(buffer);
	}
	return blocks.map((block) => block.trim()).filter(Boolean);
}

/**
 * Markdown as passages, in order. `headings: false`: plain text (a script's `#` lines are not headings), one part.
 * @param {string} text
 * @returns {Array<{ index: number, headingPath: string, content: string }>}
 */
export function chunkMarkdown(text, { headings = true } = {}) {
	if (typeof text !== 'string' || !text.trim()) return [];
	const chunks = [];
	const normalized = text.replace(/\r\n?/gu, '\n');
	for (const section of headings ? splitSections(normalized) : [{ headingPath: '', body: normalized }]) {
		for (const content of sectionChunks(section.body, CHUNK_MAX_CHARS, CHUNK_MIN_MERGE_CHARS, CHUNK_OVERLAP_CHARS)) chunks.push({ headingPath: section.headingPath, content });
	}
	return chunks.map((chunk, index) => ({ index, ...chunk }));
}

/** What a model is given for a passage: the page's title and the headings it is under (those there are), then its words. */
export function chunkEmbeddingInput({ headingPath, content }, title = '') {
	const where = [title.trim(), headingPath].filter(Boolean).join(' > ');
	return where ? `${where}\n\n${content}` : content;
}
