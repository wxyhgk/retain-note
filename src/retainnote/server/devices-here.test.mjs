import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DevicesHere, GONE_AFTER } from './devices-here.mjs';

test('who has the RetainNote open: each page what it looks at, the one in front first; gone when it says so or is not heard from; every change told', () => {
	let now = 1000;
	const board = new DevicesHere({ now: () => now });
	const told = [];
	const stop = board.subscribe((pages) => told.push(pages.map((page) => page.client)));
	board.report('page-mac-aaaa', null, { kind: 'article', slug: 'note', title: '笔记' }, false);
	now += 10;
	board.report('page-ipad-bbbb', '我的 iPad', { kind: 'chat', id: 'chat-1', title: '对话', extra: 'x' }, true);
	assert.deepEqual(board.list().map((page) => [page.client, page.device, page.view, page.active]), [
		['page-ipad-bbbb', '我的 iPad', { kind: 'chat', id: 'chat-1', title: '对话' }, true],
		['page-mac-aaaa', null, { kind: 'article', slug: 'note', title: '笔记' }, false],
	]);
	// What it cannot name: nothing to open.
	board.report('page-other-cccc', null, { kind: 'article' });
	assert.deepEqual(board.list().find((page) => page.client === 'page-other-cccc').view, { kind: 'other', title: '' });
	board.leave('page-other-cccc');
	// Not heard from: gone.
	now += GONE_AFTER + 1;
	board.report('page-ipad-bbbb', '我的 iPad', { kind: 'chat', id: 'chat-1', title: '对话' });
	assert.deepEqual(board.list().map((page) => page.client), ['page-ipad-bbbb']);
	assert.ok(told.length >= 4);
	// No page id: nothing kept.
	board.report(null, null, { kind: 'other' });
	assert.equal(board.list().length, 1);
	stop();
});
