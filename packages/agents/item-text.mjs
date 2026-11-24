import { t } from '@blog/i18n/index.mjs';

/**
 * The words of a conversation's items, worked on alone (no session needed): its title from what was first said
 * (`titleFrom`), a passage around words searched for (`passageOf`), a file's change kept as the change (`trimmedDiff`).
 */

/** Lines kept around a change in a diff kept, and of the change itself at most (the panel shows the change). */
const DIFF_AROUND = 3;

const DIFF_LINES = 400;

/**
 * A file's change (ACP's diff: its text before and after) as kept: the lines changed and a few around them, not the
 * whole file twice; a change longer than DIFF_LINES, its start and how many more. Anything else as it is.
 */
export function trimmedDiff(content) {
	if (content?.type !== 'diff' || typeof content.newText !== 'string') return content;
	const old = typeof content.oldText === 'string' ? content.oldText.split('\n') : null;
	const next = content.newText.split('\n');
	const before = old ?? [];
	let head = 0;
	while (head < before.length && head < next.length && before[head] === next[head]) head += 1;
	let tail = 0;
	while (tail < before.length - head && tail < next.length - head && before[before.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
	const from = Math.max(0, head - DIFF_AROUND);
	const part = (lines) => {
		const kept = lines.slice(from, Math.min(lines.length, lines.length - tail + DIFF_AROUND));
		return kept.length > DIFF_LINES + 2 * DIFF_AROUND ? [...kept.slice(0, DIFF_LINES), t('…（还有 {count} 行）', { count: kept.length - DIFF_LINES })] : kept;
	};
	const cutNew = part(next);
	if (from === 0 && cutNew.length === next.length && (!old || part(old).length === old.length)) return content;
	return { ...content, oldText: old ? part(old).join('\n') : content.oldText, newText: cutNew.join('\n'), ...(from ? { line: from + 1 } : {}) };
}

/** Where the first of `words` is in `text`: a line of it around them, its ends cut (…). */
export function passageOf(text, words) {
	const flat = String(text).replace(/\s+/gu, ' ').trim();
	const lower = flat.toLowerCase();
	const at = Math.max(0, Math.min(...words.map((word) => lower.indexOf(word)).filter((index) => index >= 0), flat.length));
	const from = Math.max(0, at - 30);
	const to = Math.min(flat.length, at + 90);
	return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`;
}

/**
 * A conversation's title from what was first said: its first line of words, not of a formula (a passage quoted, a
 * formula selected and asked of: `\\begin{array}…` is no title); a formula's words when it is all there is
 * (`$\\mathcal{H}_{elec}$` → `H elec`). At most 40 characters.
 */
export function titleFrom(said) {
	const lines = String(said).split('\n').map((line) => line.replace(/^\s*(?:>\s*)+/u, '').trim()).filter(Boolean);
	const formulaic = (line) => /^(\$\$|\\\[|```)/u.test(line) || (line.match(/\\[a-zA-Z]+/gu)?.length ?? 0) >= 2 || /^[\s\\{}_^$&=+\-*/()[\]0-9a-zA-Z.,|]*$/u.test(line) && /[\\{}_^]/u.test(line);
	const plain = (line) =>
		line
			.replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/gu, ' ')
			.replace(/\\(?:mathrm|mathcal|mathbf|mathit|text|operatorname)\s*\{([^{}]*)\}/gu, '$1')
			.replace(/\\[a-zA-Z]+/gu, ' ')
			.replace(/[{}$^_&]|\\\\/gu, ' ')
			.replace(/\s+/gu, ' ')
			.trim();
	const words = lines.find((line) => !formulaic(line));
	// A formula's few letters (`\\mathcal{H}` → H) are no title: none then (the panel says 新对话).
	const readable = (text) => (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3;
	const title = words ? plain(words) : (lines.map(plain).find(readable) ?? '');
	return title.length > 40 ? `${title.slice(0, 40)}…` : title;
}
