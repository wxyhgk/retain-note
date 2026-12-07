import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { agentDispatch } from './automation-dispatch.mjs';
import { Automations } from './automations.mjs';
import { nextRun, ruleOf } from './schedule.mjs';
import { createTimerTools, localTime, parseLocalTime, TIMER_LIMITS, timerRule } from './timer-tools.mjs';

// An AI's own timers (set_timer, list_timers, cancel_timer): 定时任务 of its conversation, told there when due.

const at = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'timers-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

/** A conversation as agentDispatch has it: told a prompt, it answers `answer` a moment later. */
function conversation(id, answer = '算完了，能量 -76.4') {
	const listeners = new Set();
	const told = [];
	const session = {
		id,
		agent: { id: 'pi', name: 'pi' },
		state: 'idle',
		items: [],
		told,
		subscribe(listener) {
			listeners.add(listener);
			listener();
			return () => listeners.delete(listener);
		},
		set(state) {
			session.state = state;
			for (const listener of [...listeners]) listener();
		},
		prompt(text, options, with_) {
			told.push({ text, rules: options?.rules ?? [], via: with_?.via ?? null });
			session.items.push({ kind: 'user', text });
			session.set('running');
			setTimeout(() => {
				session.items.push({ kind: 'message', id: `m${session.items.length}`, text: answer });
				session.set('idle');
			}, 5);
		},
		putItem(item) {
			const index = session.items.findIndex((each) => each.id === item.id);
			if (index >= 0) session.items[index] = item;
		},
	};
	return session;
}

/** The AI panel's conversations, as the dispatch asks for them: those `known`, any other gone (404). */
function panelOf(known) {
	return {
		awake: async (id) => {
			const found = known.get(id);
			if (!found) throw Object.assign(new Error('没有这个对话'), { statusCode: 404 });
			return found;
		},
		begun: async () => {
			throw new Error('an AI’s timer never begins a conversation');
		},
	};
}

const call = (tools, name, input = {}) => tools.find((tool) => tool.name === name).execute('call-1', input);

test('a time the AI writes: this machine’s local time, or one with its zone; a schedule as a 定时任务’s rule', () => {
	assert.equal(parseLocalTime('2026-12-05T14:30'), at(2026, 12, 5, 14, 30));
	assert.equal(parseLocalTime('2026-12-05 14:30:00'), at(2026, 12, 5, 14, 30));
	assert.equal(parseLocalTime('2026-12-05T06:30:00Z'), Date.UTC(2026, 11, 5, 6, 30));
	for (const wrong of ['明天下午', '2026-02-30T10:00', '2026-12-05', 42]) assert.equal(parseLocalTime(wrong), null, String(wrong));
	assert.equal(localTime(at(2026, 1, 2, 3, 4)), '2026-01-02 03:04');

	const now = at(2026, 12, 5, 14, 0);
	assert.deepEqual(timerRule({ kind: 'once', in_minutes: 30 }, now), { unit: 'once', at: at(2026, 12, 5, 14, 30) });
	assert.deepEqual(timerRule({ kind: 'once', at: '2026-12-06T09:00' }, now), { unit: 'once', at: at(2026, 12, 6, 9, 0) });
	assert.deepEqual(timerRule({ kind: 'daily', time: '9:05' }, now), { unit: 'daily', hour: 9, minute: 5 });
	// Ramet’s days (1 Monday … 7 Sunday) as the rule's (0 Sunday … 6 Saturday).
	assert.deepEqual(timerRule({ kind: 'weekly', days: [1, 7], time: '08:00' }, now), { unit: 'weekly', hour: 8, minute: 0, weekdays: [1, 0] });
	assert.deepEqual(timerRule({ kind: 'every', minutes: 120 }, now), { unit: 'minute', interval: 120 });
	// Too soon, too far, too often, not a time.
	assert.throws(() => timerRule({ kind: 'once', in_minutes: 0.5 }, now), /分钟以后/u);
	assert.throws(() => timerRule({ kind: 'once', at: '2026-12-05T13:00' }, now), /分钟以后/u);
	assert.throws(() => timerRule({ kind: 'once', in_minutes: (TIMER_LIMITS.aheadDays + 1) * 1440 }, now), /天以后/u);
	assert.throws(() => timerRule({ kind: 'every', minutes: 5 }, now), /minutes/u);
	assert.throws(() => timerRule({ kind: 'once', at: '明天' }, now), /YYYY-MM-DDTHH:MM/u);
	assert.throws(() => timerRule({ kind: 'yearly' }, now), /once、daily/u);

	// Once: its time, then never again.
	const once = ruleOf({ unit: 'once', at: at(2026, 12, 5, 14, 30) });
	assert.equal(nextRun(once, now), at(2026, 12, 5, 14, 30));
	assert.equal(nextRun(once, at(2026, 12, 5, 14, 30)), null);
	assert.throws(() => ruleOf({ unit: 'once' }), /什么时候/u);
});

