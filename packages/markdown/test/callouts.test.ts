import assert from 'node:assert/strict';
import test from 'node:test';

import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

import { CALLOUT_ALIASES, CALLOUT_KINDS, calloutLookComment, calloutMarker, calloutMarkerLine, calloutType, groupCallouts, readCalloutLook, takeCalloutMarker, writeCallout } from '../callouts/callouts.mjs';
import remarkCallouts from '../plugins/remark-callouts.mjs';

const render = async (markdown: string) =>
	String(await unified().use(remarkParse).use(remarkCallouts).use(remarkRehype).use(rehypeStringify).process(markdown));

type Node = { type: string; kind?: string; written?: string; fold?: string; title?: string; gap?: boolean; icon?: string; color?: string; value?: string; children?: Node[] };

/** Read as the editor reads it (callout-block.ts: `groupCallouts` with the source), and written back as it writes it. */
const read = (markdown: string) => {
	const tree = unified().use(remarkParse).parse(markdown) as unknown as Node;
	groupCallouts(tree as never, markdown);
	return tree;
};
const write = (tree: Node) => unified().use(remarkStringify, { bullet: '-', handlers: { callout: writeCallout } as never }).stringify(tree as never);
const roundTrip = (markdown: string) => write(read(markdown));

test('the marker names the kind, GitHub’s and Obsidian’s and their aliases, in any case; a fold mark and a title after it', () => {
	assert.deepEqual(calloutMarker('[!TIP]\n先用小基组'), { kind: 'tip', written: 'TIP', fold: '', title: '', rest: '先用小基组' });
	assert.deepEqual(calloutMarker('[!warning]'), { kind: 'warning', written: 'warning', fold: '', title: '', rest: '' });
	assert.deepEqual(calloutMarker('[!TIP] 同一行'), { kind: 'tip', written: 'TIP', fold: '', title: '同一行', rest: '' });
	assert.deepEqual(calloutMarker('[!faq]- 为什么？\n因为'), { kind: 'faq', written: 'faq', fold: '-', title: '为什么？', rest: '因为' });
	assert.equal(calloutMarker('[!HINT]\nx')?.kind, 'hint');
	// A word neither knows: a callout still (drawn as a note), as Obsidian has it.
	assert.equal(calloutMarker('[!mine]\nx')?.kind, 'mine');
	assert.equal(calloutMarker('[!TIP]x'), null);
	assert.equal(calloutMarker('普通引用'), null);
	for (const [alias, kind] of Object.entries(CALLOUT_ALIASES)) assert.equal(calloutType(alias.toUpperCase()), kind);
	for (const kind of Object.keys(CALLOUT_KINDS)) assert.equal(calloutType(kind), kind);
	assert.equal(calloutType('nope'), null);
});

test('every kind has an icon, a name and one of the notes’ colours', () => {
	const colours = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
	for (const [kind, { icon, label, color }] of Object.entries(CALLOUT_KINDS)) {
		assert.ok(icon && label, kind);
		assert.ok(colours.includes(color), kind);
	}
	assert.deepEqual(Object.keys(CALLOUT_KINDS).slice(0, 5), ['note', 'tip', 'important', 'warning', 'caution']);
});

test('the marker’s line is written with the word as it was while it names the kind, else in capitals', () => {
	assert.equal(calloutMarkerLine({ kind: 'tip' }), '[!TIP]');
	assert.equal(calloutMarkerLine({ kind: 'faq', written: 'faq', fold: '-', title: '为什么？' }), '[!faq]- 为什么？');
	assert.equal(calloutMarkerLine({ kind: 'note', written: 'faq', fold: '+' }), '[!NOTE]+');
	assert.equal(calloutMarkerLine({ kind: 'tip', title: '  两行\n标题 ' }), '[!TIP] 两行 标题');
});

