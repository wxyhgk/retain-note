/**
 * Where each top-level field of a page's YAML is in the text, so that one can be changed with the others left byte for
 * byte. By YAML's own rules for where a value ends, not by what a key may look like: a line that is not indented starts
 * a field, whatever it says, unless it is blank, a comment, an item of a list (`- `), or inside a quoted string or a
 * `[…]` / `{…}` that has not closed yet. It values nothing: reading the properties is the YAML parser's (schemas.mjs).
 */

type Line = { start: number; contentEnd: number; end: number };

export type YamlField = {
	/** The key without its quotes; null for a line that is no `key:`. */
	name: string | null;
	/** The key as written, with its colon. */
	key: string;
	start: number;
	/** Where its last line ends: the blanks and comments after it are not its own. */
	end: number;
	/** Where the next field starts, or the end. */
	next: number;
	/** The comment beside its value, '' for none. */
	comment: string;
	/** The line ending of its first line. */
	eol: string;
	/** Lines go with it that cannot be its value (`title: a`, then `  b: c`): it is not to be written over. */
	unclear: boolean;
	/** It ends in block text (`|`, `>`), which what is put after it could become part of; `keep`: blank lines too (`|+`). */
	blockText: 'keep' | 'clip' | null;
};

function linesOf(source: string): Line[] {
	return [...source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/gu)]
		.filter((match) => match[0] !== '')
		.map((match) => ({ start: match.index, contentEnd: match.index + match[1]!.length, end: match.index + match[0].length }));
}

/** Just past the quote closing the string that opens at `at`; -1 when none does. */
function quotedEnd(source: string, at: number): number {
	const quote = source[at]!;
	for (let index = at + 1; index < source.length; index += 1) {
		if (quote === '"' && source[index] === '\\') index += 1;
		else if (source[index] === quote) {
			if (quote === "'" && source[index + 1] === "'") index += 1;
			else return index + 1;
		}
	}
	return -1;
}

/** Just past the bracket closing the `[…]` or `{…}` that opens at `at`; -1 when none does. */
function flowEnd(source: string, at: number): number {
	const closing: string[] = [];
	// Whether a value may start here: a quote anywhere else is a character of the text it is in (`it's`).
	let fresh = true;
	for (let index = at; index < source.length; index += 1) {
		const character = source[index]!;
		if (/\s/u.test(character)) continue;
		if (character === '#' && /\s/u.test(source[index - 1]!)) {
			while (index + 1 < source.length && !/[\r\n]/u.test(source[index + 1]!)) index += 1;
		} else if (fresh && (character === '"' || character === "'")) {
			const end = quotedEnd(source, index);
			if (end < 0) return -1;
			// `"a":"b"`: after a quoted key, the colon needs no space.
			fresh = source[end] === ':';
			index = fresh ? end : end - 1;
		} else if (character === '[' || character === '{') {
			closing.push(character === '[' ? ']' : '}');
			fresh = true;
		} else if (character === ']' || character === '}') {
			if (closing.pop() !== character) return -1;
			if (!closing.length) return index + 1;
			fresh = false;
		} else if (fresh && (character === '&' || character === '!')) {
			// An anchor or a tag: the value is still to come.
			while (index + 1 < source.length && !/[\s,[\]{}]/u.test(source[index + 1]!)) index += 1;
		} else {
			fresh = character === ',' || (character === ':' && /[\s,[\]{}]/u.test(source[index + 1] ?? ' '));
		}
	}
	return -1;
}