test('set_timer: a 定时任务 of its conversation, run there once when due, its answer told; then never again', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const time = { now: at(2026, 12, 5, 14, 0) };
	const now = () => time.now;
	const session = conversation('chat-a');
	const ended = [];
	const automations = new Automations({ file, now, dispatch: agentDispatch({ panel: panelOf(new Map([['chat-a', session]])), conversations: null }), ended: (task, run, outcome) => ended.push({ task: task.id, outcome }) });
	const tools = createTimerTools({ automations, session, now });
	assert.deepEqual(tools.map((tool) => tool.name), ['set_timer', 'watch_page', 'list_timers', 'cancel_timer']);

	const set = await call(tools, 'set_timer', { name: '看计算', instruction: '看看 H2O 的计算算完没有，算完了把能量写进页面', schedule: { kind: 'once', in_minutes: 30 } });
	const { id } = set.details.timer;
	assert.match(set.content[0].text, /已设定时「看计算」.*2026-12-05 14:30/u);
	const task = await automations.get(id);
	assert.deepEqual(task.timer, { conversation: 'chat-a', setAt: time.now });
	assert.equal(task.conversationId, 'chat-a');
	assert.equal(task.nextRunAt, at(2026, 12, 5, 14, 30));
	assert.equal(task.agent, 'pi');
	assert.match((await call(tools, 'list_timers')).content[0].text, /看计算/u);

	// Not yet: nothing; due: told in its conversation, as a reminder it set itself.
	time.now = at(2026, 12, 5, 14, 20);
	assert.deepEqual(await automations.tick(), []);
	time.now = at(2026, 12, 5, 14, 31);
	assert.equal((await automations.tick()).length, 1);
	await automations.settled();
	assert.equal(session.told.length, 1);
	assert.match(session.told[0].text, /^\[定时提醒\] 你在 2026-12-05 14:00 设的定时「看计算」到点了/u);
	assert.match(session.told[0].text, /看看 H2O 的计算/u);
	assert.match(session.told[0].rules[0], /set_timer/u);
	// Said as the timer's, not the author's (progress.mjs `automated`: the page does not call them for it).
	assert.equal(session.told[0].via, 'automation');
	const done = await automations.get(id);
	assert.equal(done.runs[0].status, 'succeeded');
	assert.equal(done.runs[0].conversationId, 'chat-a');
	assert.equal(done.nextRunAt, null);
	assert.equal(ended[0].outcome.answer, '算完了，能量 -76.4');
	// Never again.
	time.now = at(2026, 12, 6, 14, 31);
	assert.deepEqual(await automations.tick(), []);
	assert.equal(session.told.length, 1);
});

test('due while its conversation is busy: waited for; its conversation gone: failed and paused, no new one begun', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const time = { now: at(2026, 12, 5, 14, 0) };
	const now = () => time.now;
	const session = conversation('chat-a');
	const known = new Map([['chat-a', session]]);
	const automations = new Automations({ file, now, dispatch: agentDispatch({ panel: panelOf(known), conversations: null, idleWait: 2000 }) });
	const tools = createTimerTools({ automations, session, now });
	const { details } = await call(tools, 'set_timer', { name: '每天看论文', instruction: '看看新论文', schedule: { kind: 'daily', time: '15:00' } });

	session.state = 'running';
	time.now = at(2026, 12, 5, 15, 0);
	await automations.tick();
	await new Promise((done) => setTimeout(done, 20));
	assert.equal(session.told.length, 0);
	session.set('idle');
	await automations.settled();
	assert.equal(session.told.length, 1);
	assert.equal((await automations.get(details.timer.id)).nextRunAt, at(2026, 12, 6, 15, 0));

	known.delete('chat-a');
	time.now = at(2026, 12, 6, 15, 0);
	await automations.tick();
	await automations.settled();
	const shown = await automations.get(details.timer.id);
	assert.equal(shown.runs[0].status, 'failed');
	assert.match(shown.runs[0].error, /对话已经不在/u);
	assert.equal(shown.enabled, false);
	assert.equal(shown.nextRunAt, null);
});

