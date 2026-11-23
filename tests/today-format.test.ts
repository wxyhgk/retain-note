import assert from 'node:assert/strict';
import test from 'node:test';

import type { TodayJob, TodayLight } from '../src/studio/api/today.ts';
import { briefLines, chatTitle, clockText, dateLine, doingText, elapsedText, greeting, jobName, jobState, pageTitle, statusOf, waitText } from '../src/studio/today/today-format.ts';

const at = (hour: number, minute = 0) => new Date(2026, 10, 23, hour, minute).getTime();

test('今天’s words: the day, the greeting, how long, a time of day', () => {
	assert.equal(dateLine(at(9)), '11月23日 · 星期一');
	assert.equal(dateLine(new Date(2026, 10, 22).getTime()), '11月22日 · 星期日');
	assert.equal(dateLine(new Date(2026, 0, 5).getTime()), '1月5日 · 星期一');
	assert.deepEqual([3, 8, 12, 15, 21].map((hour) => greeting(at(hour))), ['夜深了', '早上好', '中午好', '下午好', '晚上好']);
	assert.equal(elapsedText(-5), '0 秒');
	assert.equal(elapsedText(42_400), '42 秒');
	assert.equal(elapsedText(3 * 60_000 + 59_000), '3 分钟');
	assert.equal(elapsedText(65 * 60_000), '1 小时 5 分');
	assert.equal(elapsedText(2 * 3_600_000), '2 小时');
	assert.equal(elapsedText(50 * 3_600_000), '2 天');
	assert.equal(clockText(at(9, 5)), '09:05');
});

test('what a conversation waits for or does; a calculation’s name and state; titles not given', () => {
	assert.equal(waitText({ kind: 'permission', count: 1 }), '等你允许');
	assert.equal(waitText({ kind: 'question', count: 3 }), '等你回答（共 3 处）');
	assert.equal(doingText({ kind: 'tool', title: 'crest ts.xyz', toolKind: 'execute' }), 'crest ts.xyz');
	assert.equal(doingText({ kind: 'thinking' }), '在想');
	assert.equal(doingText({ kind: 'writing' }), '在写回答');
	assert.equal(doingText(null), '在做事');
	assert.equal(jobName({ title: '过渡态', id: 'ts', molecule: 'C6H8' }), '过渡态 · C6H8');
	assert.equal(jobName({ title: '', id: 'opt', molecule: '' }), 'opt');
	assert.equal(jobState('queued'), '排队中');
	assert.equal(chatTitle(' '), '新对话');
	assert.equal(pageTitle(''), '无标题');
});

const job = (over: Partial<TodayJob>): TodayJob => ({ slug: 'p', article: 'P', id: 'opt', run: '1', title: '', molecule: '', program: 'xtb', host: '本机', state: 'running', created: 0, started: 0, finished: null, error: '', ...over });

test('the status line: one waiting on the author before one at work; the calculations; QQ when set up', () => {
	assert.deepEqual(statusOf(null), { ai: null, moreAi: 0, waiting: 0, nextWaiting: null, jobs: [], qq: null });
	const today: TodayLight = {
		now: at(15),
		date: '2026-11-23',
		waiting: [
			{ id: 'b', title: '', kind: 'question', what: '用哪个？', count: 1, since: at(14, 50) },
			{ id: 'a', title: '基组', kind: 'permission', what: 'xtb', count: 2, since: at(14, 40) },
		],
		running: [
			{ id: 'c', title: '过渡态', doing: { kind: 'thinking' }, since: at(14, 55) },
			{ id: 'a', title: '基组', doing: null, since: at(14, 30) },
		],
		jobs: { running: [job({ id: 'ts' })] },
		qq: { state: 'connected' },
	};
	assert.deepEqual(statusOf(today), { ai: { id: 'a', title: '基组', waiting: true, text: '等你允许（共 2 处）', since: at(14, 40) }, moreAi: 1, waiting: 2, nextWaiting: 'b', jobs: [today.jobs.running[0]], qq: 'connected' });
	const working = statusOf({ ...today, waiting: [], qq: { state: 'error' } });
	assert.deepEqual(working.ai, { id: 'c', title: '过渡态', waiting: false, text: '在想', since: at(14, 55) });
	assert.equal(working.moreAi, 1);
	assert.equal(working.qq, 'away');
	assert.equal(statusOf({ ...today, qq: { state: 'unset' } }).qq, null);
});

test('a brief’s Markdown as lines: bold headings, items, bold words kept; nothing else read', () => {
	assert.deepEqual(briefLines('**昨天做了什么**\n- 找到了**过渡态**。\n\n## 建议\n先睡觉。<b>x</b>'), [
		{ kind: 'heading', parts: [{ text: '昨天做了什么', bold: true }] },
		{ kind: 'item', parts: [{ text: '找到了', bold: false }, { text: '过渡态', bold: true }, { text: '。', bold: false }] },
		{ kind: 'heading', parts: [{ text: '建议', bold: true }] },
		{ kind: 'text', parts: [{ text: '先睡觉。<b>x</b>', bold: false }] },
	]);
});
