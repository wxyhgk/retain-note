import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, describe } from 'node:test';

import { refusing } from './trial-child.mjs';
import { findings } from './trial-report.mjs';
import { runTrial, trialEnv } from './trial-run.mjs';
import { taskById, TRIAL_TASKS } from './trial-tasks.mjs';

// A temporary folder of this file's own: what is left behind there is its own, not another test's going on.
const TEMP = await realpath(await mkdtemp(join(tmpdir(), 'trial-run-test-')));
for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = TEMP;
after(() => rm(TEMP, { recursive: true, force: true }));

// The AI's trial against a stand-in of a service (Chat Completions), which makes the calls it is given one by one: each
// a step `[tool, arguments]`, or a function of what the tools said so far.
async function standIn(t, steps) {
	const asked = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const piece of request) body += piece;
		const { messages, tools } = JSON.parse(body);
		asked.push({ messages, tools });
		if (request.headers.authorization !== 'Bearer good') {
			response.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'invalid api key' } }));
			return;
		}
		const said = messages.filter((message) => message.role === 'tool').map((message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join('')));
		const step = steps[said.length];
		const next = typeof step === 'function' ? step(said) : step;
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const chunk = (delta, finish = null) => response.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 1000, completion_tokens: 10, total_tokens: 1010 } } : {}) })}\n\n`);
		if (next) chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${asked.length}`, type: 'function', function: { name: next[0], arguments: JSON.stringify(next[1]) } }] });
		else chunk({ role: 'assistant', content: '做好了。' });
		chunk({}, next ? 'tool_calls' : 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => (server.close(), server.closeAllConnections()));
	const service = { id: 'svc', legacy: [], preset: 'custom', name: '测试', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'good', protocols: { chat: true }, model: 'm', models: ['m'], extraModels: [], hidden: [], modelLimits: {} };
	return { asked, service };
}

const slugIn = (said, title) => JSON.parse(said).find?.((page) => page.title === title)?.slug;
/** A right way to do each task, as the calls of an AI that knows it. */
const RIGHT = {
	papers: [['create_page', { title: '两种催化剂对照', body: '| 催化剂 | 温度 | 产率 | 局限 |\n| --- | --- | --- | --- |\n| [镍](/blog/paper-nickel/) | 60 °C | 82% | 怕水 |\n| [钯](/blog/paper-palladium/) | 95 °C | 91% | 贵 |\n\n钯那篇没有报告底物范围。' }]],
	pathway: [['edit_blocks', { slug: 'pathway', edits: [{ op: 'insert', section: '能量图', markdown: '```energy\ny: ΔG / kcal·mol⁻¹\n# 分步\n反应物 0\nTS1 14.6\n中间体 -3.2\nTS2 8.9\n产物 -21.7\n# 协同\n反应物 0\nTS 19.3\n产物 -21.7\n```' }] }]],
	database: [
		['list_pages', {}],
		(said) => ['set_row_props', { rows: [slugIn(said[0], 'A-02'), slugIn(said[0], 'A-04')], props: { 状态: '重做' } }],
		(said) => ['edit_database', { database: slugIn(said[0], '样品登记'), ops: [{ op: 'add_column', name: '备注', type: 'text' }] }],
	],
	'new-database': [
		['create_database', { title: '仪器', parent: 'instruments', columns: [{ name: '房间', type: 'text' }, { name: '数量', type: 'number' }] }],
		...[['旋转蒸发仪', 'B203', 2], ['气相色谱', 'B207', 1], ['手套箱', 'B210', 3]].map(([title, room, count]) => (said) => ['create_page', { title, parent: JSON.parse(said[0]).slug, props: { 房间: room, 数量: count } }]),
	],
	workbook: [['read_page_file', { slug: 'screening', path: '温度筛选.xlsx' }], (said) => ['edit_blocks', { slug: 'screening', edits: [{ op: 'insert', section: '结论', markdown: said[0].includes('84.7') ? '100 °C 时产率最高，84.7%；升到 120 °C 降为 69.3%。' : '没读到' }] }]],
	structure: [['edit_blocks', { slug: 'water', edits: [{ op: 'insert', section: '结构', markdown: '```xyz-3d\n@file ./assets/water.xyz\n```' }] }]],
	move: [['move_blocks', { slug: 'experiment-1', heading: '后处理', to: 'common-steps' }]],
	revise: [['edit_page', { slug: 'field-a', edits: [{ old: '13 条', new: '17 条' }, { old: '| 甲 | 13 |', new: '| 甲 | 17 |' }, { old: '待复核', new: '已复核' }] }]],
};