test('limits: so many waiting in a conversation and in all, so many set a day; cancel only its own; none from a conversation that only reads or may not', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const time = { now: at(2026, 12, 5, 14, 0) };
	const now = () => time.now;
	const automations = new Automations({ file, now, dispatch: async () => ({ status: 'succeeded' }) });
	const sets = new Map();
	const mine = createTimerTools({ automations, session: conversation('chat-a'), now, sets });
	const theirs = createTimerTools({ automations, session: conversation('chat-b'), now, sets });
	const once = (n) => ({ name: `提醒 ${n}`, instruction: '看一下', schedule: { kind: 'once', in_minutes: 10 + n } });

	const ids = [];
	for (let n = 0; n < TIMER_LIMITS.pending; n += 1) ids.push((await call(mine, 'set_timer', once(n))).details.timer.id);
	await assert.rejects(call(mine, 'set_timer', once(9)), /没到点的定时/u);
	// Another conversation's are its own.
	const other = (await call(theirs, 'set_timer', once(1))).details.timer.id;
	await assert.rejects(call(mine, 'cancel_timer', { id: other }), /没有 id 为/u);
	assert.equal(JSON.parse((await call(mine, 'list_timers')).content[0].text).timers.length, TIMER_LIMITS.pending);

	// Cancelled: room for one more; but no more than so many set in a day (a chain of timers, cut off).
	await call(mine, 'cancel_timer', { id: ids[0] });
	assert.equal((await automations.list()).tasks.some((task) => task.id === ids[0]), false);
	for (let n = TIMER_LIMITS.pending; n < TIMER_LIMITS.perDay; n += 1) {
		await call(mine, 'set_timer', once(n));
		await call(mine, 'cancel_timer', { id: JSON.parse((await call(mine, 'list_timers')).content[0].text).timers[0].id });
	}
	await assert.rejects(call(mine, 'set_timer', once(99)), /一天里已经设了/u);
	// A day later, again.
	time.now += 24 * 60 * 60_000 + 1;
	await call(mine, 'set_timer', once(100));

	// Bad asks: refused, nothing made.
	const before = (await automations.list()).tasks.length;
	await assert.rejects(call(theirs, 'set_timer', { name: '', instruction: 'x', schedule: { kind: 'once', in_minutes: 10 } }), /name/u);
	await assert.rejects(call(theirs, 'set_timer', { name: 'x', instruction: 'x', schedule: { kind: 'every', minutes: 1 } }), /minutes/u);
	assert.equal((await automations.list()).tasks.length, before);

	const reading = createTimerTools({ automations, session: conversation('chat-c'), now, readOnly: true });
	await assert.rejects(call(reading, 'set_timer', once(1)), /只读/u);
	const child = createTimerTools({ automations, session: conversation('chat-d'), now, mayNot: () => '子任务不能设定时' });
	await assert.rejects(call(child, 'set_timer', once(1)), /子任务不能设定时/u);
});

test('in all, no more than so many waiting', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const now = () => at(2026, 12, 5, 14, 0);
	const automations = new Automations({ file, now, dispatch: async () => ({ status: 'succeeded' }) });
	for (let n = 0; n < TIMER_LIMITS.total; n += 1) {
		await automations.create({ name: `t${n}`, prompt: 'x', agent: 'pi', rule: { unit: 'once', at: now() + 3_600_000 } }, { timer: { conversation: `chat-${n}`, setAt: now() } });
	}
	const tools = createTimerTools({ automations, session: conversation('chat-new'), now });
	await assert.rejects(call(tools, 'set_timer', { name: 'x', instruction: 'x', schedule: { kind: 'once', in_minutes: 10 } }), /所有对话加起来/u);
	// The author's own tasks are not among them.
	await automations.create({ name: '晨读', prompt: 'x', agent: 'pi', rule: { unit: 'daily', hour: 8, minute: 0 } });
	assert.equal((await automations.list()).tasks.filter((task) => task.timer).length, TIMER_LIMITS.total);
});

