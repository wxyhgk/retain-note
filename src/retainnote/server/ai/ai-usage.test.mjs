import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AiUsage } from './ai-usage.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-ai-usage-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

const DAY = 24 * 3600 * 1000;

test('usage follows the current folder, with one bucket per id and a fallback for deleted or unfiled chats', async (t) => {
	const usage = new AiUsage(join(await folder(t), 'ai-usage.jsonl'));
	const library = {
		folders: [
			{ id: 'a', name: 'A', parent: null }, { id: 'b', name: 'B', parent: null },
			{ id: 'x', name: 'Draft', parent: 'a' }, { id: 'y', name: 'Draft', parent: 'b' },
		],
		chats: { one: { folder: 'x' }, two: { folder: 'y' }, three: { folder: 'gone' } },
	};
	for (const conversation of ['one', 'two', 'three', 'four']) {
		usage.record({ agent: 'pi', conversation, turn: true, input: 11, cost: 0.1, currency: 'USD' });
	}
	usage.record({ agent: 'pi', conversation: 'one', input: 7, cost: 2, currency: 'CNY' });
	await usage.settled();
	const { total, folders } = await usage.query('all', library);
	assert.equal(folders.reduce((n, f) => n + f.tokens, 0), total.tokens);
	assert.deepEqual(folders.map(f => [f.id, f.name, f.tokens, f.conversations]), [
		[null, '未分类', 22, 2], ['x', 'A / Draft', 18, 1], ['y', 'B / Draft', 11, 1],
	]);
	assert.deepEqual(folders[1].cost, { USD: 0.1, CNY: 2 });
	library.chats.one.folder = 'y';
	const moved = await usage.query('all', library);
	assert.deepEqual(moved.total, total);
	assert.deepEqual(moved.folders.map(f => [f.id, f.tokens]), [['y', 29], [null, 22]]);
});

