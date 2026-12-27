// What a run of the tests came to (.github/workflows/test.yml): `node tools/ci/summary.mjs <folder of results>`. Reads
// Playwright's JSON and node's logs, sets tests/known-failures.txt beside them, writes the run's summary; ends with 1 for
// a failure that is not known.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2] ?? 'results';
const known = new Set(readFileSync(new URL('../../tests/known-failures.txt', import.meta.url), 'utf8').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#')));

const count = { passed: 0, skipped: 0 };
const failed = [];
const flaky = [];
const walk = (suite, above) => {
	const path = suite.title === suite.file ? [suite.file] : [...above, suite.title];
	for (const spec of suite.specs ?? []) {
		const name = [...path, spec.title].join(' › ');
		for (const { status } of spec.tests) {
			if (status === 'expected') count.passed += 1;
			else if (status === 'skipped') count.skipped += 1;
			else (status === 'flaky' ? flaky : failed).push(name);
		}
	}
	for (const inner of suite.suites ?? []) walk(inner, path);
};
for (const file of readdirSync(folder)) {
	const text = readFileSync(join(folder, file), 'utf8');
	if (file.endsWith('.json')) {
		const report = JSON.parse(text);
		for (const suite of report.suites) walk(suite, []);
		for (const error of report.errors ?? []) failed.push(`${file}: ${error.message.split('\n')[0]}`);
	} else if (file.endsWith('.log')) {
		const number = (word) => Number(new RegExp(`^ℹ ${word} (\\d+)`, 'mu').exec(text)?.[1] ?? 0);
		count.passed += number('pass');
		count.skipped += number('skipped');
		const list = text.split('✖ failing tests:')[1] ?? '';
		for (const [, name] of list.matchAll(/^✖ (.+?) \([\d.]+ms\)$/gmu)) failed.push(`${file.replace('.log', '')} › ${name}`);
		if (number('fail') + number('cancelled') && !list) failed.push(`${file}: ${number('fail')} failed, not listed`);
	}
}

const fresh = failed.filter((name) => !known.has(name));
const old = failed.filter((name) => known.has(name));
const section = (title, names) => (names.length ? `\n### ${title} (${names.length})\n\n${names.map((name) => `- ${name}`).join('\n')}\n` : '');
const said = `## ${fresh.length ? `${fresh.length} new failures` : 'No new failures'}\n\n${count.passed} passed, ${failed.length} failed, ${flaky.length} passed at the second try, ${count.skipped} skipped\n${section('New failures', fresh)}${section('Passed at the second try', flaky)}${section('Known failures', old)}`;
console.log(said);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, said);
if (fresh.length) process.exitCode = 1;
