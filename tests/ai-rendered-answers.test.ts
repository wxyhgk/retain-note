import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { hashText } from '@blog/answer-text/hash.ts';
import { RULES_VERSION } from '@blog/answer-text/rules.ts';
import { answerHtmlVersion as htmlVersionOf, finishedAnswers } from '@blog/answer-text/rendered-answers.ts';
import { createRenderedAnswers, type ReadAnswer } from '../src/retainnote/ai/panel/rendered-answers.ts';

// The answers the server has drawn (ai/panel/rendered-answers.ts): which are asked for, when, how many at once; what
// comes back used only when it is what it says it is, of these words; a failure, or a version not ours, leaves the
// words to be drawn in the page (Streamdown).

const user = (id: string, ended: boolean | null): ConversationItem => ({ kind: 'user', id, text: '问', ...(ended === null ? {} : { turn: { startedAt: 1, ...(ended ? { endedAt: 2, ended: 'done' } : {}) } }) }) as ConversationItem;
const message = (id: string, text = `回答 ${id}`): ConversationItem => ({ kind: 'message', id, text }) as ConversationItem;

/** A conversation of `turns` ended turns (each a question and an answer `m<n>`), the last one still going on if `running`. */
function turns(count: number, running = false): ConversationItem[] {
	return Array.from({ length: count }, (_, at) => [user(`u${at}`, !(running && at === count - 1)), message(`m${at}`)]).flat();
}

/** The server's HTML of `item` as it draws it: its root, its version on it. */
const html = (item: ConversationItem, version = htmlVersionOf((item as { text: string }).text)) => ({ id: item.id, html: `<div class="ai-message" data-rn-answer="" data-rn-html-version="${version}"><p>x</p></div>`, htmlVersion: version });

/** Read as the page reads it, without a page: its version, its body a stand-in. */
const read: ReadAnswer = (text) => {
	const version = /^<div class="ai-message" data-rn-answer="" data-rn-html-version="([^"]*)">/u.exec(text)?.[1];
	return version === undefined ? null : { version, body: { text } as unknown as DocumentFragment };
};

function store(items: ConversationItem[], answer: (asked: readonly string[]) => Promise<{ answers: unknown[] }> | { answers: unknown[] } = (asked) => ({ answers: (asked.length ? asked : finishedAnswers(items, 'idle').slice(-8).reverse()).map((id) => html(items.find((item) => item.id === id)!)) })) {
	const asked: string[][] = [];
	let now = 0;
	const answers = createRenderedAnswers({
		ask: async (_id, ids) => {
			asked.push([...ids]);
			return (await answer(ids)) as { answers: never[] };
		},
		read,
		now: () => now,
		later: (run) => void setTimeout(run, 0),
	});
	return { answers, asked, pass: (ms: number) => (now += ms) };
}

test('the version expected of an answer includes the renderer, rules and text', () => {
	assert.equal(htmlVersionOf('答'), `r2.${RULES_VERSION}.${hashText('答')}`);
});

test('only the answers of turns that ended are asked for (as the server takes them)', () => {
	assert.deepEqual(finishedAnswers(turns(3, true), 'running'), ['m0', 'm1']);
	// A turn without its record (said before 2026-11-25): ended once another began, or the conversation is at rest.
	const legacy = [user('u0', null), message('a'), user('u1', null), message('b')];
	assert.deepEqual(finishedAnswers(legacy, 'running'), ['a']);
	assert.deepEqual(finishedAnswers(legacy, 'idle'), ['a', 'b']);
	// One cut off (its turn never ended), though another was said after it.
	assert.deepEqual(finishedAnswers([user('u0', false), message('cut'), user('u1', true), message('done')], 'idle'), ['done']);
	// Words said while it worked (steer) are of the same turn.
	assert.deepEqual(finishedAnswers([user('u0', true), message('a'), { ...user('s', null), steer: true } as ConversationItem, message('b')], 'idle'), ['a', 'b']);
	// What came before anything was said is no turn's.
	assert.deepEqual(finishedAnswers([message('alone')], 'idle'), []);
});

test('opened: its latest asked for once, unasked; kept, opened again: not asked again', async () => {
	const items = turns(12);
	const { answers, asked } = store(items);
	answers.track('c', items, 'idle');
	answers.opened('c');
	await answers.idle('c');
	assert.deepEqual(asked, [[]]);
	for (let at = 4; at < 12; at += 1) assert.ok(answers.kept('c', `m${at}`), `m${at} kept`);
	assert.equal(answers.kept('c', 'm3'), null);
	answers.opened('c');
	await answers.idle('c');
	assert.deepEqual(asked, [[]]);
});

test('older answers wanted as their rows come: asked for by id, 16 at most at once, after its latest, each once', async () => {
	const items = turns(40);
	const { answers, asked } = store(items);
	answers.track('c', items, 'idle');
	// Rows drawn as it opens want theirs before its latest is asked for: they wait for it.
	for (let at = 0; at < 40; at += 1) answers.want('c', `m${at}`, htmlVersionOf(`回答 m${at}`));
	answers.opened('c');
	await answers.idle('c');
	assert.deepEqual(asked[0], []);
	assert.deepEqual(asked.slice(1).map((batch) => batch.length), [16, 16]);
	assert.ok(asked.slice(1).flat().every((id) => Number(id.slice(1)) < 32), 'not one of its latest again');
	for (let at = 0; at < 40; at += 1) assert.ok(answers.kept('c', `m${at}`));
	for (let at = 0; at < 40; at += 1) answers.want('c', `m${at}`, htmlVersionOf(`回答 m${at}`));
	await answers.idle('c');
	assert.equal(asked.length, 3);
});

