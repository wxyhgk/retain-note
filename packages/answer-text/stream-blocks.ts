/**
 * An answer's words as they stream in, cut into what may be let out now and what may not yet: each line once it has
 * ended (a paragraph's, a list's item, a table's row, a heading, a quote), a fenced code block or a block formula once
 * it is closed. What is still being written (the line not ended, a code block or a formula not closed) is `pending`.
 * The server lets an answer out by these blocks (docs/backend-render.md): never half a line, never half a table's row,
 * never a formula without its end.
 *
 * Deterministic and stable: the same words cut the same way; and the words with more after them cut into the same
 * blocks first (what was let out is never taken back or changed), the new ones after. A long code block (more than
 * `codeLines` lines) is let out a line at a time once it is that long (`inCode`: its opening fence and first lines,
 * then each line, then its closing fence), so a long program does not hold the answer up; a long formula likewise
 * (`mathLines`, `inMath`).
 *
 * The kinds are read from each line and those before it (never after): hints of what a line is, not the Markdown's
 * parse (a line `| a | b |` is a `table-row` before its table is known to be one). Line endings are kept as written
 * (`\r\n` too: the rule `line-endings`, rules.ts, makes them `\n`). Nothing here knows the DOM.
 */

export type StreamBlockKind = 'blank' | 'paragraph' | 'heading' | 'list-item' | 'quote' | 'table-row' | 'rule' | 'code' | 'math';

export type StreamBlock = {
	kind: StreamBlockKind;
	/** As written, its line ending(s) with it. */
	text: string;
	/** Where it is in the words given. */
	start: number;
	end: number;
	/** A part of a long code block let out a line at a time (`part`: its opening fence and first lines, a line, its closing fence). */
	inCode?: true;
	/** A part of a long block formula let out a line at a time. */
	inMath?: true;
	part?: 'open' | 'line' | 'close';
	/** A code block's language (its fence's first word), lower case. */
	language?: string;
	/** `final`: a code block or formula the answer never closed (the rest of it). */
	unclosed?: true;
};

export type SplitOptions = {
	/** The answer is over: what is left is let out too (a line without its end; a code block never closed, `unclosed`). */
	final?: boolean;
	/** A code block longer than this many lines is let out a line at a time. */
	codeLines?: number;
	/** A block formula longer than this many lines is let out a line at a time. */
	mathLines?: number;
};

export type Split = {
	complete: StreamBlock[];
	/** What is not let out yet: always the words given after the last complete block. */
	pending: string;
	/** Within a code block or a formula not closed yet, at the end of the words given. */
	open?: 'code' | 'math';
};

export const CODE_LINES = 12;
export const MATH_LINES = 20;

type Region = {
	type: 'code' | 'math';
	start: number;
	/** How it closes: a fence of `char` at least `size` long; `$$` ending a line; `\]`. */
	close: { fence: { char: string; size: number } } | { dollars: true } | { bracket: true };
	language?: string;
	lines: number;
	linewise: boolean;
};

/** What contains a line (a quote's `>`, the space before it) taken off. */
const inner = (line: string) => line.replace(/^(?:[ \t]*>)*[ \t]*/u, '');
/** A list's marker taken off too (`- ```js`: a code block in an item). */
const innerOfItem = (line: string) => inner(line).replace(/^(?:[-*+]|\d{1,9}[.)])[ \t]+/u, '');

/** The region a line opens, if it does: a fence (```, ~~~), `$$`, `\[`; or a formula of one line (`$$x$$`, `\[x\]`). */
function opening(line: string): Omit<Region, 'start' | 'lines' | 'linewise'> | 'math-line' | null {
	const words = innerOfItem(line);
	const fence = /^(`{3,}|~{3,})(.*)$/u.exec(words);
	if (fence) {
		const [, marks = '', info = ''] = fence;
		// ```` ```a``` ```` on a line: code in the line, not a block.
		if (marks[0] === '`' && info.includes('`')) return null;
		const language = /^[ \t]*([^\s{]+)/u.exec(info)?.[1]?.toLowerCase();
		return { type: 'code', close: { fence: { char: marks[0]!, size: marks.length } }, ...(language ? { language } : {}) };
	}
	if (/^\$\$(?!\$)/u.test(words)) {
		const after = words.slice(2);
		return after.trim() && /\$\$[ \t]*$/u.test(after) ? 'math-line' : { type: 'math', close: { dollars: true } };
	}
	if (words.startsWith('\\[')) return words.slice(2).includes('\\]') ? 'math-line' : { type: 'math', close: { bracket: true } };
	return null;
}

function closes(region: Region, line: string): boolean {
	const words = inner(line);
	if ('fence' in region.close) {
		const { char, size } = region.close.fence;
		const fence = /^(`+|~+)[ \t]*$/u.exec(words);
		return Boolean(fence && fence[1]![0] === char && fence[1]!.length >= size);
	}
	if ('dollars' in region.close) return /\$\$[ \t]*$/u.test(words);
	return words.includes('\\]');
}

