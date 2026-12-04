import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { inQuiet, Notifier, quietWindow } from './notifier.mjs';

async function made(t, { at = Date.parse('2026-11-22T12:00:00') } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'notifier-'));
	let now = at;
	const notifier = new Notifier({ settingsFile: join(root, 'settings.json'), sentFile: join(root, 'sent.json'), now: () => now });
	const got = [];
	let ready = true;
	notifier.addChannel({ name: 'qq', ready: () => ready, send: async (notice) => void got.push(notice) });
	t.after(async () => {
		notifier.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { notifier, got, later: (minutes) => (now += minutes * 60_000), unready: () => (ready = false) };
}

test('at the Mac: not sent (the page says it); away for a while: sent; always: sent at the Mac too', async (t) => {
	const { notifier, got, later } = await made(t);
	assert.equal(await notifier.send({ kind: 'job', title: '算完了' }), 'here');
	later(11);
	assert.equal(await notifier.away(), true);
	assert.equal(await notifier.send({ kind: 'job', title: '算完了' }), 'sent');
	notifier.seen();
	assert.equal(await notifier.send({ kind: 'job', title: '又一个' }), 'here');
	await notifier.set({ always: true });
	assert.equal(await notifier.send({ kind: 'job', title: '又一个' }), 'sent');
	assert.deepEqual(got.map((notice) => notice.title), ['算完了', '又一个']);
	got.length = 0;
	// What the author asked for from the channel itself: sent at the Mac too, the kind off too; once per key.
	await notifier.set({ kinds: { 'ai-done': false } });
	assert.equal(await notifier.send({ kind: 'ai-done', title: '答复', key: 'ai-done:c:u', force: true }), 'sent');
	assert.equal(await notifier.send({ kind: 'ai-done', title: '答复', key: 'ai-done:c:u' }), 'off');
	assert.equal(await notifier.send({ kind: 'ai-done', title: '答复', key: 'ai-done:c:u', force: true }), 'again');
	// A test is sent at the Mac.
	await notifier.set({ always: false });
	assert.equal(await notifier.send({ kind: 'test', title: '测试' }), 'sent');
});

test('once per key; a kind turned off; no channel ready', async (t) => {
	const { notifier, got, later, unready } = await made(t);
	later(30);
	assert.equal(await notifier.send({ kind: 'job', title: '一', key: 'job:1:a' }), 'sent');
	assert.equal(await notifier.send({ kind: 'job', title: '一', key: 'job:1:a' }), 'again');
	await notifier.set({ kinds: { job: false } });
	assert.equal(await notifier.send({ kind: 'job', title: '二', key: 'job:2:a' }), 'off');
	assert.equal((await notifier.settings()).kinds['ai-done'], true);
	unready();
	assert.equal(await notifier.send({ kind: 'brief', title: '简报' }), 'nowhere');
	assert.equal(got.length, 1);
});

test('免打扰: a window, across midnight too; refused when not one', async (t) => {
	assert.deepEqual(quietWindow('22:00-08:00'), { from: 1320, to: 480 });
	assert.equal(quietWindow('25:00-08:00'), null);
	assert.equal(quietWindow('8点'), null);
	const night = Date.parse('2026-11-22T23:30:00');
	assert.equal(inQuiet(quietWindow('22:00-08:00'), night), Date.parse('2026-11-23T08:00:00'));
	assert.equal(inQuiet(quietWindow('22:00-08:00'), Date.parse('2026-11-22T12:00:00')), null);
	assert.equal(inQuiet(quietWindow('13:00-14:00'), Date.parse('2026-11-22T13:30:00')), Date.parse('2026-11-22T14:00:00'));
	const { notifier, got, later } = await made(t, { at: night });
	later(30);
	await notifier.set({ quiet: '22:00-08:00' });
	assert.equal(await notifier.send({ kind: 'found', title: '新文章' }), 'held');
	assert.equal(await notifier.send({ kind: 'ai-waiting', title: '在等你', urgent: true }), 'sent');
	assert.deepEqual(got.map((notice) => notice.title), ['在等你']);
	await assert.rejects(notifier.set({ quiet: '晚上' }), { statusCode: 400 });
	await assert.rejects(notifier.set({ awayAfter: 0 }), { statusCode: 400 });
});

test('every channel failing: refused when each said so plainly (the key free to try again), else failed (not sent again)', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'notifier-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const notifier = new Notifier({ settingsFile: join(root, 'settings.json'), sentFile: join(root, 'sent.json') });
	let failing = null;
	notifier.addChannel({ name: 'qq', ready: () => true, send: async () => {
		if (failing) throw failing;
	} });
	failing = Object.assign(new Error('not allowed'), { refused: true });
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:1', force: true }), 'refused');
	failing = null;
	assert.equal(await notifier.send({ kind: 'found', title: '发现', key: 'found:1', force: true }), 'sent');
	failing = new Error('timed out');
	assert.equal(await notifier.send({ kind: 'found', title: '又一个', key: 'found:2', force: true }), 'failed');
	failing = null;
	assert.equal(await notifier.send({ kind: 'found', title: '又一个', key: 'found:2', force: true }), 'again');
	notifier.stop();
});
