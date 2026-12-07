import { remarkCjkAutolinkBoundary } from './cjk-autolink.ts';

/**
 * Bare links in an AI's answer that end where the Chinese around them begins. GFM ends a bare address only at a space,
 * and Chinese has none: in `见https://a.com/x。然后…` the link took `。然后…` too, and two addresses joined by a word
 * (`https://a.com/x和https://b.com/y`) were one link. Here such a link is cut at the first Chinese punctuation mark, and
 * where a Chinese letter is followed by another address; a Chinese letter inside a path stays (a wiki page's name:
 * `https://zh.wikipedia.org/wiki/首页`). Only links written as their address are cut, never `[words](address)`.
 *
 * For answers only (ai-streamdown.tsx, the server's answer-html.mjs): an article is read as the editor reads it
 * (@blog/markdown/syntax.mjs), and the editor's parser has no such rule.
 */

// From Kettu: src/renderer/src/features/session/markdown/glued-links.ts (adapted: cuts at Chinese punctuation too, as
// @streamdown/cjk's autolink boundary does, which RetainNote does not use; trimLink and linkParts from Kettu's
// composer/chips.ts).

type MdNode = { type: string; value?: string; url?: string; title?: string | null; children?: MdNode[] };

/** A Chinese, Japanese or Korean letter. */
const CJK_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Punctuation or a symbol of Chinese writing: `。，、；：！？（）「」《》【】…——“”` and the full-width forms. */
const CJK_PUNCTUATION = /[‐-‧　-〿︐-︟︰-﹏＀-￯]/u;
const PUNCTUATION_OR_SYMBOL = /[\p{P}\p{S}\s]/u;
const SCHEME = /^https?:\/\//iu;
const NEXT_SCHEME = /https?:\/\//giu;
/** What ends a sentence after a link, never the link's own (Kettu's chips.ts). */
const SENTENCE_END = /[.,;:!?>'"]/u;
const OPENER: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const count = (text: string, char: string) => text.split(char).length - 1;

/** A link without what ends the sentence around it, or a bracket it did not open. */
export function trimLink(url: string): string {
	let end = url.length;
	for (;;) {
		const last = url[end - 1] ?? '';
		const kept = url.slice(0, end);
		if (SENTENCE_END.test(last)) end--;
		else if (last in OPENER && count(kept, OPENER[last]!) < count(kept, last)) end--;
		else return kept;
	}
}

/** Whether `url` is a web address with a host. */
function isAddress(url: string): boolean {
	if (!SCHEME.test(url)) return false;
	try {
		return new URL(url).hostname !== '';
	} catch {
		return false;
	}
}

const isCjkPunctuation = (char: string) => CJK_PUNCTUATION.test(char) && PUNCTUATION_OR_SYMBOL.test(char);

/** Where the address starting at `from` in `written` ends: at Chinese punctuation, or after a letter glued to the next address. */
function addressEnd(written: string, from: number): number {
	for (let at = from + 1; at < written.length; at++) {
		const char = written[at]!;
		if (isCjkPunctuation(char)) return at;
		if (CJK_LETTER.test(char) && SCHEME.test(written.slice(at + 1))) return at;
	}
	return written.length;
}

export type LinkPart = { link: string; written: string } | { text: string };

/**
 * A bare address as written (`written`; `url`: what it links to, `http://www.…` for `www.…`) cut into links and the
 * words between them; null when it is one link as it is.
 */
export function cutAddress(written: string, url = written): LinkPart[] | null {
	const prefix = url.endsWith(written) ? url.slice(0, url.length - written.length) : '';
	const parts: LinkPart[] = [];
	const words = (text: string) => {
		if (!text) return;
		const last = parts.at(-1);
		if (last && 'text' in last) last.text += text;
		else parts.push({ text });
	};
	let from = 0;
	let first = true;
	while (from < written.length) {
		const end = addressEnd(written, from);
		const raw = written.slice(from, end);
		const kept = trimLink(raw);
		const href = (first ? prefix : '') + kept;
		if (kept && isAddress(href)) parts.push({ link: href, written: kept });
		else words(kept);
		words(raw.slice(kept.length));
		first = false;
		if (end >= written.length) break;
		NEXT_SCHEME.lastIndex = end;
		const next = NEXT_SCHEME.exec(written);
		if (!next) {
			words(written.slice(end));
			break;
		}
		words(written.slice(end, next.index));
		from = next.index;
	}
	const only = parts[0];
	if (parts.length === 1 && only && 'link' in only && only.written === written) return null;
	return parts;
}

/** A link written as its address (`https://…`, `www.…`), not `[words](address)`. */
function bareAddress(node: MdNode): string | null {
	const only = node.children?.[0];
	if (node.type !== 'link' || node.children?.length !== 1 || only?.type !== 'text' || !only.value) return null;
	const url = node.url ?? '';
	if (url !== only.value && url !== `http://${only.value}`) return null;
	return only.value;
}

/** The remark plugin: each bare address that runs into Chinese cut (`cutAddress`). */
export function remarkCjkLinks() {
	const visit = (node: MdNode): void => {
		if (!node.children || node.type === 'link' || node.type === 'linkReference') return;
		node.children = node.children.flatMap((child): MdNode[] => {
			const written = bareAddress(child);
			const parts = written === null ? null : cutAddress(written, child.url);
			if (!parts) {
				visit(child);
				return [child];
			}
			return parts.map((part): MdNode => ('link' in part ? { type: 'link', url: part.link, title: null, children: [{ type: 'text', value: part.written }] } : { type: 'text', value: part.text }));
		});
	};
	return visit;
}

/** What an answer is read with after articleSyntax: where its bare links end (remark-gfm's tokenizer patched, then cut). */
export const answerLinkSyntax = [remarkCjkAutolinkBoundary, remarkCjkLinks];
