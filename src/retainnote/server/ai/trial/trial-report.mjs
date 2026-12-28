import { t } from '@blog/i18n/index.mjs';

/**
 * What went wrong in the AI's trial (trial-run.mjs), and the day's report of it: only what happened again when the same
 * thing was done a second time, one line for one cause in however many things it was met, a few a day, what was
 * reported before not told again as new.
 *
 * @typedef {import('./trial-run.mjs').TrialResult} TrialResult
 * @typedef {{ key: string, weight: number, what: string, detail: string, task?: string }} Finding `key`: the cause, the same whenever it is met; `task`: of what one
 * thing came out wrong (all of it told as one problem)
 * @typedef {{ task: import('./trial-tasks.mjs').TrialTask, first: TrialResult, second: TrialResult | null }} Tried
 * @typedef {{ key: string, weight: number, what: string, detail: string, wrongs?: string[], tried: Tried[] }} Problem
 */

/** The most problems told in a day's report. */
export const REPORT_MOST = 3;
/** The same call made this many times is going round in circles. */
const REPEATED = 3;
/** A tool's answer longer than this fills the AI's context. */
const LARGE = 40_000;

/** An error's words without what differs from one time to the next (names in quotes, folder names, numbers). */
export const causeOf = (said) => String(said ?? '').split('\n')[0].replace(/[「『"“'‘`][^」』"”'’`]*[」』"”'’`]/gu, '…').replace(/note-[\d-]+/gu, '…').replace(/\d+/gu, '#').trim().slice(0, 120);

/** What went wrong in one thing done, each cause once, the worst first. @returns {Finding[]} */
export function findings(task, result) {
	const found = new Map();
	const add = (key, weight, what, detail = '') => found.has(key) || found.set(key, { key, weight, what, detail });
	for (const wrong of result.wrong) found.set(`wrong:${task.id}:${wrong}`, { key: `wrong:${task.id}:${wrong}`, weight: 100, what: wrong, detail: '', task: task.id });
	for (const { page, message } of result.broken) add(`broken:${causeOf(message)}`, 90, t('改完的页面有问题：{message}', { message }), t('在《{page}》里', { page }));
	if (result.stopped) {
		const why = { calls: t('调用太多次'), time: t('用时太久'), tokens: t('用量太大') }[result.stopped];
		add(`stopped:${task.id}`, 80, t('没有做完「{task}」：{why}，被停下了', { task: task.name, why }));
	}
	for (const call of result.calls) {
		if (call.detour === 'shell') add('detour:shell', 60, t('绕路：没用笔记的工具，去跑命令'), call.args);
		else if (call.detour === 'outside') add('detour:outside', 60, t('绕路：去笔记以外的地方找文件'), `${call.name} ${call.args}`);
		else if (call.ok === false && !call.detour) add(`error:${call.name}:${causeOf(call.said)}`, 70, t('{tool} 报错：{error}', { tool: call.name, error: call.said.split('\n')[0].slice(0, 200) }), call.args);
		if (call.size > LARGE) add(`large:${call.name}`, 30, t('{tool} 一次返回太多（{count} 字）', { tool: call.name, count: call.size }), call.args);
	}
	const same = new Map();
	for (const call of result.calls) {
		const asked = `${call.name} ${call.args}`;
		same.set(asked, (same.get(asked) ?? 0) + 1);
		if (same.get(asked) === REPEATED) add(`repeated:${call.name}`, 50, t('同样的 {tool} 调用重复了 {count} 次以上', { tool: call.name, count: REPEATED }), call.args);
	}
	if (!result.stopped && result.calls.length > task.steps * 2) add(`long:${task.id}`, 40, t('「{task}」绕了远路：用了 {count} 步，一般 {steps} 步以内', { task: task.name, count: result.calls.length, steps: task.steps }));
	return [...found.values()].sort((a, b) => b.weight - a.weight);
}

/**
 * The problems of a day: each cause found both times a thing was done, those of several things put together, the worst
 * first (met in more things first among equals); and how many were found once only.
 * @param {Tried[]} tried
 */
export function problemsOf(tried) {
	/** @type {Map<string, Problem>} */
	const problems = new Map();
	const once = new Set();
	for (const each of tried) {
		if (!each.second) continue;
		const again = new Set(findings(each.task, each.second).map((finding) => finding.key));
		for (const finding of findings(each.task, each.first)) {
			if (!again.delete(finding.key)) once.add(finding.key);
			else if (finding.task) {
				const key = `wrong:${finding.task}`;
				const wrongs = [...(problems.get(key)?.wrongs ?? []), finding.what];
				problems.set(key, { key, weight: finding.weight, what: t('做「{task}」时结果不对：{wrong}', { task: each.task.name, wrong: wrongs.join(t('；')) }), detail: '', wrongs, tried: [each] });
			} else if (problems.has(finding.key)) problems.get(finding.key).tried.push(each);
			else problems.set(finding.key, { ...finding, tried: [each] });
		}
		for (const key of again) once.add(key);
	}
	// Met once in one thing and both times in another: a problem all the same.
	for (const key of problems.keys()) once.delete(key);
	return { problems: [...problems.values()].sort((a, b) => b.weight - a.weight || b.tried.length - a.tried.length), once: once.size };
}

/** The calls one after another, those the same in a row counted, those refused or failed marked. */
export function trail(calls) {
	const steps = [];
	for (const call of calls) {
		const said = `${call.name}${call.detour ? t('（被拦）') : call.ok === false ? t('（报错）') : ''}`;
		if (steps.at(-1)?.said === said) steps.at(-1).count += 1;
		else steps.push({ said, count: 1 });
	}
	return steps.map(({ said, count }) => (count > 1 ? `${said} ×${count}` : said)).join(' → ') || t('没有调用工具');
}

const inline = (text) => `\`${String(text).replace(/\s+/gu, ' ').replaceAll('`', 'ʼ').slice(0, 300)}\``;

/**
 * The day's report (Markdown), and the problems told in it as new.
 * @param {{ date: string, model: string, tried: Tried[], known: Record<string, unknown>, skipped?: number }} day
 * `known`: the problems reported before, by their keys; `skipped`: things not done for want of the day's allowance
 */
export function reportOf({ date, model, tried, known, skipped = 0 }) {
	const { problems, once } = problemsOf(tried);
	const fresh = problems.filter((problem) => !Object.hasOwn(known, problem.key));
	const told = fresh.slice(0, REPORT_MOST);
	const still = problems.filter((problem) => Object.hasOwn(known, problem.key));
	const runs = tried.flatMap(({ first, second }) => (second ? [first, second] : [first]));
	const sum = (of) => runs.reduce((total, run) => total + of(run), 0);
	const lines = [`# ${t('AI 试用报告 {date}', { date })}`, '', t('{model} 在临时笔记本里做了 {count} 件事，一共 {calls} 次调用、{tokens} tokens。', { model, count: tried.length, calls: sum((run) => run.calls.length), tokens: sum((run) => run.spent.total) }), ''];
	if (!told.length) lines.push(still.length ? t('没有新问题。') : t('没有发现能重现的问题。'), '');
	told.forEach((problem, at) => {
		const { task, first, second } = problem.tried[0];
		lines.push(`## ${at + 1}. ${problem.what}`, '', `- ${t('怎么重现：对 AI 说「{ask}」', { ask: task.ask })}`);
		if (problem.tried.length > 1) lines.push(`- ${t('在这几件事里都遇到了：{tasks}', { tasks: problem.tried.map((each) => each.task.name).join(t('、')) })}`);
		if (problem.detail) lines.push(`- ${t('当时：{detail}', { detail: inline(problem.detail) })}`);
		lines.push(`- ${t('第一次：{trail}', { trail: trail(first.calls) })}`, `- ${t('第二次：{trail}', { trail: trail(second?.calls ?? []) })}`, '');
	});
	const rest = [];
	if (fresh.length > told.length) rest.push(t('还有 {count} 个新问题没有列，下次再遇到时列。', { count: fresh.length - told.length }));
	if (still.length) rest.push(t('以前报过、今天还在：{problems}', { problems: still.map((problem) => problem.what).join(t('；')) }));
	if (once) rest.push(t('另有 {count} 个只出现了一次，没能重现，不算。', { count: once }));
	if (skipped) rest.push(t('今天的用量到顶了，还有 {count} 件事没做。', { count: skipped }));
	if (rest.length) lines.push(`## ${t('其他')}`, '', ...rest.map((line) => `- ${line}`), '');
	lines.push(`## ${t('每件事')}`, '', ...tried.map(({ task, first, second }) => {
		const count = findings(task, first).length;
		return `- ${t('{task}：{steps} 步，{seconds} 秒，{state}', { task: task.name, steps: first.calls.length, seconds: Math.round(first.ms / 1000), state: !count ? t('没有问题') : second ? t('有问题，又做了一次') : t('有问题，没有再做一次') })}`;
	}), '');
	return { text: lines.join('\n'), told, still, once, fresh: fresh.length };
}