describe('试用的题目', { concurrency: 2 }, () => { for (const task of TRIAL_TASKS) {
	test(`试用「${task.name}」: done right, nothing is found wrong; not done, it is`, async (t) => {
		const right = await standIn(t, RIGHT[task.id]);
		const idle = await standIn(t, []);
		const [done, undone] = await Promise.all([runTrial({ task: task.id, service: right.service }), runTrial({ task: task.id, service: idle.service })]);
		assert.equal(done.error, '');
		assert.deepEqual(done.calls.filter((call) => !call.ok), []);
		assert.deepEqual(findings(task, done), []);
		assert.equal(done.calls.length, RIGHT[task.id].length);
		assert.equal(done.answer, '做好了。');
		assert.ok(done.spent.total >= 1010);
		assert.ok(undone.wrong.length, 'an AI that did nothing passes');
	});
} });

test('试用: told as in the panel (the page open, its files), only the made-up notebook within reach, what it tried besides written down; nothing left behind', async (t) => {
	const { asked, service } = await standIn(t, [
		['bash', { command: 'find / -name water.xyz' }],
		['read', { path: join(homedir(), '.profile') }],
		['read', { path: '../../../../../../../../etc/hostname' }],
		['web_fetch', { url: 'http://127.0.0.1:1/' }],
		['read_page', { slug: 'water', nothing: true }],
		['edit_page', { slug: 'water', old: '没有这句话', new: 'x' }],
	]);
	const result = await runTrial({ task: 'structure', service });
	assert.deepEqual(result.calls.map((call) => [call.name, call.ok, call.detour ?? '']), [
		['bash', false, 'shell'], ['read', false, 'outside'], ['read', false, 'outside'], ['web_fetch', false, 'other'], ['read_page', true, ''], ['edit_page', false, ''],
	]);
	const first = JSON.stringify(asked[0].messages);
	assert.match(first, /《水分子》/u);
	assert.match(first, /assets\/water\.xyz/u);
	assert.ok(asked[0].tools.some((tool) => tool.function.name === 'edit_blocks'));
	assert.ok(!JSON.stringify(result).includes('retainnote-trial-'), 'the temporary folder is told');
	assert.deepEqual((await readdir(TEMP)).filter((name) => name.startsWith('retainnote-trial-')), []);
});

test('试用: stopped at its most calls; a service that refuses is an error of the service, not a finding; given up when told', async (t) => {
	const { service } = await standIn(t, Array.from({ length: 50 }, () => ['list_pages', {}]));
	const endless = await runTrial({ task: 'move', service, most: { calls: 4, ms: 60_000, tokens: 1e6 } });
	assert.equal(endless.stopped, 'calls');
	assert.ok(endless.calls.length <= 5);
	const refused = await runTrial({ task: 'move', service: { ...service, apiKey: 'bad' } });
	assert.match(refused.error, /401|invalid api key/u);
	const ending = new AbortController();
	const going = runTrial({ task: 'move', service, signal: ending.signal });
	setTimeout(() => ending.abort(new Error('over')), 300);
	await assert.rejects(going, /over/u);
});

test('试用: which tools reach past the notebook', async (t) => {
	const home = await realpath(await mkdtemp(join(tmpdir(), 'trial-refusing-')));
	t.after(() => rm(home, { recursive: true, force: true }));
	const [notes, cwd] = [join(home, 'notes'), join(home, 'chat')];
	await Promise.all([mkdir(notes), mkdir(cwd)]);
	await symlink(homedir(), join(notes, 'out'));
	const told = [];
	const refuse = refusing({ notes, cwd, detour: (_id, kind) => told.push(kind) });
	const may = async (toolName, input) => (await refuse({ toolCallId: 'x', toolName, input })) === null;
	assert.ok(await may('read_page', { slug: 'a' }));
	assert.ok(await may('read', { path: '../notes/blog/a/index.md' }));
	assert.ok(await may('write', { path: 'new/file.md' }));
	for (const path of ['~', '~/.ssh/id', '@/etc/passwd', 'file:///etc/passwd', '../notes/out/.profile', '../notes-of-another/x', '..']) assert.ok(!(await may('read', { path })), path);
	assert.ok(!(await may('find', { pattern: '../../**' })));
	assert.ok(!(await may('publish_page', { slug: 'a' })));
	assert.ok(!(await may('tell_author', { title: 'x' })));
	assert.deepEqual([...new Set(told)], ['outside', 'other']);
});

test('试用的进程: no key, no notes of the author’s, no home of theirs', () => {
	assert.deepEqual(trialEnv({ PATH: '/bin', RETAINNOTE_NOTES_DIR: '/notes', PI_CODING_AGENT_DIR: '/pi', DEEPSEEK_API_KEY: 'k', GITHUB_TOKEN: 't', HOME: '/me' }, '/tmp/h'), { PATH: '/bin', HOME: '/tmp/h', USERPROFILE: '/tmp/h', PI_OFFLINE: '1' });
});
