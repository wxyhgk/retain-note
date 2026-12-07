import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { Asides, asidePrompt, opinionPrompt } from '../ai-aside.mjs';
import { AgentSessions } from '../agent-sessions.mjs';
import { InlineAi } from '../inline-ai.mjs';

const standIn = fileURLToPath(new URL('../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };

/** The answer in a card once it is over (its session idle after it ran). */
function answered(asides, id) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('等不到回答')), 5000);
		let began = false;
		let stop = () => {};
		stop = asides.follow(id, (event) => {
			// Running already as it is followed (asked just before), or once it is.
			if ((event.type === 'session' || event.type === 'all') && event.session.state === 'running') began = true;
			if (event.type === 'session' && began && event.session.state === 'idle') {
				clearTimeout(timer);
				queueMicrotask(() => stop());
				resolve(true);
			}
		});
	});
}

test('问问: a question beside a conversation, told the whole of it and the words selected; asked again in the same card; the conversation as it was', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'ai-aside-')));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});
	const env = { PATH: process.env.PATH };
	const main = await sessions.start({ agent, cwd, env });
	main.prompt('几块');
	await new Promise((resolve) => {
		const stop = main.subscribe(() => main.state === 'idle' && main.items.length > 1 && (queueMicrotask(() => stop()), resolve()));
	});
	const before = main.items.length;
	const answer = main.items.find((item) => item.kind === 'message');

	const inline = new InlineAi({ sessions, cwd, start: async () => ({ agent, env, models: null }) });
	const asides = new Asides({ inline, conversations: sessions });
	const { aside } = await asides.ask({ conversation: main.id, agent: 'claude', item: answer.id, selected: '质量', question: '解释一下这个' });
	const shown = [];
	asides.follow(aside, (event) => {
		// Copies: in this process the events are the session's own items, which it goes on writing to.
		if (event.type === 'all') shown.splice(0, shown.length, ...event.items.map((item) => ({ ...item })));
		else if (event.type === 'item') shown.push({ ...event.item });
		else if (event.type === 'append') shown.find((item) => item.id === event.id).text += event.text;
	});
	await answered(asides, aside);
	assert.equal(shown.filter((item) => item.kind === 'message').at(-1).text, '旁支回答：解释一下这个（看到了 1 句作者的话，选中「质量」）');

	// Asked again in it: the same session, the question as it is.
	await asides.ask({ conversation: main.id, aside, agent: 'claude', item: answer.id, selected: '质量', question: '再简单点' });
	await answered(asides, aside);
	assert.equal(shown.filter((item) => item.kind === 'message').at(-1).text, '旁支回答：再简单点');
	// The conversation as it was: nothing said in it; what was asked kept with it, not in it.
	assert.equal(main.items.length, before);
	assert.deepEqual(main.asides.map((kept) => [kept.id, kept.item, kept.selected, kept.turns]), [[aside, answer.id, '质量', [{ question: '解释一下这个', answer: '旁支回答：解释一下这个（看到了 1 句作者的话，选中「质量」）' }, { question: '再简单点', answer: '旁支回答：再简单点' }]]]);
	assert.equal(main.record().asides.length, 1);

	// Closed, opened again: a new session, told what was asked before; kept as one.
	asides.close(aside);
	assert.equal(asides.has(aside), false);
	assert.deepEqual(await asides.ask({ conversation: main.id, aside, agent: 'claude', item: answer.id, selected: '', question: '还有呢' }), { aside });
	await answered(asides, aside);
	assert.equal(main.asides.length, 1);
	assert.equal(main.asides[0].turns.at(-1).answer, '旁支回答：还有呢（看到了 1 句作者的话，选中「质量」，之前问过 2 次）');
	asides.close(aside);
	await assert.rejects(asides.ask({ conversation: main.id, aside: 'none', agent: 'claude', item: answer.id, selected: '', question: '还在吗' }), /没有这个问问的记录/u);
	await assert.rejects(asides.ask({ conversation: main.id, agent: 'claude', item: answer.id, selected: '', question: ' ' }), /要说点什么/u);
});

test('问问 is told the conversation’s words, not its work; of a long one, its end', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '算一下能垒' },
		{ kind: 'tool', id: 't1', title: 'xtb', output: '很长的输出' },
		{ kind: 'message', id: 'm1', text: '能垒是 **12 kcal/mol**。' },
	];
	const told = asidePrompt(items, 'm1', '能垒', '什么是能垒');
	assert.match(told, /【作者】算一下能垒\n\n【AI】能垒是 \*\*12 kcal\/mol\*\*。/u);
	assert.doesNotMatch(told, /很长的输出/u);
	assert.match(told, /选中的字所在的那个回答：\n\n````markdown\n能垒是/u);
	assert.match(told, /选中的是：「能垒」\n\n作者的问题：什么是能垒/u);
	const long = asidePrompt([{ kind: 'user', id: 'u', text: '开头' }, { kind: 'message', id: 'm', text: 'x'.repeat(90_000) }], 'm', 'x', '?');
	assert.match(long, /（前面还有，太长省略了）/u);
	assert.doesNotMatch(long, /【作者】开头/u);
});

/** Once `session` is idle again after it was spoken to. */
function over(session) {
	return new Promise((resolve) => {
		let began = false;
		const stop = session.subscribe(() => {
			if (session.state === 'running') began = true;
			else if (began && session.state === 'idle') {
				queueMicrotask(() => stop());
				resolve();
			}
		});
	});
}

