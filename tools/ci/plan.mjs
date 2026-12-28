// Which browser tests a machine runs (.github/workflows/test.yml), so that all of them end at about the same time:
//   node tools/ci/plan.mjs 3/16              the files of the third machine of sixteen, by how long each took before
//   node tools/ci/plan.mjs source            those that need the page's sources, not the RetainNote built
//   node tools/ci/plan.mjs mac               those of what a Mac does its own way
//   node tools/ci/plan.mjs timings <folder>  tests/e2e/timings.json written anew from a run's results (its results-* artifacts)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tests = fileURLToPath(new URL('../../tests/e2e/', import.meta.url));
const timingsFile = join(tests, 'timings.json');

/**
 * Tests a RetainNote built beforehand does not do for (docs/development.md): a plugin put in while it runs, or one of the
 * page's own source files asked for by its address.
 */
const SOURCE = new Set(['context-menu.spec.ts', 'hot-plugins.spec.ts', 'mermaid-published.spec.ts', 'plugin-ui.spec.ts', 'safe-start.spec.ts', 'settings.spec.ts']);

/** Tests of what a Mac does its own way: how fingers and keys are taken, and letters drawn to the pixel. */
const MAC = new Set(['ai-rendered-answers.spec.ts', 'touch.spec.ts', 'typing.spec.ts']);

/** The files a machine of their own runs, by its name. */
export const APART = { source: SOURCE, mac: MAC };

/**
 * `files` shared out among `count` machines, the longest first, each to the one with the least so far; one never timed
 * counts as the middle one does.
 * @param {string[]} files
 * @param {Record<string, number>} timings seconds, by file
 * @param {number} count
 * @returns {string[][]}
 */
export function shareOut(files, timings, count) {
	const known = files.map((file) => timings[file]).filter((time) => time !== undefined).sort((a, b) => a - b);
	const middle = known[Math.floor(known.length / 2)] ?? 1;
	const timed = files.map((file) => ({ file, time: timings[file] ?? middle }));
	timed.sort((a, b) => b.time - a.time || (a.file < b.file ? -1 : 1));
	const machines = Array.from({ length: count }, () => ({ time: 0, files: /** @type {string[]} */ ([]) }));
	for (const { file, time } of timed) {
		const least = machines.reduce((a, b) => (b.time < a.time ? b : a));
		least.files.push(file);
		least.time += time;
	}
	return machines.map((machine) => machine.files);
}

/** How long each file took in all, in seconds, by Playwright's JSON reports. A second try counts too: it was waited for. */
export function timingsOf(reports) {
	/** @type {Record<string, number>} */
	const spent = {};
	const walk = (suite, file) => {
		for (const spec of suite.specs ?? []) for (const { results } of spec.tests) for (const { duration } of results) spent[file] = (spent[file] ?? 0) + duration / 1000;
		for (const inner of suite.suites ?? []) walk(inner, file);
	};
	for (const report of reports) for (const suite of report.suites) walk(suite, suite.file);
	return Object.fromEntries(Object.entries(spent).sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, time]) => [file, Math.max(1, Math.round(time))]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [what = '', folder = 'results'] = process.argv.slice(2);
	if (what === 'timings') {
		const reports = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
		writeFileSync(timingsFile, `${JSON.stringify(timingsOf(reports), null, '\t')}\n`);
	} else {
		// WebKit's have a browser of their own, and are not run here.
		const files = readdirSync(tests).filter((name) => name.endsWith('.spec.ts') && !name.includes('webkit'));
		const apart = APART[what];
		const [at, count] = what.split('/').map(Number);
		if (!apart && !(at >= 1 && at <= count)) throw new Error(`Which machine, as 3/16: ${what}`);
		const mine = apart ? files.filter((name) => apart.has(name)) : shareOut(files.filter((name) => !SOURCE.has(name) && !MAC.has(name)), JSON.parse(readFileSync(timingsFile, 'utf8')), count)[at - 1];
		console.log(mine.map((name) => `tests/e2e/${name}`).join('\n'));
	}
}
