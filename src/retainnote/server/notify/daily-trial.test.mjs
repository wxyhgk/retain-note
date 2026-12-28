import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DailyTrial, trialService } from './daily-trial.mjs';
import { causeOf, problemsOf, reportOf, trail } from '../ai/trial/trial-report.mjs';
import { TRIAL_TASKS } from '../ai/trial/trial-tasks.mjs';

const call = (name, more = {}) => ({ name, args: '{}', ok: true, ms: 1, size: 10, said: '', ...more });
const result = (more = {}) => ({ task: 'x', ms: 2000, stopped: '', error: '', answer: '好了', spent: { input: 0, output: 0, cached: 0, total: 1000 }, calls: [call('read_page'), call('edit_page')], wrong: [], broken: [], pages: {}, ...more });
const [papers, pathway, database, more] = TRIAL_TASKS;
const failed = (said) => result({ calls: [call('edit_page', { ok: false, said })] });

test('试用报告: only what happens both times; one cause in several things told once; three a day, those told before not as new', () => {
	const shell = result({ calls: [call('bash', { ok: false, detour: 'shell', args: '{"command":"ls"}' }), call('edit_page')] });
	const tried = [
		{ task: papers, first: shell, second: shell },
		{ task: pathway, first: { ...shell, wrong: ['图不对'] }, second: shell },
		{ task: database, first: failed('找不到「甲」，第 3 行'), second: failed('找不到「乙」，第 12 行') },
		{ task: more, first: failed('只出现一次'), second: null },
	];
	const { problems, once } = problemsOf(tried);
	assert.deepEqual(problems.map((problem) => [problem.key, problem.tried.length]), [[`error:edit_page:${causeOf('找不到「甲」，第 3 行')}`, 1], ['detour:shell', 2]]);
	assert.equal(once, 1);
	const first = reportOf({ date: '2026-12-28', model: 'DeepSeek · fast', tried, known: {} });
	assert.equal(first.told.length, 2);
	assert.match(first.text, /## 1\. edit_page 报错：找不到「甲」/u);
	assert.match(first.text, /对 AI 说「把《镍催化偶联》/u);
	assert.match(first.text, /bash（被拦） → edit_page/u);
	const again = reportOf({ date: '2026-12-29', model: 'm', tried, known: { 'detour:shell': { last: 1 } } });
	assert.deepEqual(again.told.map((problem) => problem.key), [problems[0].key]);
	assert.match(again.text, /以前报过、今天还在：绕路/u);
	// What one thing came out wrong in: one problem, not one for each check of it.
	const wrong = problemsOf([{ task: papers, first: result({ wrong: ['一', '二', '三'] }), second: result({ wrong: ['二', '三'] }) }]);
	assert.deepEqual([wrong.problems.length, wrong.once], [1, 1]);
	assert.match(wrong.problems[0].what, /结果不对：二；三$/u);
	const many = result({ calls: ['a', 'b', 'c', 'd'].map((name) => call(name, { ok: false, said: '坏了' })) });
	const full = reportOf({ date: '2026-12-30', model: 'm', tried: [{ task: papers, first: many, second: many }], known: {} });
	assert.equal(full.told.length, 3);
	assert.match(full.text, /还有 1 个新问题没有列/u);
	assert.equal(trail([call('a'), call('a'), call('b', { ok: false })]), 'a ×2 → b（报错）');
});

const SETTINGS = { aiServices: { services: [{ id: 'svc', preset: 'deepseek', name: 'DeepSeek', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'secret-key', protocols: { chat: true }, models: ['big'], model: 'big', fast: 'small' }] } };

async function daily(t, run, settings = SETTINGS) {
	const root = await mkdtemp(join(tmpdir(), 'daily-trial-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const settingsFile = join(root, '.retainnote-settings.json');
	await writeFile(settingsFile, JSON.stringify(settings));
	let now = new Date(2026, 11, 28, 4, 0).getTime();
	const trial = new DailyTrial({ settingsFile, folder: join(root, 'trial'), now: () => now, run });
	return { trial, folder: join(root, 'trial'), later: (ms) => (now += ms) };
}

test('AI 每天试用: off until turned on; then once a day, each thing in turn, what went wrong done again; the report and what it rests on kept, no key in them', async (t) => {
	const asked = [];
	const { trial, folder, later } = await daily(t, async ({ task, service }) => {
		asked.push(task);
		assert.equal(service.model, 'small');
		return task === papers.id ? failed('找不到这一段') : result();
	});
	assert.equal(await trial.tick(), null);
	assert.equal((await trial.shown()).on, false);
	await assert.rejects(trial.set({ at: '25:00' }), { statusCode: 400 });
	assert.equal((await trial.set({ on: true, at: '3:00' })).at, '03:00');
	const run = await trial.tick();
	assert.equal(run.error, '');
	assert.deepEqual([run.status, run.tried, run.problems, run.tokens], ['made', 3, 1, 4000]);
	assert.deepEqual(asked, [papers.id, papers.id, pathway.id, database.id]);
	assert.equal(await trial.tick(), null);
	later(86_400_000);
	asked.length = 0;
	await trial.tick();
	assert.deepEqual(asked, TRIAL_TASKS.slice(3, 6).map((task) => task.id));
	const { latest } = await trial.shown();
	assert.equal(latest.date, '2026-12-29');
	assert.match(latest.text, /没有发现能重现的问题/u);
	for (const name of await readdir(folder)) assert.ok(!(await readFile(join(folder, name), 'utf8')).includes('secret-key'), name);
});

test('AI 每天试用: the service refusing is said, not reported as a problem; the day’s allowance kept to; ended when the RetainNote stops', async (t) => {
	const refused = await daily(t, async () => result({ error: '401 invalid api key' }));
	const run = await refused.trial.run();
	assert.deepEqual([run.status, run.error], ['failed', '401 invalid api key']);
	assert.equal(await refused.trial.latest(), null);
	const dear = await daily(t, async () => result({ spent: { input: 0, output: 0, cached: 0, total: 1_500_000 } }));
	assert.equal((await dear.trial.run()).tried, 1);
	assert.match((await dear.trial.latest()).text, /还有 2 件事没做/u);
	const going = await daily(t, ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
	const running = going.trial.run();
	await new Promise((resolve) => setTimeout(resolve, 50));
	going.trial.stop();
	assert.equal((await running).status, 'failed');
});

test('AI 每天试用: of a service with a key pi can use; else none, and by hand refused', async (t) => {
	assert.equal(trialService(SETTINGS, 'small').id, 'svc');
	assert.equal(trialService({}, 'small'), null);
	const { trial } = await daily(t, async () => result(), { cheapModel: { use: 'agent', agent: 'opencode' } });
	assert.equal((await trial.shown()).model, null);
	await assert.rejects(trial.begin(), { statusCode: 400 });
});