test('callouts read by the editor are written back exactly: GitHub’s, Obsidian’s, titled, folding, in a list, nested', () => {
	for (const markdown of [
		'> [!TIP]\n> 先用**小基组**跑通。\n',
		'> [!NOTE]\n> 第一段。\n>\n> 第二段。\n',
		'> [!WARNING]\n>\n> 标记后空一行。\n',
		'> [!IMPORTANT]\n> - 一项\n> - 二项\n',
		'> [!tip] 小写的词和标题\n> 内容。\n',
		'> [!faq]- 为什么不收敛？\n> 先看初猜结构。\n',
		'> [!Example]+ 例子 *带斜体* 和 `代码`\n> 内容。\n',
		'> [!NOTE] 标题里有 a\\*b 和 [链接](https://example.com)\n> 内容。\n',
		'> [!caution]-\n> 只有折叠标记。\n',
		'> [!TIP]\n',
		'> [!success] 成功\n> 下一行\n',
		'> [!NOTE]\n> 下一行\n> 再一行\n',
		'- 列表里\n\n  > [!TIP] 标题\n  > 内容\n',
		'> [!NOTE] 外层\n> 外层内容。\n>\n> > [!bug]- 里层\n> > 里层内容。\n',
		'> 普通引用。\n',
		'> [!mine] 自己的类型\n> 照样是提示块，原样写回。\n',
	]) {
		assert.equal(roundTrip(markdown), markdown, markdown);
	}
});

test('a callout read is a node of its own: its kind as written, fold, title as written', () => {
	const [callout] = read('> [!faq]- 为什么 **不**收敛？\n> 先看初猜结构。\n').children!;
	assert.equal(callout!.type, 'callout');
	assert.deepEqual({ kind: callout!.kind, written: callout!.written, fold: callout!.fold, title: callout!.title, gap: callout!.gap }, { kind: 'faq', written: 'faq', fold: '-', title: '为什么 **不**收敛？', gap: false });
	assert.equal(callout!.children![0]!.children![0]!.value, '先看初猜结构。');
	// Changed in the editor: written so.
	Object.assign(callout!, { kind: 'warning', fold: '', title: '改了' });
	assert.equal(write({ type: 'root', children: [callout!] }), '> [!WARNING] 改了\n> 先看初猜结构。\n');
});

test('a blockquote that starts with a marker is a callout: its icon, then what it holds', async () => {
	const html = (await render('> [!TIP]\n> 先用**小基组**跑通。\n>\n> 再换大基组。\n')).replace(/\n/gu, '');
	assert.equal(
		html,
		'<aside class="callout callout-tip" role="note" aria-label="提示"><span class="callout-icon" aria-hidden="true">💡</span><div class="callout-body"><p>先用<strong>小基组</strong>跑通。</p><p>再换大基组。</p></div></aside>',
	);
	assert.match((await render('> [!NOTE]\n>\n> - 一项\n')).replace(/\n/gu, ''), /^<aside class="callout callout-note"[^>]*><span[^>]*>ℹ️<\/span><div class="callout-body"><ul>/u);
	assert.equal(await render('> 只是引用\n'), '<blockquote>\n<p>只是引用</p>\n</blockquote>');
});

test('the blog: a title is the first line; an alias drawn as its kind; one that folds is a <details>, shut for `-`', async () => {
	const titled = (await render('> [!hint] 小技巧 *斜体*\n> 内容。\n')).replace(/\n/gu, '');
	assert.equal(
		titled,
		'<aside class="callout callout-tip" role="note" aria-label="小技巧 斜体"><span class="callout-icon" aria-hidden="true">💡</span><div class="callout-body"><div class="callout-title">小技巧 <em>斜体</em></div><p>内容。</p></div></aside>',
	);
	const shut = (await render('> [!faq]- 为什么？\n> 因为。\n')).replace(/\n/gu, '');
	assert.equal(
		shut,
		'<aside class="callout callout-question" role="note" aria-label="为什么？"><span class="callout-icon" aria-hidden="true">❓</span><details class="callout-body callout-fold"><summary class="callout-title">为什么？</summary><p>因为。</p></details></aside>',
	);
	assert.match((await render('> [!mine]\n> 自己的类型。\n')).replace(/\n/gu, ''), /^<aside class="callout callout-note" role="note" aria-label="说明">/u);
	const open = (await render('> [!bug]+\n> 复现步骤。\n')).replace(/\n/gu, '');
	assert.match(open, /<details class="callout-body callout-fold" open><summary class="callout-title">缺陷<\/summary><p>复现步骤。<\/p><\/details>/u);
});

test('takeCalloutMarker (Notion): the kind, an alias as its kind; a title kept as the first line, in bold', () => {
	const quote = (unified().use(remarkParse).parse('> [!error] 出错了\n> 看日志。\n') as unknown as { children: Array<{ children: Node[] }> }).children[0]!;
	assert.equal(takeCalloutMarker(quote as never), 'danger');
	assert.deepEqual(quote.children.map((child) => child.children!.map((inline) => inline.type)), [['strong'], ['text']]);
});

