// From Ramet: packages/web/src/emoji-search.ts (AGPL-3.0; see THIRD_PARTY_NOTICES.md).

/**
 * Chinese search in the emoji picker. @emoji-mart/data names and keywords are English: 「火箭」 finds nothing. The
 * Chinese words (emoji-zh.json: CLDR's Chinese names and tags, from emojibase-data, MIT, by Ramet's
 * scripts/build-emoji-zh.mjs) are put into each emoji's keywords as the picker loads its data.
 *
 * emoji-mart matches the start of each comma-separated word (`search.indexOf(',' + query)`), so a whole word is not
 * enough: 「箭」 would not find 「火箭」. Each word is put in with all its endings (火箭, 箭); a name with spaces or colons
 * in it (「区域指标 A」) is cut into pieces first.
 */

export interface EmojiMartData {
	emojis: Record<string, { keywords?: string[]; skins: Array<{ unified?: string }> }>;
}

/** The Chinese words: `{ code points (as hexKey has them): [name, ...tags] }`. */
export type ZhKeywords = Record<string, string[]>;

/** An emoji's code points as the words are keyed: lower case, without fe0f (the variation selector). */
export function hexKey(unified: string): string {
	return unified
		.toLowerCase()
		.split('-')
		.filter((part) => part !== 'fe0f')
		.join('-');
}

/** A word and all its endings (the caller's Set drops the repeats). */
export function suffixes(term: string): string[] {
	const chars = Array.from(term);
	return chars.map((_, at) => chars.slice(at).join(''));
}

/** The Chinese words put into `data.emojis[*].keywords`, in place; `data` returned. An emoji the words lack: as it was. */
export function addZhKeywords<T extends EmojiMartData>(data: T, zh: ZhKeywords): T {
	for (const emoji of Object.values(data.emojis)) {
		const unified = emoji.skins[0]?.unified;
		const terms = unified ? zh[hexKey(unified)] : undefined;
		if (!terms) continue;
		const added = new Set<string>();
		for (const term of terms) {
			for (const piece of term.split(/[\s,:：，、]+/u)) {
				if (piece) for (const ending of suffixes(piece)) added.add(ending);
			}
		}
		emoji.keywords = [...(emoji.keywords ?? []), ...added];
	}
	return data;
}

/**
 * The first emoji (one grapheme: 👨‍👩‍👧 is one) of what was typed or pasted as the icon; empty when there is none. The
 * blog takes an icon of at most 16 UTF-16 units: longer, none.
 */
export function firstEmoji(text: string): string {
	const trimmed = text.trim();
	if (!trimmed) return '';
	const first = typeof Intl.Segmenter === 'function' ? (new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)[Symbol.iterator]().next().value?.segment ?? '') : [...trimmed][0] ?? '';
	return first.length <= 16 ? first : '';
}