test('each usage noted as a line; summed per range, compared with the range before, per model and per AI, and by hour of the week', async (t) => {
	const file = join(await folder(t), '.retainnote-cache', 'ai-usage.jsonl');
	// A Wednesday at 15:00 local time.
	const now = new Date(2026, 10, 18, 15, 0, 0);
	let clock = now.getTime();
	const usage = new AiUsage(file, { now: () => new Date(clock) });
	const at = (daysAgo, hours = 0) => {
		clock = now.getTime() - daysAgo * DAY - hours * 3600 * 1000;
	};

	// This week: two turns of pi on deepseek, with what pi says they cost; one of Claude's, its tokens and, apart, its cost.
	at(0);
	usage.record({ conversation: 'a', agent: 'pi', agentName: 'pi', model: 'deepseek/deepseek-chat', input: 1000, output: 200, cacheRead: 3000, cacheWrite: 0, cost: 0.01, currency: 'USD', turn: true });
	at(1, 2);
	usage.record({ conversation: 'a', agent: 'pi', agentName: 'pi', model: 'deepseek/deepseek-chat', input: 500, output: 100, cacheRead: 0, cacheWrite: 0, cost: 0.005, currency: 'USD', turn: true });
	at(2);
	usage.record({ conversation: 'b', agent: 'claude', agentName: 'Claude', model: 'claude-sonnet', input: 10, output: 400, cacheRead: 20000, cacheWrite: 1000, turn: true });
	usage.record({ conversation: 'b', agent: 'claude', agentName: 'Claude', model: 'claude-sonnet', cost: 0.2, currency: 'USD' });
	// The week before: one turn; a month before: one more.
	at(9);
	usage.record({ conversation: 'c', agent: 'pi', agentName: 'pi', model: 'deepseek/deepseek-chat', input: 100, output: 50, turn: true, cost: 0.001, currency: 'USD' });
	at(40);
	usage.record({ conversation: 'd', agent: 'codex', agentName: 'Codex', model: 'gpt-5', input: 7, output: 3, turn: true });
	await usage.settled();

	const lines = (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
	assert.equal(lines.length, 6);
	assert.deepEqual(Object.keys(lines[0]).sort(), ['agent', 'agentName', 'at', 'cacheRead', 'cacheWrite', 'conversation', 'cost', 'currency', 'input', 'model', 'output', 'turn']);
	// What was not given is not written (no tokens made up for a line of cost).
	assert.deepEqual(Object.keys(lines[3]).sort(), ['agent', 'agentName', 'at', 'conversation', 'cost', 'currency', 'model']);
	// Something not a line of usage (a line broken off by a crash) is passed over.
	await appendFile(file, '{"at":\n');

	clock = now.getTime();
	const week = await usage.query('7d');
	assert.equal(week.range, '7d');
	assert.deepEqual(week.total, { turns: 3, conversations: 2, input: 1510, output: 700, cacheRead: 23000, cacheWrite: 1000, tokens: 26210, cost: { USD: 0.215 } });
	assert.deepEqual(week.previous, { turns: 1, conversations: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0, tokens: 150, cost: { USD: 0.001 } });
	// By tokens, the most first.
	assert.deepEqual(week.models.map(({ name, agent, turns, tokens, cost }) => [name, agent, turns, tokens, cost]), [
		['claude-sonnet', 'Claude', 1, 21410, { USD: 0.2 }],
		['deepseek/deepseek-chat', 'pi', 2, 4800, { USD: 0.015 }],
	]);
	assert.deepEqual(week.agents.map(({ name, turns, conversations, tokens }) => [name, turns, conversations, tokens]), [
		['Claude', 1, 1, 21410],
		['pi', 2, 1, 4800],
	]);
	// Turns by day of the week (Monday first) and hour, in the server's (the author's) time.
	assert.equal(week.hours.length, 7);
	assert.ok(week.hours.every((row) => row.length === 24));
	assert.equal(week.hours[2][15], 1);
	assert.equal(week.hours[1][13], 1);
	assert.equal(week.hours[0][15], 1);
	assert.equal(week.hours.flat().reduce((sum, count) => sum + count, 0), 3);

	const month = await usage.query('30d');
	assert.equal(month.total.turns, 4);
	assert.equal(month.previous.turns, 1);
	const all = await usage.query('all');
	assert.equal(all.total.turns, 5);
	assert.equal(all.previous, null);
	assert.deepEqual(all.agents.map((agent) => agent.name), ['Claude', 'pi', 'Codex']);
	await assert.rejects(usage.query('1y'), /7d/u);
});

test('nothing noted yet: all zero, no file needed', async (t) => {
	const usage = new AiUsage(join(await folder(t), 'none', 'ai-usage.jsonl'));
	const week = await usage.query('7d');
	assert.equal(week.total.turns, 0);
	assert.deepEqual(week.total.cost, {});
	assert.deepEqual(week.models, []);
	assert.equal(week.hours.flat().reduce((sum, count) => sum + count, 0), 0);
});

test('ranges are whole local days, today the last: the first moment of the first day in, the last of the day before out', async (t) => {
	const file = join(await folder(t), 'ai-usage.jsonl');
	const now = new Date(2026, 10, 18, 9, 30);
	const firstDay = new Date(2026, 10, 12).getTime();
	const lines = [
		{ at: new Date(firstDay).toISOString(), conversation: 'a', agent: 'pi', input: 1, turn: true },
		{ at: new Date(firstDay - 1).toISOString(), conversation: 'b', agent: 'pi', input: 10, turn: true },
		// Seven days before that: the range before.
		{ at: new Date(2026, 10, 5).toISOString(), conversation: 'c', agent: 'pi', input: 100, turn: true },
		{ at: new Date(2026, 10, 4, 23, 59).toISOString(), conversation: 'd', agent: 'pi', input: 1000, turn: true },
	];
	await appendFile(file, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
	const usage = new AiUsage(file, { now: () => now });
	const week = await usage.query('7d');
	assert.equal(week.from, new Date(firstDay).toISOString());
	assert.equal(week.total.tokens, 1);
	assert.equal(week.previous.tokens, 110);
	assert.equal((await usage.query('90d')).total.tokens, 1111);
});

test('the series: everything by local hour, AI and model, old lines (no agentName, no model) too, the hours in order', async (t) => {
	const file = join(await folder(t), 'ai-usage.jsonl');
	const now = new Date(2026, 10, 18, 15, 0);
	const lines = [
		{ at: new Date(2026, 10, 18, 14, 50).toISOString(), conversation: 'a', agent: 'pi', agentName: 'pi', model: 'm', input: 10, output: 5, cost: 0.5, currency: 'USD', turn: true },
		{ at: new Date(2026, 10, 18, 14, 5).toISOString(), conversation: 'b', agent: 'pi', agentName: 'pi', model: 'm', cacheRead: 100, turn: true },
		{ at: new Date(2026, 10, 18, 14, 6).toISOString(), conversation: 'b', agent: 'pi', agentName: 'pi', model: 'm', cost: 2, currency: 'CNY' },
		// A line from before agentName and model were written.
		{ at: new Date(2026, 10, 17, 9, 0).toISOString(), conversation: 'c', agent: 'codex', input: 7, turn: true },
		// After now (a clock set back): left out.
		{ at: new Date(2026, 10, 18, 16, 0).toISOString(), conversation: 'd', agent: 'pi', input: 1, turn: true },
	];
	await appendFile(file, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
	const { hours, now: said } = await new AiUsage(file, { now: () => now }).series();
	assert.equal(said, now.toISOString());
	assert.deepEqual(hours, [
		{ at: new Date(2026, 10, 17, 9).getTime(), agent: 'codex', agentName: 'codex', model: '', turns: 1, input: 7, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 7, cost: {} },
		{ at: new Date(2026, 10, 18, 14).getTime(), agent: 'pi', agentName: 'pi', model: 'm', turns: 2, input: 10, output: 5, cacheRead: 100, cacheWrite: 0, tokens: 115, cost: { USD: 0.5, CNY: 2 } },
	]);
});