test('watch_page: told in its conversation once a page it watches (or one under it) has changed and been left alone; not of its own turns', async (t) => {
	const file = join(await folder(t), 'automations.json');
	const time = { now: at(2026, 12, 5, 14, 0) };
	const now = () => time.now;
	const session = conversation('chat-a', '[quiet] 看过了，只是改了错字');
	const automations = new Automations({ file, now, dispatch: agentDispatch({ panel: panelOf(new Map([['chat-a', session]])), conversations: null }) });
	const titles = new Map([['project', '项目'], ['table', '计算记录'], ['row', 'H2O'], ['other', '别的']]);
	const pages = async () => [{ slug: 'project' }, { slug: 'table', parent: 'project' }, { slug: 'row', parent: 'table' }, { slug: 'other' }];
	const tools = createTimerTools({ automations, session, now, pageOf: async (slug) => titles.get(slug) ?? null });

	await assert.rejects(call(tools, 'watch_page', { page: 'nothing' }), /没有文件夹名为 nothing/u);
	await assert.rejects(call(tools, 'watch_page', { page: '../x' }), /没有文件夹名/u);
	await assert.rejects(call(tools, 'watch_page', { page: 'project', quiet_minutes: 0 }), /quiet_minutes/u);
	const watched = await call(tools, 'watch_page', { page: 'project', quiet_minutes: 5, instruction: '核对能量的单位' });
	const { id } = watched.details.timer;
	assert.match(watched.content[0].text, /已盯着「项目」和它下面的页面/u);
	assert.equal((await automations.get(id)).nextRunAt, null);
	assert.deepEqual(watched.details.timer.watching, { page: 'project', subtree: true, quiet_minutes: 5 });
	await assert.rejects(call(tools, 'watch_page', { page: 'project' }), /已经在盯着/u);

	// Another page: nothing; its conversation at a turn (what it writes itself): nothing.
	assert.deepEqual(await automations.noted([{ slug: 'other' }], { pages }), []);
	assert.deepEqual(await automations.noted([{ slug: 'row' }], { pages, busy: (id) => id === 'chat-a' }), []);
	// A row two pages under it: due once left alone 5 minutes; changed again meanwhile, later.
	assert.deepEqual(await automations.noted([{ slug: 'row' }], { pages }), [id]);
	assert.equal((await automations.get(id)).nextRunAt, at(2026, 12, 5, 14, 5));
	time.now = at(2026, 12, 5, 14, 3);
	await automations.noted([{ slug: 'table' }, { slug: 'other' }], { pages });
	time.now = at(2026, 12, 5, 14, 6);
	assert.deepEqual(await automations.tick(), []);
	time.now = at(2026, 12, 5, 14, 8);
	assert.equal((await automations.tick()).length, 1);
	await automations.settled();
	assert.equal(session.told.length, 1);
	assert.match(session.told[0].text, /^\[页面有改动\] .*「盯着 项目」（页面 project 和它下面的页面.*这些页面改了：row、table，已经停手 5 分钟了/u);
	assert.match(session.told[0].text, /核对能量的单位/u);
	const shown = await automations.get(id);
	assert.equal(shown.runs[0].status, 'succeeded');
	assert.equal(shown.runs[0].quiet, true);
	// Gathered anew; still watching (no next time till the next change).
	assert.deepEqual(shown.timer.watch.pending, []);
	assert.equal(shown.nextRunAt, null);
	assert.equal(shown.enabled, true);
	time.now = at(2026, 12, 6, 9, 0);
	assert.deepEqual(await automations.tick(), []);
	await automations.noted([{ slug: 'project' }], { pages });
	time.now = at(2026, 12, 6, 9, 6);
	await automations.tick();
	await automations.settled();
	assert.equal(session.told.length, 2);
	assert.match(session.told[1].text, /这些页面改了：project/u);

	// Not the pages under it, when asked so.
	const alone = await call(tools, 'watch_page', { page: 'table', subtree: false });
	assert.deepEqual(await automations.noted([{ slug: 'row' }], { pages }), [id]);
	assert.deepEqual(await automations.noted([{ slug: 'table' }], { pages }), [id, alone.details.timer.id]);
	// Listed and cancelled as timers are; no more than so many watched.
	assert.equal(JSON.parse((await call(tools, 'list_timers')).content[0].text).timers.filter((each) => each.watching).length, 2);
	await call(tools, 'cancel_timer', { id: alone.details.timer.id });
	for (const page of ['other', 'row']) await call(tools, 'watch_page', { page });
	titles.set('a', 'A').set('b', 'B');
	await call(tools, 'watch_page', { page: 'a' });
	await call(tools, 'watch_page', { page: 'b' });
	titles.set('c', 'C');
	await assert.rejects(call(tools, 'watch_page', { page: 'c' }), /已经盯着 5 处/u);
});