/** Before a key or a value: its anchor, its tag. */
const DECORATION = /^(?:[&!][^ \t]*(?:[ \t]+|$))+/u;
const BLOCK_TEXT = /^[|>](?:([1-9])[+-]?|[+-]([1-9])?)?[ \t]*(?:[ \t]#.*)?$/u;
const COMMENT = /(?:^|[ \t])(#.*)$/u;

const commentIn = (text: string): string => COMMENT.exec(text)?.[1]!.trimEnd() ?? '';

/** The key a field's first line starts with, as named and as written. */
function keyOf(content: string): { name: string; key: string } | null {
	const lead = DECORATION.exec(content)?.[0].length ?? 0;
	const quote = content[lead];
	if (quote === '"' || quote === "'") {
		const end = quotedEnd(content, lead);
		const colon = end < 0 ? null : /^[ \t]*:(?=\s|$)/u.exec(content.slice(end));
		if (!colon) return null;
		const written = content.slice(lead, end);
		let name = written.slice(1, -1).replaceAll("''", "'");
		if (quote === '"') {
			try {
				name = JSON.parse(written) as string;
			} catch {
				// An escape JSON has not (`\x41`): no key of ours is written so.
				name = written;
			}
		}
		return { name, key: content.slice(0, end + colon[0].length) };
	}
	const plain = /^(.*?)[ \t]*:(?=\s|$)/u.exec(content.slice(lead));
	if (!plain || !plain[1] || /[ \t]#/u.test(plain[1])) return null;
	return { name: plain[1], key: content.slice(0, lead + plain[0].length) };
}

type Scanned = {
	/** The last line it takes. */
	line: number;
	/** `none`: nothing on the line but what a value goes under; `whole`: a value, which nothing can follow. */
	value: 'none' | 'whole';
	comment: string;
	blockText: YamlField['blockText'];
	/** The column of the last key or `-`: text under it goes on while it is further in. */
	column: number;
};

/** What starts at `at` on line `index`, to the end of the last line it takes; `top`: right after a field's own key. */
function scan(source: string, lines: Line[], index: number, at: number, column: number, top: boolean): Scanned {
	const line = lines[index]!;
	const indentOf = (each: Line): number => /^[ \t]*/u.exec(source.slice(each.start, each.contentEnd))![0].length;
	const blank = (each: Line): boolean => indentOf(each) === each.contentEnd - each.start;
	const whole = (last: number, comment: string, blockText: YamlField['blockText'] = null): Scanned => ({ line: last, value: 'whole', comment, blockText, column });

	for (;;) {
		while (at < line.contentEnd && /[ \t]/u.test(source[at]!)) at += 1;
		const rest = source.slice(at, line.contentEnd);
		if (!rest || rest.startsWith('#')) return { line: index, value: 'none', comment: rest.trimEnd(), blockText: null, column };
		if (!top && /^[-?:](?:[ \t]|$)/u.test(rest)) {
			column = at - line.start;
			at += 1;
			continue;
		}
		const decoration = DECORATION.exec(rest);
		if (decoration) {
			at += decoration[0].length;
			continue;
		}

		const block = BLOCK_TEXT.exec(rest);
		if (block) {
			const given = Number(block[1] ?? block[2] ?? 0);
			let indent = given ? column + given : 0;
			let last = index;
			for (let next = index + 1; next < lines.length; next += 1) {
				if (blank(lines[next]!)) continue;
				const own = indentOf(lines[next]!);
				indent ||= Math.max(own, column + 1);
				if (own < indent) break;
				last = next;
			}
			return whole(last, commentIn(rest), /^[|>]\d?\+/u.test(rest) ? 'keep' : 'clip');
		}

		if (/^["'[{]/u.test(rest)) {
			const end = /^["']/u.test(rest) ? quotedEnd(source, at) : flowEnd(source, at);
			const last = end < 0 ? -1 : lines.findIndex((each) => end <= each.contentEnd);
			const after = end < 0 ? '' : source.slice(end, lines[last]!.contentEnd);
			if (last === index && !top && /^[ \t]*:(?:[ \t]|$)/u.test(after)) {
				column = at - line.start;
				at = end + after.indexOf(':') + 1;
				continue;
			}
			if (end >= 0 && /^[ \t]*(?:[ \t]#.*)?$/u.test(after)) return whole(last, commentIn(after));
			// Never closed, or closed by another field's quote: wrong, and it goes no further than its line.
			return whole(index, last === index ? commentIn(after) : '');
		}

		const comment = commentIn(rest);
		const text = comment ? rest.slice(0, rest.search(/[ \t]#/u)) : rest;
		const colon = /:(?=[ \t]|$)/u.exec(text);
		if (colon && !top) {
			column = at - line.start;
			at += colon.index + 1;
			continue;
		}
		if (colon || comment) return whole(index, comment);
		// Plain text goes on over the lines further in, to a comment.
		let last = index;
		for (let next = index + 1; next < lines.length; next += 1) {
			const each = lines[next]!;
			if (blank(each)) continue;
			const more = source.slice(each.start + indentOf(each), each.contentEnd);
			const said = more.replace(/[ \t]#.*$/u, '');
			if (indentOf(each) <= column || more.startsWith('#') || /:(?:[ \t]|$)/u.test(said)) break;
			last = next;
			if (said !== more) return whole(last, commentIn(more));
		}
		return whole(last, '');
	}
}

/** The fields, in order; null when the top is not a list of `key:` lines (`{…}`, `? key`, all of it indented). */
export function yamlFields(source: string): YamlField[] | null {
	const lines = linesOf(source);
	const fields: YamlField[] = [];
	let field: YamlField | null = null;
	let value: Scanned['value'] = 'none';
	let column = 0;

	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index]!;
		const content = source.slice(line.start, line.contentEnd);
		if (/^[ \t]*(?:#|$)/u.test(content)) continue;

		if (/^(?:[ \t]|-(?:[ \t]|$))/u.test(content)) {
			// It goes with the field above.
			if (!field) return null;
			if (value === 'whole') {
				field.unclear = true;
				field.blockText = null;
			} else {
				const found = scan(source, lines, index, line.start, column, false);
				index = found.line;
				column = found.column;
				field.blockText = found.blockText;
			}
			field.end = lines[index]!.end;
			continue;
		}

		if (/^(?:[[{]|\?(?:[ \t]|$))/u.test(content)) return null;
		const key = keyOf(content);
		if (field) field.next = line.start;
		field = { name: key?.name ?? null, key: key?.key ?? '', start: line.start, end: line.end, next: source.length, comment: '', eol: source.slice(line.contentEnd, line.end), unclear: false, blockText: null };
		fields.push(field);
		value = 'whole';
		column = 0;
		if (!key) continue;
		const found = scan(source, lines, index, line.start + key.key.length, 0, true);
		index = found.line;
		value = found.value;
		field.end = lines[index]!.end;
		field.comment = found.comment;
		field.blockText = found.blockText;
	}
	return fields;
}
