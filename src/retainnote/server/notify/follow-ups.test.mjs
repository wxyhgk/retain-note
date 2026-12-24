import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ToReview } from '../articles/to-review.mjs';
import { untoldNotices } from './assistant.mjs';
import { conversationCards, FollowUps } from './follow-ups.mjs';
import { NoticeInbox } from './notice-inbox.mjs';

const goal = { status: 'active', objective: '整理实验数据', updated: '2026-12-12' };
const plan = { id: 'p', kind: 'plan', entries: [
	{ status: 'completed', content: '读记录' },
	{ status: 'pending', content: '写结论' },
	{ status: 'in_progress', content: '核对结果' },
] };
const library = { chats: { archived: { archived: true }, nested: { folder: 'a' } }, folders: [{ id: 'a', archived: true }] };

test('only latest unfinished plans and active goals, without archived or delegated work', () => {
	const cards = conversationCards([
		{ id: 'saved', items: [plan] },
		{ id: 'finished', items: [plan, { ...plan, entries: [plan.entries[0]] }] },
		{ id: 'both', goal, items: [plan], state: 'running' },
		{ id: 'paused', goal: { ...goal, status: 'paused' }, items: [plan] },
		{ id: 'archived', goal }, { id: 'nested', goal }, { id: 'delegate', goal, delegatedFrom: {} },
	], library);
	assert.deepEqual(cards.map((item) => item.conversation), ['saved', 'both']);
	assert.equal(cards[0].kind, 'plan');
	assert.equal(cards[1].step, '核对结果');
	assert.equal(cards[1].busy, true);
	assert.equal(cards[1].done, 1);
	assert.equal(cards[1].total, 3);
});

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-follow-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	const clock = { now: new Date(2026, 11, 12, 9, 0).getTime(), quiet: '', memory: true };
	const now = () => clock.now;
	const inbox = new NoticeInbox({ now });
	const live = { id: 'a', title: '活跃的对话', goal, items: [] };
	const options = {
		root, blogRoot, now, inbox,
		conversations: {
			store: { list: async () => [{ ...live, title: '过时的标题' }] },
			live: () => [live], get: () => live,
		},
		chatLibrary: { shown: async () => library },
		memory: {
			on: async () => clock.memory,
			snapshot: async () => {
				assert.ok(clock.memory);
				return new Map([['projects.md', '2026-12-14 交稿']]);
			},
		},
		automations: { list: async () => ({ tasks: [{ enabled: true, name: '整理', nextRunAt: now() + 60000 }] }) },
		dailyBrief: { latest: async () => ({ date: '2026-12-12', text: '已有简报' }) },
		notifier: { settings: async () => ({ quiet: clock.quiet }), send: () => assert.fail('no outbound messages') },
	};
	return { root, blogRoot, live, inbox, clock, service: new FollowUps(options), reopen: () => new FollowUps(options) };
}

test('live goals, reviews, enabled memory dates, local brief and scheduled tasks have real sources', async (t) => {
	const { service, root, blogRoot, clock } = await fixture(t);
	await mkdir(join(blogRoot, 'draft'), { recursive: true });
	const review = new ToReview({ file: join(root, 'to-review.json') });
	await review.touched('draft', { files: [{ path: 'index.md', status: 'changed' }], by: { outside: true } });
	const { writeFile } = await import('node:fs/promises');
	await writeFile(join(blogRoot, 'draft', 'index.md'), 'test');
	const { items, brief } = await service.shown();
	assert.deepEqual(items.map((item) => item.kind), ['goal', 'review', 'task', 'memory']);
	assert.equal(items[0].source, '活跃的对话');
	assert.equal(items[1].page, 'draft');
	assert.equal(items[3].source, 'projects.md');
	assert.equal(brief.text, '已有简报');
	clock.memory = false;
	await review.seen('draft');
	assert.deepEqual((await service.shown()).items.map((item) => item.kind), ['goal', 'task']);
});

test('ignore, restore and snooze survive restart without persisting source text or hiding a new goal', async (t) => {
	const { service, reopen, live } = await fixture(t);
	const { id } = (await service.shown()).items[0];
	await service.change({ action: 'ignore', id });
	assert.equal((await reopen().shown()).items[0].state, 'ignored');
	assert.doesNotMatch(await readFile(service.file, 'utf8'), /实验数据|活跃的对话/u);
	await service.change({ action: 'restore', id });
	assert.equal((await reopen().shown()).items[0].state, 'ready');
	await service.change({ action: 'later', id });
	assert.equal((await reopen().shown()).items[0].state, 'later');
	live.goal = { ...goal, objective: '改过的新目标' };
	assert.equal((await reopen().shown()).items[0].state, 'ready');
	await assert.rejects(service.change({ action: 'ignore', id }), { statusCode: 409 });
	await assert.rejects(service.change({ action: 'ignore', id: '../x' }), { statusCode: 400 });
});

test('due snoozes coalesce locally once after quiet hours, without sending to the model', async (t) => {
	const { service, clock, inbox, reopen } = await fixture(t);
	const { items } = await service.shown();
	await Promise.all(items.filter((item) => ['goal', 'memory'].includes(item.kind)).map((item) => service.change({ action: 'later', id: item.id })));
	clock.now += 3600000;
	clock.quiet = '09:00-11:00';
	await service.check();
	assert.equal((await inbox.list()).items.length, 0);
	clock.now += 3600000;
	const restarted = reopen();
	await Promise.all([restarted.check(), restarted.check()]);
	const notices = (await inbox.list()).items;
	assert.equal(notices.length, 1);
	assert.match(notices[0].title, /2/u);
	assert.equal(notices[0].body, '');
	assert.equal(notices[0].kind, 'follow-up');
	assert.deepEqual(untoldNotices({ items: [{ kind: 'notified', notice: 'follow-up' }], putItem() {} }), {});
});

test('reminders can be disabled and resolved items do not notify', async (t) => {
	const { service, live, clock, inbox, reopen } = await fixture(t);
	const { id } = (await service.shown()).items[0];
	await service.change({ action: 'later', id });
	await service.change({ action: 'reminders', enabled: false });
	assert.equal((await reopen().shown()).reminders, false);
	clock.now += 3600000;
	await service.check();
	await service.change({ action: 'reminders', enabled: true });
	await service.change({ action: 'later', id });
	live.goal = null;
	clock.now += 3600000;
	await service.check();
	assert.equal((await inbox.list()).items.length, 0);
});
