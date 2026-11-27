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