const BLANK = /^[ \t]*$/u;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/u;
const SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/u;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u;
const QUOTE = /^[ \t]*>/u;
const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/u;
const ROW = /^[ \t]*\|/u;
const DELIMITER_ROW = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/u;

/** What a line is, by it and the lines before it: `last`, the last line not blank; `blank`, whether the one just before was. */
function kindOf(line: string, last: StreamBlockKind | null, blank: boolean): StreamBlockKind {
	if (BLANK.test(line)) return 'blank';
	if (HEADING.test(line)) return 'heading';
	// `Title` then `===` or `---`: the line under a heading.
	if (last === 'paragraph' && !blank && SETEXT.test(line)) return 'heading';
	if (RULE.test(line)) return 'rule';
	if (QUOTE.test(line)) return 'quote';
	if (ITEM.test(line)) return 'list-item';
	if (ROW.test(line) || DELIMITER_ROW.test(line) || (last === 'table-row' && !blank && line.includes('|'))) return 'table-row';
	// An item's lines after its first: run on (no blank before), or indented under it.
	if (last === 'list-item' && (!blank || /^(?: {2,}|\t)/u.test(line))) return 'list-item';
	if (last === 'quote' && !blank) return 'quote';
	return 'paragraph';
}

/** The words so far cut into the blocks that may be let out (`complete`) and the rest (`pending`). */
export function splitStream(text: string, options: SplitOptions = {}): Split {
	const final = options.final ?? false;
	const codeLines = Math.max(1, options.codeLines ?? CODE_LINES);
	const mathLines = Math.max(1, options.mathLines ?? MATH_LINES);
	const complete: StreamBlock[] = [];
	let released = 0;
	let last: StreamBlockKind | null = null;
	let blank = false;
	let region: Region | null = null;
	const emit = (block: Omit<StreamBlock, 'text' | 'start'> & { end: number }) => {
		complete.push({ ...block, text: text.slice(released, block.end), start: released });
		released = block.end;
	};
	const flags = (region: Region) => (region.type === 'code' ? { inCode: true as const } : { inMath: true as const });
	const regionOf = (region: Region) => ({ kind: region.type, ...(region.language ? { language: region.language } : {}) });

	for (let at = 0; at < text.length; ) {
		const newline = text.indexOf('\n', at);
		const ended = newline >= 0;
		if (!ended && !final) break;
		const end = ended ? newline + 1 : text.length;
		const line = text.slice(at, end).replace(/\r?\n$/u, '').replace(/\r$/u, '');

		if (region) {
			if (closes(region, line)) {
				emit({ ...regionOf(region), end, ...(region.linewise ? { ...flags(region), part: 'close' as const } : {}) });
				last = region.type;
				blank = false;
				region = null;
			} else if (!ended) {
				// The answer over within it: the rest let out below, as never closed.
				break;
			} else {
				region.lines += 1;
				if (!region.linewise && region.lines > (region.type === 'code' ? codeLines : mathLines)) {
					emit({ ...regionOf(region), end: at, ...flags(region), part: 'open' });
					region.linewise = true;
				}
				if (region.linewise) emit({ ...regionOf(region), end, ...flags(region), part: 'line' });
			}
			at = end;
			continue;
		}

		const opened = opening(line);
		if (opened === 'math-line') {
			emit({ kind: 'math', end });
			last = 'math';
			blank = false;
		} else if (opened) {
			region = { ...opened, start: at, lines: 0, linewise: false };
			if (!ended) break;
		} else {
			const kind = kindOf(line, last, blank);
			emit({ kind, end });
			if (kind === 'blank') blank = true;
			else {
				last = kind;
				blank = false;
			}
		}
		at = end;
	}

	if (final && region && released < text.length) emit({ ...regionOf(region), end: text.length, ...(region.linewise ? flags(region) : {}), unclosed: true });
	const pending = text.slice(released);
	return { complete, pending, ...(region && !final ? { open: region.type } : {}) };
}

/**
 * A splitter fed the answer's words as they come (`push`), giving the blocks let out since it was last asked; `end`, the
 * rest once the answer is over. Each time it cuts the whole of what it has (splitStream: stable, so the blocks it gave
 * are the first of those it finds again).
 */
export function streamSplitter(options: Omit<SplitOptions, 'final'> = {}) {
	let words = '';
	let given = 0;
	let over = false;
	const next = (final: boolean): StreamBlock[] => {
		over = final;
		const { complete } = splitStream(words, { ...options, final });
		const out = complete.slice(given);
		given = complete.length;
		return out;
	};
	return {
		push(chunk: string): StreamBlock[] {
			words += chunk;
			return next(false);
		},
		end(): StreamBlock[] {
			return next(true);
		},
		/** What is not let out yet (none once it is over). */
		get pending(): string {
			return splitStream(words, { ...options, final: over }).pending;
		},
	};
}
