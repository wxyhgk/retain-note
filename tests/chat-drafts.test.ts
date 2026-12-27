import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// A page's drafts and the server's (common/chat-drafts.ts), what the server answers and tells coming in the order given
// here: a list read before a change must not undo it, and what is emptied on another device is emptied here.

type Asked = { method: string; id: string; text?: string; answer: (body: unknown) => Promise<void> };

const items = new Map<string, string>();
const asked: Asked[] = [];
const heard = new Map<string, Set<(event: unknown) => void>>();
const onDocument = new Map<string, () => void>();
const page = { visibilityState: 'visible', addEventListener: (name: string, listener: () => void) => onDocument.set(name, listener) };

/** Everything already answered taken in (the clock itself is the test's: only setTimeout is mocked). */
const settle = async () => {
	for (let turn = 0; turn < 3; turn += 1) await new Promise((done) => setImmediate(done));
};

Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => items.set(key, value), removeItem: (key: string) => items.delete(key) } });
Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
Object.defineProperty(globalThis, 'addEventListener', { configurable: true, value: () => {} });
Object.defineProperty(globalThis, 'EventSource', {
	configurable: true,
	value: class {
		addEventListener(name: string, listener: (event: unknown) => void) {
			heard.set(name, (heard.get(name) ?? new Set()).add(listener));
		}
	},
});
globalThis.fetch = ((url: string, options?: RequestInit) =>
	new Promise((done) => {
		asked.push({
			method: options?.method ?? 'GET',
			id: decodeURIComponent(url.split('/').at(-1)!),
			text: options?.body ? JSON.parse(String(options.body)).text : undefined,
			answer: (body) => (done(Response.json(body)), settle()),
		});
	})) as typeof fetch;

const { draftWords, followDrafts, keepDraft } = await import('../src/retainnote/common/chat-drafts.ts');

/** The next request the page made, answered by the test. */
async function next(method: string): Promise<Asked> {
	await settle();
	const request = asked.shift();
	assert.equal(request?.method, method);
	return request!;
}
const tell = (id: string, text: string, at: number) => {
	for (const listener of heard.get('chat-draft') ?? []) listener({ data: JSON.stringify({ id, text, at, from: 'another' }) });
	return settle();
};
/** The line to the server back: the page reads the server's drafts again. */
const back = () => {
	for (const listener of heard.get('open') ?? []) listener({});
	return settle();
};
const wait = async (ms: number) => {
	mock.timers.tick(ms);
	await settle();
};

test('a list read before a change does not undo it; emptied elsewhere, emptied here and not given back', async () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	// Written by the main chat, not yet on the server: read here from the browser's storage both share.
	items.set('retainnote.chat-drafts', JSON.stringify({ a: { text: '左边草稿', at: 1 } }));
	followDrafts();
	await back();
	await (await next('GET')).answer({ drafts: {} });
	const stale = await next('GET');
	await tell('a', '左边草稿', 10);
	await stale.answer({ drafts: {} });
	assert.equal(draftWords('a'), '左边草稿');
	await wait(3000);
	assert.deepEqual(asked, [], 'nothing of its own to give');

	// Emptied (sent) there while a list that still has it is on its way.
	await back();
	const older = await next('GET');
	await tell('a', '', 20);
	assert.equal(draftWords('a'), '');
	await older.answer({ drafts: { a: { text: '左边草稿', at: 10 } } });
	assert.equal(draftWords('a'), '');

	// Emptied while the page was not told (the line lost): the list read after says so.
	await tell('a', '又写', 30);
	await back();
	await (await next('GET')).answer({ drafts: {} });
	assert.equal(draftWords('a'), '');
	await wait(3000);
	assert.deepEqual(asked, []);
});

test('words waiting behind a list are not given once another device has changed what they were', async () => {
	keepDraft('b', '写了');
	await wait(500);
	await back();
	const list = await next('GET');
	// Its second is over, but the list comes first; meanwhile the same words are heard of, then emptied there.
	await wait(1000);
	await tell('b', '写了', 40);
	await tell('b', '', 50);
	assert.equal(draftWords('b'), '');
	await list.answer({ drafts: { b: { text: '写了', at: 40 } } });
	await wait(3000);
	assert.equal(draftWords('b'), '');
	assert.deepEqual(asked, [], 'the words sent there do not come back');
});

test('given as the page is hidden while a list is on its way: kept when that list comes without them', async () => {
	keepDraft('c', '切走前写的');
	await back();
	const list = await next('GET');
	page.visibilityState = 'hidden';
	onDocument.get('visibilitychange')!();
	await (await next('PUT')).answer({ id: 'c', text: '切走前写的', at: 60 });
	await list.answer({ drafts: {} });
	assert.equal(draftWords('c'), '切走前写的');
	await wait(3000);
	assert.deepEqual(asked, []);
	page.visibilityState = 'visible';
});

test('what another device wrote after this one is taken, not written over, when it is heard of before the answer', async () => {
	keepDraft('d', '这边');
	await wait(1000);
	const put = await next('PUT');
	await tell('d', '那边后写的', 80);
	await put.answer({ id: 'd', text: '这边', at: 70 });
	assert.equal(draftWords('d'), '那边后写的');
	await wait(3000);
	assert.deepEqual(asked, []);
	mock.timers.reset();
});
