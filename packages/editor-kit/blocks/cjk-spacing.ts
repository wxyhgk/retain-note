import type { Mark, Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';

/**
 * 中英文之间加空格 (SiYuan's 优化排版, pangu's rule): a space between Chinese and Latin letters or digits that touch
 * (`用B3LYP算` → `用 B3LYP 算`, `3个` → `3 个`), only when asked, in one step ⌘Z takes back. Code, formulas and
 * where a link goes are left as they are; a space already there is not doubled.
 */
const CJK = /[\u2e80-\u2eff\u2f00-\u2fdf\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff\u3100-\u312f\u3200-\u32ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const LATIN = /[A-Za-z0-9]/u;

/** Whether a space goes between these two characters. */
export function wantsSpace(before: string, after: string): boolean {
	return (CJK.test(before) && LATIN.test(after)) || (LATIN.test(before) && CJK.test(after));
}

/** Where in `text` a space goes (before the character at each index). */
export function spacesIn(text: string): number[] {
	const chars = [...text];
	const at: number[] = [];
	let offset = 0;
	for (let index = 0; index < chars.length; index++) {
		if (index > 0 && wantsSpace(chars[index - 1]!, chars[index]!)) at.push(offset);
		offset += chars[index]!.length;
	}
	return at;
}

/** Text whose words are not to be touched: code, or what a mark of code-like words holds. */
function untouchable(node: ProseNode): boolean {
	return node.marks.some((mark) => mark.type.name === 'inlineCode' || mark.type.name === 'keyboard');
}

/**
 * Where spaces go in `doc` between `from` and `to` (document positions), each once, with the marks the space takes:
 * those of the words round it (bold in `**粗体B3LYP**`); none where two runs meet (`**B3LYP**结尾`: not bold, which
 * Markdown could not write).
 */
export function spacePositions(doc: ProseNode, from = 0, to = doc.content.size): Array<{ at: number; marks: readonly Mark[] }> {
	const found: Array<{ at: number; marks: readonly Mark[] }> = [];
	doc.nodesBetween(from, to, (node, pos) => {
		if (node.type.spec.code) return false;
		if (!node.isTextblock) return true;
		// The text of the block, run by run: within a run, and where two runs meet (`中文**B3LYP**`).
		let last: { char: string; end: number; skip: boolean } | null = null;
		node.forEach((child, offset) => {
			const start = pos + 1 + offset;
			if (!child.isText) {
				last = null;
				return;
			}
			const text = child.text ?? '';
			const skip = untouchable(child);
			if (!skip) for (const at of spacesIn(text)) found.push({ at: start + at, marks: child.marks });
			const first = [...text][0];
			if (last && first && !last.skip && !skip && wantsSpace(last.char, first)) found.push({ at: start, marks: [] });
			const chars = [...text];
			last = { char: chars.at(-1) ?? '', end: start + text.length, skip };
		});
		return false;
	});
	return found.filter(({ at }) => at >= from && at <= to);
}

/** The spaces put in (what is selected, else all of the article); how many. */
export function spaceOutCjk(view: EditorView): number {
	const { from, to, empty } = view.state.selection;
	const positions = empty ? spacePositions(view.state.doc) : spacePositions(view.state.doc, from, to);
	if (!positions.length) return 0;
	const tr = view.state.tr;
	// From the end, so the places before are where they were.
	for (const { at, marks } of [...positions].sort((left, right) => right.at - left.at)) tr.insert(at, view.state.schema.text(' ', marks));
	view.dispatch(tr);
	return positions.length;
}
