// From Ramet: packages/web/src/editor/callout.ts (the kinds Obsidian has and their aliases, the `+` / `-` after the marker,
// a title on the marker's line)

/**
 * Callouts, as GitHub writes them (its "alerts") and Obsidian too, shown as Notion shows a callout: a tinted box with
 * an icon. The blog (`remark-callouts.mjs`) and the RetainNote's editor (`@blog/editor-kit/blocks/callout-block.ts`)
 * read and draw them by these rules.
 *
 *     > [!TIP]
 *     > 先用小基组跑通。
 *
 *     > [!faq]- 为什么不收敛？
 *     > 先看初猜结构。
 *
 * The marker's word is GitHub's five kinds or one of Obsidian's (its aliases too: `hint` is a tip, `error` a danger),
 * in any case; a word neither knows is drawn as a note, as Obsidian draws it (a kind of the writer's own). It is written
 * back as it was. After it, Obsidian's `+` (folds, starts open) or `-` (folds, starts
 * folded), then a title on the same line. Whether a callout is folded on this screen is the reader's, not the file's:
 * only the `+` or `-` is written.
 */

/**
 * Each kind of callout: its icon, what it is called (in the blog's pages), and its colour (one of the nine of
 * `note-colors.mjs`: `--note-<colour>`, `--note-<colour>-wash`). GitHub's five first.
 */
export const CALLOUT_KINDS = Object.freeze({
	note: { icon: 'ℹ️', label: '说明', color: 'blue' }, // i18n-ignore: rendered into the blog
	tip: { icon: '💡', label: '提示', color: 'green' }, // i18n-ignore: rendered into the blog
	important: { icon: '❗', label: '重要', color: 'purple' }, // i18n-ignore: rendered into the blog
	warning: { icon: '⚠️', label: '警告', color: 'yellow' }, // i18n-ignore: rendered into the blog
	caution: { icon: '🛑', label: '小心', color: 'red' }, // i18n-ignore: rendered into the blog
	abstract: { icon: '📋', label: '摘要', color: 'blue' }, // i18n-ignore: rendered into the blog
	info: { icon: '📌', label: '信息', color: 'blue' }, // i18n-ignore: rendered into the blog
	todo: { icon: '☑️', label: '待办', color: 'blue' }, // i18n-ignore: rendered into the blog
	success: { icon: '✅', label: '成功', color: 'green' }, // i18n-ignore: rendered into the blog
	question: { icon: '❓', label: '问题', color: 'orange' }, // i18n-ignore: rendered into the blog
	failure: { icon: '❌', label: '失败', color: 'red' }, // i18n-ignore: rendered into the blog
	danger: { icon: '⚡', label: '危险', color: 'red' }, // i18n-ignore: rendered into the blog
	bug: { icon: '🐞', label: '缺陷', color: 'red' }, // i18n-ignore: rendered into the blog
	example: { icon: '🧪', label: '示例', color: 'purple' }, // i18n-ignore: rendered into the blog
	quote: { icon: '💬', label: '引述', color: 'gray' }, // i18n-ignore: rendered into the blog
});

/** Obsidian's other words for a kind. GitHub's `important` and `caution` stay kinds of their own (Obsidian reads them as a tip and a warning). */
export const CALLOUT_ALIASES = Object.freeze({
	hint: 'tip',
	attention: 'warning',
	summary: 'abstract',
	tldr: 'abstract',
	check: 'success',
	done: 'success',
	help: 'question',
	faq: 'question',
	fail: 'failure',
	missing: 'failure',
	error: 'danger',
	cite: 'quote',
});

/** The kinds in the order the menu lists them. */
export const CALLOUT_ORDER = Object.freeze(Object.keys(CALLOUT_KINDS));

/**
 * The kind a marker's word is (an alias, the kind it stands for), or null for a word that is none.
 * @param {unknown} word
 * @returns {keyof typeof CALLOUT_KINDS | null}
 */
export function calloutType(word) {
	const name = typeof word === 'string' ? word.toLowerCase() : '';
	if (Object.hasOwn(CALLOUT_KINDS, name)) return /** @type {keyof typeof CALLOUT_KINDS} */ (name);
	if (Object.hasOwn(CALLOUT_ALIASES, name)) return /** @type {keyof typeof CALLOUT_KINDS} */ (CALLOUT_ALIASES[/** @type {keyof typeof CALLOUT_ALIASES} */ (name)]);
	return null;
}