test('an answer still being written is never asked for', async () => {
	const items = turns(3, true);
	const { answers, asked } = store(items);
	answers.track('c', items, 'running');
	answers.want('c', 'm2', htmlVersionOf('回答 m2'));
	answers.want('c', 'm1', htmlVersionOf('回答 m1'));
	await answers.idle('c');
	assert.deepEqual(asked, [['m1']]);
	assert.equal(answers.kept('c', 'm2'), null);
});

test('a version not of these words is not used, nor asked for again and again', async () => {
	const items = turns(2);
	const { answers, asked } = store(items, (ids) => ({ answers: ids.map((id) => html(items.find((item) => item.id === id)!, 'r1.rules-old.0-0')) }));
	answers.track('c', items, 'idle');
	const wanted = htmlVersionOf('回答 m1');
	answers.want('c', 'm1', wanted);
	await answers.idle('c');
	// Kept as the server drew it, not used for these words (useRenderedAnswer compares).
	assert.equal(answers.kept('c', 'm1')?.version, 'r1.rules-old.0-0');
	answers.want('c', 'm1', wanted);
	await answers.idle('c');
	assert.deepEqual(asked, [['m1']]);
});

test('HTML whose root or version is not what it says is dropped', async () => {
	const items = turns(2);
	const { answers } = store(items, () => ({ answers: [
		{ id: 'm0', html: '<p>no root</p>', htmlVersion: htmlVersionOf('回答 m0') },
		{ ...html(items[1]!), htmlVersion: 'r1.other' },
		{ id: 3, html: 'x' },
		null,
	] }));
	answers.track('c', items, 'idle');
	answers.want('c', 'm0', htmlVersionOf('回答 m0'));
	answers.want('c', 'm1', htmlVersionOf('回答 m1'));
	await answers.idle('c');
	assert.equal(answers.kept('c', 'm0'), null);
	assert.equal(answers.kept('c', 'm1'), null);
});

test('a failed request: nothing kept, none asked for a while, then again', async () => {
	const items = turns(3);
	let fail = true;
	const { answers, asked, pass } = store(items, (ids) => {
		if (fail) throw new Error('503');
		return { answers: ids.map((id) => html(items.find((item) => item.id === id)!)) };
	});
	answers.track('c', items, 'idle');
	answers.opened('c');
	await answers.idle('c');
	assert.deepEqual(asked, [[]]);
	answers.want('c', 'm0', htmlVersionOf('回答 m0'));
	await answers.idle('c');
	assert.equal(asked.length, 1);
	fail = false;
	pass(31_000);
	answers.want('c', 'm0', htmlVersionOf('回答 m0'));
	await answers.idle('c');
	assert.deepEqual(asked.at(-1), ['m0']);
	assert.ok(answers.kept('c', 'm0'));
});

test('one not given (a request cut at its 4 MiB) asked for once more, then let be', async () => {
	const items = turns(3);
	const { answers, asked } = store(items, () => ({ answers: [] }));
	answers.track('c', items, 'idle');
	answers.want('c', 'm0', htmlVersionOf('回答 m0'));
	await answers.idle('c');
	await answers.idle('c');
	assert.deepEqual(asked, [['m0'], ['m0']]);
});

test('subscribers told as their answer comes; the conversations used least lately let go of', async () => {
	const items = turns(1);
	const answers = createRenderedAnswers({ ask: async (_id, ids) => ({ answers: ids.map((id) => html(items.find((item) => item.id === id)!)) }), read, later: (run) => void setTimeout(run, 0), most: { size: 1_000_000, chats: 2 } });
	let calls = 0;
	const stop = answers.subscribe('a', 'm0', () => (calls += 1));
	for (const chat of ['a', 'b', 'c']) {
		answers.track(chat, items, 'idle');
		answers.want(chat, 'm0', htmlVersionOf('回答 m0'));
		await answers.idle(chat);
	}
	// Kept, then let go of (a third conversation): told both times.
	assert.equal(calls, 2);
	assert.equal(answers.kept('a', 'm0'), null);
	assert.ok(answers.kept('c', 'm0'));
	stop();
});

test('a partial batch keeps valid answers and does not retry unavailable IDs or pause later requests', async () => {
	const items = turns(3);
	const { answers, asked } = store(items, (ids) => ({
		answers: ids.filter((id) => id !== 'm0').map((id) => ({ ...html(items.find((item) => item.id === id)!), macrosHash: 'saved-macros' })),
		skipped: ids.includes('m0') ? [{ id: 'm0', reason: 'not_completed' }] : [],
	}));
	answers.track('c', items, 'idle');
	answers.want('c', 'm0', htmlVersionOf('回答 m0'));
	answers.want('c', 'm1', htmlVersionOf('回答 m1'));
	await answers.idle('c');
	assert.equal(answers.kept('c', 'm0'), null);
	assert.equal(answers.kept('c', 'm1')?.macrosHash, 'saved-macros');
	answers.want('c', 'm2', htmlVersionOf('回答 m2'));
	await answers.idle('c');
	assert.deepEqual(asked, [['m0', 'm1'], ['m2']]);
});
