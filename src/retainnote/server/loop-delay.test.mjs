import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { addressLabel, watchLoop } from './loop-delay.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const hold = (ms) => {
	const until = Date.now() + ms;
	while (Date.now() < until);
};

test('a stall: how long, and what was going on in it (not a stream left open long before); each minute written down', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'loop-delay-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	await mkdir(join(root, 'cache'));
	const file = join(root, 'cache', 'loop-delay-main.jsonl');
	const loop = watchLoop({ name: 'main', file, stallAt: 80, window: 60_000, context: () => ({ answering: 2 }) });
	t.after(() => loop.stop());

	await wait(120);
	const work = loop.track('POST /api/retainnote/articles/*');
	hold(250);
	work();
	await wait(120);

	const { stalls } = loop.describe();
	// The one held up here (the test's own start may hold the loop up too).
	const stall = stalls.find(({ busy }) => busy.length);
	assert.ok(stall, JSON.stringify(stalls));
	assert.ok(stall.ms >= 150, `held up ${stall.ms} ms`);
	assert.deepEqual(stall.busy, ['POST /api/retainnote/articles/*']);
	assert.equal(stall.answering, 2);
	assert.equal(stall.name, 'main');

	loop.flush();
	const lines = (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
	assert.deepEqual(lines.map(({ kind }) => kind), [...stalls.map(() => 'stall'), 'minute']);
	const minute = lines.at(-1);
	assert.ok(minute.max >= 150, `max ${minute.max}`);
	assert.equal(minute.stalls, stalls.length);
	assert.ok(minute.busy > 0 && minute.busy <= 1);
	assert.equal(loop.describe().minutes.length, 1);
});

test('with no file: the minutes kept for the runtime status only', async (t) => {
	const loop = watchLoop({ name: 'ai' });
	t.after(() => loop.stop());
	await wait(100);
	loop.flush();
	const { name, minutes, now } = loop.describe();
	assert.equal(name, 'ai');
	assert.equal(minutes.length, 1);
	assert.ok(minutes[0].p99 >= 0 && typeof now.max === 'number');
});

test('a request’s address without the names of its pages and conversations', () => {
	assert.equal(addressLabel('POST', '/api/retainnote/conversations/7f3a9c2e-1b4d/prompt?x=1'), 'POST /api/retainnote/conversations/*/prompt');
	assert.equal(addressLabel('GET', '/api/retainnote/articles/%E7%AC%94%E8%AE%B0/source'), 'GET /api/retainnote/articles/*/source');
	assert.equal(addressLabel('POST', '/rpc/capability.execute'), 'POST /rpc/capability.execute');
});

test('sampled (RETAINNOTE_LOOP_PROFILE=1): a stall put down to the function it was spent in', async (t) => {
	const { cpuSampler } = await import('./loop-profile.mjs');
	const root = fileURLToPath(new URL('../../..', import.meta.url));
	const loop = watchLoop({ name: 'main', stallAt: 80, profile: cpuSampler({ root }) });
	t.after(() => loop.stop());
	await wait(120);
	function sortTheWholeLibrary() {
		hold(250);
	}
	sortTheWholeLibrary();
	await wait(120);
	loop.flush();
	const stall = loop.describe().stalls.find(({ ms }) => ms >= 150);
	assert.ok(stall?.where, JSON.stringify(loop.describe().stalls));
	assert.match(stall.where.own[0].what, /^(sortTheWholeLibrary|hold) \(src\/retainnote\/server\/loop-delay\.test\.mjs:\d+\)$/u);
	assert.ok(stall.where.own[0].ms >= 100, JSON.stringify(stall.where));
});