/** The marker itself: `[!word]` and the fold mark. */
const MARK = /^\[!([A-Za-z][A-Za-z-]*)\]([+-]?)/u;
/** The marker's whole line: the marker, a space and the title, or nothing; then the line's end. */
const MARKER = /^\[!([A-Za-z][A-Za-z-]*)\]([+-]?)(?:[ \t]+([^\r\n]*?))?[ \t]*(?:\r?\n|$)/u;

/**
 * What a blockquote's first line says, when it is a callout's marker (`[!TIP]`, `[!faq]- 标题`): its kind (the word in
 * lower case: `hint` stays `hint`), the word as written, the fold mark, the title (as written, Markdown and all), and
 * what follows on the next lines. Null when it is no callout.
 * @param {string} text
 * @returns {{ kind: string; written: string; fold: '' | '+' | '-'; title: string; rest: string } | null}
 */
export function calloutMarker(text) {
	const match = MARKER.exec(text);
	if (!match) return null;
	return {
		kind: match[1].toLowerCase(),
		written: match[1],
		fold: /** @type {'' | '+' | '-'} */ (match[2]),
		title: (match[3] ?? '').trim(),
		rest: text.slice(match[0].length),
	};
}

/**
 * The marker's line written for a callout: its word as it was written while it still names the kind (`[!tip]` stays
 * lower case), else in capitals as GitHub has it; the fold mark; the title.
 * @param {{ kind?: string; written?: string; fold?: string; title?: string }} callout
 */
export function calloutMarkerLine(callout) {
	const kind = String(callout.kind || 'note').toLowerCase();
	const word = callout.written && callout.written.toLowerCase() === kind ? callout.written : kind.toUpperCase();
	const fold = callout.fold === '+' || callout.fold === '-' ? callout.fold : '';
	const title = String(callout.title ?? '').replace(/[\r\n]+/gu, ' ').trim();
	return `[!${word}]${fold}${title ? ` ${title}` : ''}`;
}

/**
 * @typedef {{ type: string; value?: string; children?: MdNode[]; position?: { start: { line: number; offset?: number }; end: { line: number; offset?: number } } }} MdNode
 * @typedef {{ kind: string; written: string; fold: '' | '+' | '-'; title: string; titleNodes: MdNode[]; gap: boolean }} Callout
 */

/** Plain words of inline nodes, for a title read without its source. */
function wordsOf(/** @type {MdNode[]} */ nodes) {
	return nodes.map((node) => node.value ?? wordsOf(node.children ?? [])).join('');
}

/**
 * Turns `blockquote` into a callout, if it is one: the marker's line taken out of its first paragraph (and that
 * paragraph too, if nothing else was in it). Returns what the line said, the title's inline nodes as they were read
 * (for the blog to draw), and whether a blank line was between that line and what follows (written back so); or null
 * and leaves it be. `source`, the Markdown it was read from, gives the title as it was written (`a\*b` stays so).
 * @param {{ children: MdNode[] }} blockquote
 * @param {string} [source]
 * @returns {Callout | null}
 */
