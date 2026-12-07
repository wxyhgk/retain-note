import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { notesRoot } from './server/notes-root.mjs';
import { cacheFolder, ownEnv } from './server/own-names.mjs';

/**
 * What the RetainNote's processes wrote of their event loops being held up (server/loop-delay.mjs), put together:
 * whether anything needs moving into worker threads (docs/plans/agent-process.md, 第 3 期), and what.
 *
 *     npm run retainnote:loop-delay              the last 24 hours
 *     npm run retainnote:loop-delay -- --hours 3
 */

const args = process.argv.slice(2);
const hoursAt = args.indexOf('--hours');
const hours = hoursAt >= 0 ? Number(args[hoursAt + 1]) : 24;
const from = Date.now() - hours * 3600_000;
/** Stalls in a process's first minute are its starting (Vite's first transforms, modules loaded): said apart. */
const STARTING = 60;

const root = process.cwd();
const privateRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : notesRoot(root);

function read(name) {
	const file = cacheFolder(privateRoot, `loop-delay-${name}.jsonl`);
	const lines = [];
	for (const path of [`${file}.1`, file]) {
		if (!existsSync(path)) continue;
		for (const line of readFileSync(path, 'utf8').split('\n')) {
			if (!line) continue;
			try {
				const entry = JSON.parse(line);
				if (Date.parse(entry.at) >= from) lines.push(entry);
			} catch {
				// A line cut off.
			}
		}
	}
	return lines;
}

const median = (values) => {
	if (!values.length) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)];
};
const time = (at) => new Date(at).toLocaleString('zh-CN', { hour12: false });

for (const [name, title] of [['main', '主进程'], ['ai', 'AI 进程']]) { // i18n-ignore: command line
	const entries = read(name);
	const minutes = entries.filter((entry) => entry.kind === 'minute');
	const stalls = entries.filter((entry) => entry.kind === 'stall');
	console.log(`\n== ${title}：最近 ${hours} 小时，${minutes.length} 分钟有记录`); // i18n-ignore: command line
	if (!minutes.length && !stalls.length) {
		console.log('  没有记录'); // i18n-ignore: command line
		continue;
	}
	console.log(`  每分钟 p99 的中位数 ${median(minutes.map((m) => m.p99))} ms，最差的一分钟 p99 ${Math.max(0, ...minutes.map((m) => m.p99))} ms，最长一次 ${Math.max(0, ...minutes.map((m) => m.max))} ms`); // i18n-ignore: command line
	console.log(`  事件循环忙的比例：平均 ${(minutes.reduce((sum, m) => sum + m.busy, 0) / Math.max(1, minutes.length) * 100).toFixed(1)}%，最忙的一分钟 ${(Math.max(0, ...minutes.map((m) => m.busy)) * 100).toFixed(1)}%；GC 共 ${minutes.reduce((sum, m) => sum + m.gcMs, 0)} ms`); // i18n-ignore: command line

	const starting = stalls.filter((stall) => stall.uptime < STARTING);
	const running = stalls.filter((stall) => stall.uptime >= STARTING);
	const over = (limit) => running.filter((stall) => stall.ms >= limit).length;
	console.log(`  卡顿（≥100 ms）：启动时 ${starting.length} 次；之后 ${running.length} 次，其中 ≥250 ms ${over(250)} 次，≥500 ms ${over(500)} 次，≥1 s ${over(1000)} 次`); // i18n-ignore: command line
	const lateIdle = minutes.reduce((sum, m) => sum + (m.lateIdle ?? 0), 0);
	if (lateIdle) console.log(`  另有 ${lateIdle} 次晚了但循环闲着：系统没让它跑（机器忙，或 macOS 推迟后台程序的计时器），不算它的卡顿`); // i18n-ignore: command line

	// What the stalls are put down to: the requests then (`busy`), and, sampled (RETAINNOTE_LOOP_PROFILE=1), RetainNote's
	// own functions they were spent in (`where.own`) and the packages (`where.packages`).
	const tally = (stalls, labelsOf) => {
		const seen = new Map();
		for (const stall of stalls) {
			for (const [label, spent] of labelsOf(stall)) {
				const was = seen.get(label) ?? { count: 0, ms: 0, worst: 0 };
				was.count += 1;
				was.ms += spent;
				was.worst = Math.max(was.worst, spent);
				seen.set(label, was);
			}
		}
		return [...seen].sort((a, b) => b[1].ms - a[1].ms).slice(0, 12);
	};
	const show = (heading, rows) => {
		if (!rows.length) return;
		console.log(`  ${heading}`);
		for (const [label, seen] of rows) console.log(`    ${String(seen.ms).padStart(7)} ms  ${String(seen.count).padStart(4)} 次  最长 ${String(seen.worst).padStart(5)} ms  ${label}`); // i18n-ignore: command line
	};
	const byRequest = (stall) => (stall.busy.length ? stall.busy : ['（没有请求在进行）']).map((label) => [label, stall.ms]); // i18n-ignore: command line
	const byCode = (stall) => (stall.where?.own ?? []).map(({ what, ms }) => [what, ms]);
	const byPackage = (stall) => (stall.where?.packages ?? []).map(({ what, ms }) => [what, ms]);
	for (const [phase, some] of [['之后', running], ['启动时', starting]]) { // i18n-ignore: command line
		show(`${phase}卡顿时在处理的请求（按卡住的总时长）：`, tally(some, byRequest)); // i18n-ignore: command line
		show(`${phase}卡顿花在 RetainNote 自己的哪段代码里（采样）：`, tally(some, byCode)); // i18n-ignore: command line
		show(`${phase}卡顿花在哪些依赖包里（采样）：`, tally(some, byPackage)); // i18n-ignore: command line
	}
	const worst = [...running].sort((a, b) => b.ms - a.ms).slice(0, 10);
	if (worst.length) {
		console.log('  最长的几次：'); // i18n-ignore: command line
		for (const stall of worst) {
			const around = [
				stall.answering ? `${stall.answering} 个对话在答` : '', // i18n-ignore: command line
				stall.tasks ? `${stall.tasks} 个后台任务` : '', // i18n-ignore: command line
				stall.gcMs ? `GC ${stall.gcMs} ms` : '',
			].filter(Boolean).join('，');
			console.log(`    ${time(stall.at)}  ${String(stall.ms).padStart(5)} ms  ${stall.busy.join('、') || '（没有请求在进行）'}${around ? `  [${around}]` : ''}`); // i18n-ignore: command line
			if (stall.where?.own?.length) console.log(`      ${stall.where.own.slice(0, 3).map(({ what, ms }) => `${what} ${ms} ms`).join('；')}`);
		}
	}
}
