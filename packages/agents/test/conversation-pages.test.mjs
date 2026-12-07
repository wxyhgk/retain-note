import assert from 'node:assert/strict';
import test from 'node:test';

import { ConversationEvents, featuresOf } from '../conversation-events.ts';
import { DIGEST_OUTPUT_BYTES, PAGE_ITEMS, diffCounts, digestItem, pageBefore } from '../conversation-pages.ts';
import { Transcript } from '../transcript.mjs';

const session = /** @type {any} */ ({ id: 'c1', title: 'test', state: 'idle' });

/** `turns` turns, each what the author said then `answers` answers. */
function conversation(turns, answers = 4) {
	const items = [];
	for (let turn = 0; turn < turns; turn += 1) {
		items.push({ kind: 'user', id: `u${turn}`, text: `问 ${turn}` });
		for (let answer = 0; answer < answers; answer += 1) items.push({ kind: 'message', id: `m${turn}.${answer}`, text: '答' });
	}
	return items;
}

const tool = (fields) => ({ kind: 'tool', id: 't1', title: 'run', toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: { command: 'ls' }, output: '', exitCode: 0, ...fields });

test('the latest page: at least PAGE_ITEMS back, on to the start of their turn; the one before it, then none', () => {
	const items = conversation(40); // 200 items, turns of 5
	const latest = pageBefore(items);
	assert.ok(latest.items.length >= PAGE_ITEMS);
	assert.equal(latest.items[0].kind, 'user', 'a turn whole');
	assert.equal(latest.items.at(-1).id, 'm39.3');
	assert.equal(latest.older, latest.items[0].id);
	const before = pageBefore(items, latest.older);
	assert.equal(before.items.at(-1).id, items[items.indexOf(latest.items[0]) - 1].id, 'right before it');
	assert.equal(before.items[0].kind, 'user');
	// Read back to the first: all of them, once each.
	const all = [...latest.items];
	let older = latest.older;
	while (older) {
		const page = pageBefore(items, older);
		all.unshift(...page.items);
		older = page.older;
	}
	assert.deepEqual(all.map(({ id }) => id), items.map(({ id }) => id));
	// A short conversation is one page; an item not there, none.
	assert.deepEqual(pageBefore(conversation(2)), { items: conversation(2), older: null });
	assert.equal(pageBefore(items, 'nothing'), null);
});

test('a turn too long for a page is cut, not read whole', () => {
	const items = conversation(2, 800);
	const latest = pageBefore(items);
	assert.equal(latest.items.length, 500);
	assert.ok(latest.older);
});

test('digests: a finished tool call’s long output, input and changes left out, said how long; a short one, one going on, as they are', () => {
	const long = 'line\n'.repeat(400);
	const oldText = 'a\nb\nc\n'.repeat(1000);
	const newText = `${oldText}d\n`;
	const item = tool({ output: long, rawInput: { command: 'x'.repeat(3000) }, content: [{ type: 'content', content: { type: 'text', text: long } }, { type: 'diff', path: 'notes.md', oldText, newText }, { type: 'content', content: { type: 'text', text: 'short' } }] });
	const digested = digestItem(item);
	assert.equal(digested.output, '');
	assert.equal(digested.rawInput, null);
	assert.equal(digested.content[0].content.text, '');
	assert.equal(digested.content[1].newText, '');
	assert.equal(digested.content[2].content.text, 'short');
	assert.deepEqual(digested.digest.output, { bytes: long.length, lines: 400 });
	assert.deepEqual(digested.digest.content, [{ at: 0, of: 'text', bytes: long.length, lines: 400 }, { at: 1, of: 'diff', path: 'notes.md', bytes: oldText.length + newText.length, added: 1, removed: 0 }]);
	assert.equal(digested.digest.rawInput.lines, 1);
	assert.equal(item.output, long, 'the item kept is not changed');
	// Short: as it is; going on: as it is (its output streams).
	const short = tool({ output: 'x'.repeat(DIGEST_OUTPUT_BYTES) });
	assert.equal(digestItem(short), short);
	const running = tool({ status: 'in_progress', output: long });
	assert.equal(digestItem(running), running);
	assert.equal(digestItem({ kind: 'message', id: 'm', text: long }).text, long);
});