export function takeCallout(blockquote, source) {
	const first = blockquote.children[0];
	const text = first?.type === 'paragraph' ? first.children?.[0] : undefined;
	if (!first?.children || text?.type !== 'text') return null;
	const opening = MARK.exec(text.value ?? '');
	if (!opening) return null;
	// The marker is followed by a space, a line's end, or nothing.
	const after = (text.value ?? '').slice(opening[0].length);
	if (after && !/^[ \t\r\n]/u.test(after)) return null;
	// The inline nodes of the first line, to its end (a line break in the words, or a hard one).
	const inline = first.children;
	/** @type {MdNode[]} */
	const titleNodes = [];
	let cut = inline.length;
	let rest = '';
	for (let index = 0; index < inline.length; index += 1) {
		const node = inline[index];
		if (node.type === 'break') {
			cut = index + 1;
			break;
		}
		if (node.type === 'text' && node.value?.includes('\n')) {
			const at = node.value.indexOf('\n');
			titleNodes.push({ type: 'text', value: node.value.slice(0, at) });
			rest = node.value.slice(at + 1);
			cut = index + 1;
			break;
		}
		titleNodes.push(index === 0 ? { ...node } : node);
	}
	// The marker taken off the first node; spaces round the title too.
	const head = titleNodes[0];
	if (head) head.value = (head.value ?? '').slice(opening[0].length).replace(/^[ \t]+/u, '');
	if (head && !head.value) titleNodes.shift();
	const tail = titleNodes.at(-1);
	if (tail?.type === 'text') tail.value = tail.value?.replace(/[ \t\r]+$/u, '');
	if (tail?.type === 'text' && !tail.value) titleNodes.pop();
	// The title as written, from the source (the first line, from the marker); else its words.
	const start = text.position?.start.offset;
	const end = typeof start === 'number' && source ? source.indexOf('\n', start) : -1;
	const line = typeof start === 'number' && source ? calloutMarker(source.slice(start, end < 0 ? undefined : end).replace(/\r$/u, '')) : null;
	const title = line ? line.title : wordsOf(titleNodes).trim();
	// What was left of the paragraph after the line.
	const left = inline.slice(cut);
	if (rest) left.unshift({ type: 'text', value: rest });
	const paragraphEnd = first.position?.end.line;
	const firstLine = text.position?.start.line;
	first.children = left;
	if (!left.length) blockquote.children.shift();
	// A blank line between the marker's line (a paragraph of its own) and the next block.
	const next = blockquote.children[0]?.position?.start.line;
	const gap = !left.length && typeof firstLine === 'number' && paragraphEnd === firstLine && typeof next === 'number' && next > firstLine + 1;
	return { kind: opening[1].toLowerCase(), written: opening[1], fold: /** @type {'' | '+' | '-'} */ (opening[2]), title, titleNodes, gap };
}

/**
 * The kind of callout `blockquote` is (`note`, `tip`…: an alias as the kind it stands for), its marker's line taken
 * out; or null, when it is none. A title, if any, is put back as the first line of what it holds, in bold.
 * @param {{ children: MdNode[] }} blockquote
 * @returns {keyof typeof CALLOUT_KINDS | null}
 */
export function takeCalloutMarker(blockquote) {
	const callout = takeCallout(blockquote);
	if (!callout) return null;
	if (callout.titleNodes.length) blockquote.children.unshift({ type: 'paragraph', children: [{ type: 'strong', children: callout.titleNodes }] });
	return calloutType(callout.kind) ?? 'note';
}

/**
 * The callouts in a Markdown tree made nodes of their own, for the editor: `{ type: 'callout', kind, written, fold,
 * title, gap }`, holding the quote's blocks.
 * @param {MdNode} tree
 * @param {string} [source]
 */
export function groupCallouts(tree, source) {
	tree.children?.forEach((child) => {
		if (child.type === 'blockquote') {
			const callout = takeCallout(/** @type {{ children: MdNode[] }} */ (child), source);
			if (callout) {
				const { titleNodes: _nodes, ...rest } = callout;
				Object.assign(child, { type: 'callout' }, rest);
				if (!child.children?.length) child.children = [{ type: 'paragraph', children: [] }];
			}
		}
		groupCallouts(child, source);
	});
}

/**
 * Writes a callout node (`groupCallouts`) back as a quote: its marker's line, then its blocks, each line quoted. A
 * handler for mdast-util-to-markdown.
 * @param {MdNode & { kind?: string; written?: string; fold?: string; title?: string; gap?: boolean }} node
 * @param {unknown} _parent
 * @param {{ enter(name: string): () => void; createTracker(info: unknown): { move(text: string): void; shift(count: number): void; current(): unknown }; containerFlow(node: unknown, info: unknown): string; indentLines(value: string, map: (line: string, index: number, blank: boolean) => string): string }} state
 * @param {unknown} info
 */
export function writeCallout(node, _parent, state, info) {
	const exit = state.enter('blockquote');
	const tracker = state.createTracker(info);
	tracker.move('> ');
	tracker.shift(2);
	const value = state.containerFlow(node, tracker.current());
	exit();
	const marker = calloutMarkerLine(node);
	const written = value ? `${marker}\n${node.gap ? '\n' : ''}${value}` : marker;
	return state.indentLines(written, (line, _index, blank) => `>${blank ? '' : ' '}${line}`);
}
