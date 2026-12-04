import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Assistant } from './assistant.mjs';

test('a push that did not reach the phone uses none of the day’s: tried again soon after, it is not refused', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'retainnote-assistant-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const results = ['nowhere', 'again', 'refused', 'sent', 'sent'];
	const sent = [];
	const notifier = { addChannel() {}, send: async (notice) => (sent.push(notice), results.shift()) };
	let now = Date.UTC(2026, 11, 4, 8);
	const assistant = new Assistant({ settingsFile: join(directory, 'settings.json'), notifier, conversations: null, panel: null, agentSettings: null, now: () => now });
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'nowhere');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'again');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'refused');
	assert.equal(await assistant.push({ title: '发现', key: 'found:watch:1' }), 'sent');
	// Sent: the next waits.
	await assert.rejects(assistant.push({ title: '又一个', key: 'found:watch:2' }), { statusCode: 429 });
	now += 5 * 60_000;
	assert.equal(await assistant.push({ title: '又一个', key: 'found:watch:2' }), 'sent');
	assert.equal(sent.length, 5);
	assert.ok(sent.every((notice) => notice.force === true && notice.push === true && notice.kind === 'found'));
});