test('a diff’s lines added and removed; too long to count, null', () => {
	assert.deepEqual(diffCounts('a\nb\nc\n', 'a\nB\nc\nd\n'), { added: 2, removed: 1 });
	assert.deepEqual(diffCounts(null, 'a\nb\n'), { added: 2, removed: 0 });
	const many = (prefix) => Array.from({ length: 4000 }, (_, index) => `${prefix}${index}`).join('\n');
	assert.deepEqual(diffCounts(many('a'), many('b')), { added: null, removed: null });
});

test('what a command printed: told as `output` to a follower taking it, as the tool call whole to the others (and to one coming back)', () => {
	let events;
	const transcript = new Transcript((event) => events.transcript(event));
	events = new ConversationEvents(() => {}, (id) => transcript.get(id));
	const pages = [];
	const others = [];
	events.subscribe((event) => pages.push(structuredClone(event)), session, transcript.items, [], { features: featuresOf('output,pages') });
	events.subscribe((event) => others.push(structuredClone(event)), session, transcript.items, []);

	transcript.tool({ toolCallId: 't1', title: 'npm test', kind: 'execute', status: 'in_progress' });
	const had = events.cursor;
	transcript.tool({ toolCallId: 't1', _meta: { terminal_output_delta: { data: 'one\n' } } });
	transcript.tool({ toolCallId: 't1', _meta: { terminal_output_delta: { data: 'two\n' } } });
	// More than printed (it ended): the call whole, to all.
	transcript.tool({ toolCallId: 't1', status: 'completed', _meta: { terminal_output_delta: { data: 'three\n' }, terminal_exit: { exit_code: 0 } } });

	assert.deepEqual(pages.slice(1).map((event) => [event.type, event.text ?? event.item.output]), [['item', ''], ['output', 'one\n'], ['output', 'two\n'], ['item', 'one\ntwo\nthree\n']]);
	assert.deepEqual(others.slice(1).map((event) => [event.type, event.item.output]), [['item', ''], ['item', 'one\n'], ['item', 'one\ntwo\n'], ['item', 'one\ntwo\nthree\n']]);
	assert.equal(transcript.get('t1').output, 'one\ntwo\nthree\n');

	// Back after losing its connection: what was kept, as each takes it.
	const back = [];
	events.subscribe((event) => back.push(event), session, transcript.items, [], { since: had });
	assert.deepEqual(back.map(({ type }) => type), ['item', 'item', 'item', 'resumed']);
	const backTaking = [];
	events.subscribe((event) => backTaking.push(event), session, transcript.items, [], { since: had, features: featuresOf('output') });
	assert.deepEqual(backTaking.map(({ type }) => type), ['output', 'output', 'item', 'resumed']);
});

test('`all` to a follower taking pages and digests: the latest page, its tool calls as digests, where the earlier ones begin', () => {
	const events = new ConversationEvents(() => {});
	const items = [...conversation(30), tool({ id: 'big', output: 'x\n'.repeat(2000) })];
	const told = [];
	events.subscribe((event) => told.push(event), session, items, [], { features: featuresOf('pages,digests') });
	const [all] = told;
	assert.equal(all.type, 'all');
	assert.ok(all.items.length < items.length);
	assert.equal(all.older, all.items[0].id);
	assert.equal(all.items.at(-1).digest.output.lines, 2000);
	// One not asking: all of it, as it is.
	const whole = [];
	events.subscribe((event) => whole.push(event), session, items, []);
	assert.equal(whole[0].items.length, items.length);
	assert.equal(whole[0].older, undefined);
	assert.equal(whole[0].items.at(-1).output.length, 4000);
	assert.deepEqual(featuresOf('pages, nonsense'), { output: false, pages: true, digests: false });
});
