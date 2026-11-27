import assert from 'node:assert/strict';
import test from 'node:test';

import { saveArticle, findInArticles } from '../src/retainnote/api/articles.ts';
import { isOwnWriter } from '../src/retainnote/api/http.ts';
import { WRITE_ORIGIN_HEADER } from '../src/retainnote/disk-change.mjs';
import { writesSettled } from '../src/retainnote/state/writes.ts';

test('article API writes keep the disk watcher aware until their response settles', async (t) => {
	const originalFetch = globalThis.fetch;
	t.after(() => { globalThis.fetch = originalFetch; });

	let answer!: (response: Response) => void;
	let headers: Headers;
	globalThis.fetch = (_url, options) => new Promise<Response>((resolve) => {
		headers = new Headers(options?.headers);
		answer = resolve;
	});

	const writing = saveArticle('note', 'New source', 'old');
	const writer = headers!.get(WRITE_ORIGIN_HEADER);
	assert.match(writer ?? '', /^[a-f0-9]{32}$/u);
	assert.equal(isOwnWriter(writer ?? undefined), true);
	assert.equal(headers!.get('content-type'), 'application/json');

	let settled = false;
	const waiting = writesSettled().then(() => { settled = true; });
	await Promise.resolve();
	assert.equal(settled, false);

	answer(Response.json({ revision: 'new', problems: [] }));
	assert.deepEqual(await writing, { revision: 'new', problems: [] });
	await waiting;
	assert.equal(settled, true);

	const searching = findInArticles('New source', {});
	assert.equal(headers!.has(WRITE_ORIGIN_HEADER), false);
	await writesSettled();
	answer(Response.json({ results: [] }));
	assert.deepEqual(await searching, { results: [] });
});
