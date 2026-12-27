import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

// What is written and not sent, followed on the server (common/chat-drafts.ts): the page of a split chat, begun while the
// main chat's draft is on its way to the server. The browser's parts are stand-ins; one page for all the tests, each
// with a conversation of its own.

const words = '左边草稿';
const stored = new Map<string, string>([['retainnote.chat-drafts', JSON.stringify({ early: { text: words, at: 1 } })]]);
/** The lists of drafts asked for and not answered yet. */
const lists: Array<(drafts: Record<string, { text: string; at: number }>) => void> = [];
const puts: Array<{ id: string; text: string }> = [];
const heard = new Map<string, Array<(event: unknown) => void>>();
const answer = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
Object.assign(globalThis, {
	localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) },
	EventSource: class {
		addEventListener(name: string, listener: (event: unknown) => void) {
			heard.set(name, [...(heard.get(name) ?? []), listener]);
		}
	},
	addEventListener: () => {},
	document: { addEventListener: () => {}, visibilityState: 'visible' },
	fetch: async (url: string, init?: RequestInit) => {
		if (init?.method !== 'PUT') return new Promise<Response>((done) => lists.push((drafts) => done(answer({ drafts }))));
		const { text } = JSON.parse(String(init.body)) as { text: string };
		puts.push({ id: decodeURIComponent(url.split('/').at(-1)!), text });
		return answer({ text, at: 100 });
	},
});
const { draftWords, followDrafts, keepDraft } = await import('../src/retainnote/common/chat-drafts.ts');

const tell = (name: string, data: unknown = null) => {
	for (const listener of heard.get(name) ?? []) listener({ data: JSON.stringify(data) });
};
const settled = () => new Promise((done) => setTimeout(done, 20));
/** Past the second after which the words written here are given to the server. */
const rested = () => new Promise((done) => setTimeout(done, 1100));

beforeEach(() => void puts.splice(0));

test('a list read before another page gave its draft, answered after: the draft is not taken away, here or there', async () => {
	followDrafts();
	await settled();
	// The main chat's words, not on the server yet: this page would give them too, in a second.
	lists.shift()!({});
	await settled();
	tell('open');
	await settled();
	tell('chat-draft', { id: 'early', text: words, at: 50, from: 'the main chat' });
	lists.shift()!({});
	await rested();
	assert.equal(draftWords('early'), words);
	assert.deepEqual(puts, []);
});

test('a draft emptied elsewhere empties it here, whatever a list read before says, and is not given back', async () => {
	tell('chat-draft', { id: 'sent', text: words, at: 50, from: 'another device' });
	assert.equal(draftWords('sent'), words);
	tell('open');
	await settled();
	tell('chat-draft', { id: 'sent', text: '', at: 60, from: 'another device' });
	lists.shift()!({ early: { text: words, at: 50 }, sent: { text: words, at: 50 } });
	await rested();
	assert.equal(draftWords('sent'), '');
	assert.equal(draftWords('early'), words);
	assert.deepEqual(puts, []);
});

test('a draft gone from the server while the line was lost is let go here too', async () => {
	tell('open');
	await settled();
	lists.shift()!({});
	await rested();
	assert.equal(draftWords('early'), '');
	assert.deepEqual(puts, []);
});

test('words written here and not on the server yet are given to it after a second', async () => {
	keepDraft('new', '新写的');
	await rested();
	assert.deepEqual(puts, [{ id: 'new', text: '新写的' }]);
});