test('the title is the rest of the marker’s own line: the paragraph’s next lines begin what the callout holds', async () => {
	const [titled] = read('> [!success] 成功\n> 下一行\n> 再一行\n').children!;
	assert.equal(titled!.title, '成功');
	assert.deepEqual(titled!.children!.map((child) => child.type), ['paragraph']);
	assert.equal(titled!.children![0]!.children![0]!.value, '下一行\n再一行');
	const [untitled] = read('> [!NOTE]\n> 下一行\n').children!;
	assert.equal(untitled!.title, '');
	assert.equal(untitled!.children![0]!.children![0]!.value, '下一行');
	// On the blog too: the title, then the next line as the first paragraph.
	assert.equal(
		(await render('> [!success] 成功\n> 下一行\n')).replace(/\n/gu, ''),
		'<aside class="callout callout-success" role="note" aria-label="成功"><span class="callout-icon" aria-hidden="true">✅</span><div class="callout-body"><div class="callout-title">成功</div><p>下一行</p></div></aside>',
	);
	assert.match((await render('> [!NOTE]\n> 下一行\n')).replace(/\n/gu, ''), /<div class="callout-body"><p>下一行<\/p><\/div>/u);
});

test('an icon and a colour of its own: a comment under the marker’s line, read, written back exactly, gone when there is neither', () => {
	for (const markdown of [
		'> [!TIP]\n> <!-- callout: icon 🧪, color blue -->\n> 内容。\n',
		'> [!faq]- 标题\n> <!-- callout: color pink -->\n> 内容。\n>\n> 第二段。\n',
		'> [!NOTE]\n> <!-- callout: icon none -->\n>\n> 注释后空一行。\n',
		'> [!NOTE]\n> <!-- callout: icon 👨‍👩‍👧 -->\n> - 一项\n> - 二项\n',
		'> [!TIP]\n> <!-- callout: color red -->\n',
		'- 列表里\n\n  > [!TIP] 标题\n  > <!-- callout: icon 🧪 -->\n  > 内容\n',
		// Not one of ours, or not where ours is: the author's own HTML.
		'> [!TIP]\n> <!-- 自己的注释 -->\n',
		'> [!TIP]\n> <!-- callout: color teal -->\n',
		'> [!TIP]\n> <!-- callout: icon 两个字 -->\n',
	]) assert.equal(roundTrip(markdown), markdown, markdown);
	const [callout] = read('> [!TIP] 标题\n> <!-- callout: icon 🧪, color blue -->\n> 内容。\n').children!;
	assert.deepEqual([callout!.icon, callout!.color, callout!.title, callout!.children!.length], ['🧪', 'blue', '标题', 1]);
	Object.assign(callout!, { icon: '', color: '' });
	assert.equal(write({ type: 'root', children: [callout!] }), '> [!TIP] 标题\n> 内容。\n');
	const [plain] = read('> [!TIP]\n> 内容。\n').children!;
	assert.ok(!('icon' in plain!) && !('color' in plain!));
	assert.equal(calloutLookComment({ icon: '-->', color: 'teal' }), '');
	assert.deepEqual(readCalloutLook('<!-- callout: color blue, icon none -->'), { color: 'blue', icon: 'none' });
	assert.equal(readCalloutLook('<!-- callout: icon 🧪, icon 💡 -->'), null);
});

test('the blog: its own icon and colour, or no icon; the comment never shown', async () => {
	const own = (await render('> [!TIP]\n> <!-- callout: icon 🧪, color blue -->\n> 内容。\n')).replace(/\n/gu, '');
	assert.equal(own, '<aside class="callout callout-tip" role="note" aria-label="提示" data-color="blue"><span class="callout-icon" aria-hidden="true">🧪</span><div class="callout-body"><p>内容。</p></div></aside>');
	const none = (await render('> [!TIP]- 标题\n> <!-- callout: icon none -->\n> 内容。\n')).replace(/\n/gu, '');
	assert.equal(none, '<aside class="callout callout-tip" role="note" aria-label="标题"><details class="callout-body callout-fold"><summary class="callout-title">标题</summary><p>内容。</p></details></aside>');
});