test('让另一个 AI 看看: an answer looked at in a session that only reads, with the model picked; kept with who looked; told the conversation’s AI with what is said next, once', async (t) => {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'ai-opinion-')));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env });
	t.after(async () => {
		sessions.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});
	const env = { PATH: process.env.PATH };
	const main = await sessions.start({ agent, cwd, env });
	const first = over(main);
	main.prompt('几块');
	await first;
	const answer = main.items.find((item) => item.kind === 'message');
	const before = main.items.length;

	const started = [];
	const inline = new InlineAi({ sessions, cwd, start: async (id) => (started.push(id), { agent, env, models: null }) });
	const asides = new Asides({ inline, conversations: sessions });
	const { aside } = await asides.ask({ conversation: main.id, agent: 'claude', item: answer.id, selected: '不用的字', question: '看看这个回答有没有问题', kind: 'opinion', model: 'large' });
	await answered(asides, aside);
	// In the adapter's read-only mode (plan), with the model picked; told the answer.
	const kept = main.asides.find((entry) => entry.id === aside);
	assert.deepEqual({ ...kept, created: undefined }, {
		id: aside,
		item: answer.id,
		selected: '',
		created: undefined,
		turns: [{ question: '看看这个回答有没有问题', answer: '复核：看看这个回答有没有问题（plan 模式，large，看了回答）' }],
		kind: 'opinion',
		by: { agentId: 'claude', agent: 'Claude', value: 'large', model: 'Large' },
		told: 0,
	});
	assert.equal(main.items.length, before);
	// Asked again in its card: the same session; closed and opened again, by who looked before, whatever is asked.
	await asides.ask({ conversation: main.id, aside, agent: 'claude', item: answer.id, selected: '', question: '第二条呢' });
	await answered(asides, aside);
	asides.close(aside);
	await asides.ask({ conversation: main.id, aside, agent: 'other', item: answer.id, selected: '', question: '还有吗' });
	await answered(asides, aside);
	asides.close(aside);
	assert.deepEqual(started, ['claude', 'claude']);
	assert.deepEqual(main.asides[0].turns.map((turn) => turn.answer), ['复核：看看这个回答有没有问题（plan 模式，large，看了回答）', '复核：第二条呢（plan 模式，large）', '复核：还有吗（plan 模式，large，看了回答）']);

	// What the author says next: told it (who looked, what it said), once; marked on what they said.
	const second = over(main);
	main.prompt('上下文');
	await second;
	const told = main.items.filter((item) => item.kind === 'message').at(-1).text;
	assert.match(told, /作者请别的 AI 只读地复核了你之前的回答/u);
	assert.match(told, /【Claude · Large】看的是你那条开头为/u);
	assert.match(told, /作者问它：第二条呢\n它说：\n```markdown\n复核：第二条呢（plan 模式，large）/u);
	assert.deepEqual(main.items.filter((item) => item.kind === 'user').at(-1).context.opinions, ['Claude · Large']);
	assert.equal(main.asides[0].told, 3);
	assert.equal(main.record().asides[0].told, 3);
	const third = over(main);
	main.prompt('上下文');
	await third;
	assert.doesNotMatch(main.items.filter((item) => item.kind === 'message').at(-1).text, /复核/u);
	assert.equal(main.items.filter((item) => item.kind === 'user').at(-1).context.opinions, undefined);
	// A 问问 is never told it.
	const { aside: plain } = await asides.ask({ conversation: main.id, agent: 'claude', item: answer.id, selected: '质量', question: '解释一下这个' });
	await answered(asides, plain);
	asides.close(plain);
	const fourth = over(main);
	main.prompt('上下文');
	await fourth;
	assert.doesNotMatch(main.items.filter((item) => item.kind === 'message').at(-1).text, /旁支回答|复核/u);
});

test('让另一个 AI 看看 is told the conversation, the turn’s answer, its steps and the files it changed, to look and change nothing', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '算一下能垒' },
		{ kind: 'message', id: 'm0', text: '先跑一下。' },
		{ kind: 'tool', id: 't1', title: 'xtb ts.xyz --opt\n第二行', output: '很长的输出' },
		{ kind: 'message', id: 'm1', text: '能垒是 **12 kcal/mol**。' },
		{ kind: 'changes', id: 'c1', from: 'a', to: 'b', files: [{ path: 'blog/ts/index.md' }], undone: [] },
		{ kind: 'user', id: 'u2', text: '好' },
		{ kind: 'message', id: 'm2', text: '下一轮的' },
	];
	const told = opinionPrompt(items, 'm1', '看看这个回答有没有问题');
	assert.match(told, /^作者在和另一个 AI 对话/u);
	assert.match(told, /要复核的是这一轮的回答：\n\n````markdown\n先跑一下。\n\n能垒是 \*\*12 kcal\/mol\*\*。\n````/u);
	assert.match(told, /这一轮它做过的步骤：\n\n- xtb ts\.xyz --opt\n/u);
	assert.match(told, /这一轮它改过的文件（路径相对当前目录，可以去读）：\n\n- blog\/ts\/index\.md/u);
	assert.doesNotMatch(told, /很长的输出|第二行/u);
	assert.doesNotMatch(told, /````markdown\n下一轮的/u);
	assert.match(told, /作者的话：看看这个回答有没有问题/u);
	assert.match(told, /只看不改：不改文件，不运行命令/u);
});
