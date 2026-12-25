import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const [mode = 'standard', ...extra] = process.argv.slice(2);
const port = Number(process.env.E2E_PORT || 4860);
const channel = process.env.E2E_CHROME_CHANNEL;
const modes = {
	standard: ['node', 'browser'], full: ['node', 'opencode', 'browser'],
	node: ['node'], browser: ['browser'], opencode: ['opencode'], model: ['model'], guided: ['model'],
};
if (!Object.hasOwn(modes, mode) || extra.length || !Number.isInteger(port) || port < 4400 || port > 65535 - 599) {
	console.error('npm run test:ai-notes -- [standard|full|node|browser|opencode|model|guided]   (4400 <= E2E_PORT <= 64936)');
	process.exit(2);
}
// Never reuse a live server, the parent's browser worker folders, or an inherited notes/agent override.
for (const key of Object.keys(process.env)) {
	if (/^(?:E2E_|RETAINNOTE_|TEST_PARALLEL_INDEX$|TEST_WORKER_INDEX$)/u.test(key)) delete process.env[key];
}
process.env.E2E_ISOLATED = '1';
const parent = resolve('.retainnote-cache/ai-notes');
mkdirSync(parent, { recursive: true });
const output = mkdtempSync(join(parent, 'run-'));
if (modes[mode].includes('model')) {
	process.env.AI_NOTES_REPORT_DIR = output;
	process.env.AI_NOTES_GUIDED = mode === 'guided' ? '1' : '0';
}
const local = path => relative(root, path).replaceAll('\\', '/');
const require = createRequire(import.meta.url);
const server = 'src/retainnote/server/';
const files = {
	node: [
		'tests/ai-notes/scenarios.test.mjs',
		'src/retainnote/server/ai/note-write-check.test.mjs',
		...['retainnote-ops', 'answer-note', 'note-citations', 'article-write-tracking', 'inline-targets',
			'retainnote-session'].map(id => 'tests/' + id + '.test.ts'),
		...['idempotency-ledger', 'mcp-audit'].map(id => 'src/retainnote/ops/' + id + '.test.mjs'),
		...['ai/article-guard', 'ai/retainnote-agents', 'articles/article-preview', 'articles/open-page',
			'articles/database-tools', 'articles/to-review'].map(id => server + id + '.test.mjs'),
	],
	opencode: ['tests/ai-notes/opencode.mjs'],
	model: ['tests/ai-notes/model.mjs'],
	browser: ['ai-notes-flow', 'ai-attached-chip', 'ai-open-page', 'ai-cite', 'inline-ai', 'ai-note-beside',
		'ai-goal-organize', 'to-review', 'opencode', 'writing-workflow'].map(id => 'tests/e2e/' + id + '.spec.ts'),
};

async function nodeTests(stage, tests) {
	const stream = run({ files: files[stage].map(file => resolve(file)), concurrency: 2 });
	let ok = true;
	let diagnostics = '';
	for await (const { type, data } of stream) {
		// A module startup failure (e.g. no local model listening) is otherwise just "test failed".
		if (stage === 'model' && type === 'test:stderr') diagnostics += data.message;
		if (type !== 'test:pass' && type !== 'test:fail') continue;
		const failed = type === 'test:fail';
		if (!failed && (data.details.type === 'suite' || data.name === data.file)) continue;
		const status = failed ? 'failed' : data.skip || data.todo ? 'skipped' : 'passed';
		const result = { file: local(data.file), name: data.name, status };
		if (failed) {
			result.error = String(data.details.error?.cause?.stack ?? data.details.error);
			if (diagnostics && data.name === data.file) result.error += '\n' + diagnostics.slice(-3000);
			console.error(result.name, result.error);
			ok = false;
		}
		tests.push(result);
	}
	return ok;
}

function browserTests(tests) {
	const client = join(output, 'client');
	try {
		return runPlaywright(client, tests);
	} finally {
		// A compiled client can be hundreds of MB. Keep the report and screenshots, not the build.
		rmSync(client, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	}
}

function runPlaywright(client, tests) {
	const build = spawnSync(process.execPath, ['src/retainnote/client-build.mjs', '--ssr', '--out', client], { stdio: 'inherit' });
	if (build.status !== 0) throw build.error ?? Error('Client build failed');
	const json = join(output, 'playwright.json');
	const installed = require('@playwright/test').chromium.executablePath();
	const chrome = process.platform === 'win32' && !existsSync(installed) &&
		[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].some(folder =>
			folder && existsSync(join(folder, 'Google/Chrome/Application/chrome.exe')));
	const child = spawnSync(process.execPath, [
		require.resolve('@playwright/test/cli'), 'test', '-c', 'tests/e2e/playwright.config.ts',
		'--forbid-only', '--retries=0', '--reporter=list,json', '--output', join(output, 'browser'), ...files.browser,
	], {
		stdio: 'inherit',
		env: {
			...process.env, E2E_WORKERS: '1', E2E_PORT: String(port), E2E_CHROME_CHANNEL: channel || (chrome ? 'chrome' : ''),
			RETAINNOTE_CLIENT: 'built', RETAINNOTE_CLIENT_DIR: client, PLAYWRIGHT_JSON_OUTPUT_FILE: json,
		},
	});
	if (child.error) throw child.error;
	const report = JSON.parse(readFileSync(json, 'utf8'));
	function visit(suite) {
		for (const entry of suite.specs ?? []) {
			for (const test of entry.tests) {
				const passed = test.status === 'expected' && test.results.length === 1 && test.results[0].status === 'passed';
				tests.push({ file: local(resolve(report.config.rootDir, entry.file)), name: entry.title,
					status: passed ? 'passed' : test.status === 'skipped' ? 'skipped' : 'failed' });
			}
		}
		for (const sub of suite.suites ?? []) visit(sub);
	}
	visit(report);
	return child.status === 0 && report.errors.length === 0;
}

// Keep first-turn results separate. A successful follow-up must never count as unassisted success.
async function modelResults() {
	const { scenarios } = await import('../tests/ai-notes/scenarios.mjs');
	const trials = scenarios.map(({ id, name }) => {
		const file = id + '.json';
		if (!existsSync(join(output, file))) return { name, missing: true };
		const data = JSON.parse(readFileSync(join(output, file), 'utf8'));
		return {
			name, file, model: data.model, calls: data.calls.map(call => call.name),
			initialFailures: data.first?.failures ?? data.failures, followUp: Boolean(data.first), failures: data.failures,
		};
	});
	const initial = trials.filter(trial => trial.initialFailures?.length === 0).length;
	const prompted = trials.filter(trial => trial.followUp).length;
	const recorded = trials.filter(trial => !trial.missing).length;
	if (recorded < trials.length) {
		console.error('模型评估未完成，收到 ' + recorded + '/' + trials.length + ' 份记录。请检查本地推理服务、AI_NOTES_PORT 和 AI_NOTES_MODEL。');
	} else {
		console.log('首次达标 ' + initial + '/' + trials.length + '，追加提示 ' + prompted + ' 项');
	}
	return { initial, prompted, recorded, trials };
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const report = { mode, commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain', '--', 'src', 'tests', 'packages', 'scripts', 'package.json')),
	platform: process.platform, node: process.version, started: new Date().toISOString(), stages: [], ok: false };
const summary = join(output, 'summary.json');
console.log('AI 笔记验收', mode, local(summary));
for (const stage of modes[mode]) {
	const started = Date.now();
	const result = { stage, tests: [], ok: false };
	report.stages.push(result);
	try {
		for (const file of files[stage]) if (!existsSync(file)) throw Error('Missing test file ' + file);
		const completed = stage === 'browser' ? browserTests(result.tests) : await nodeTests(stage, result.tests);
		result.missing = files[stage].filter(file => !result.tests.some(test => test.file === file && test.status === 'passed'));
		if (stage === 'model') {
			result.evaluation = await modelResults();
			for (const trial of result.evaluation.trials) if (trial.missing) result.missing.push(trial.name);
		}
		if (result.missing.length) console.error('未得到通过记录', result.missing);
		result.ok = completed && !result.missing.length && result.tests.every(test => test.status === 'passed' ||
			(test.status === 'skipped' && process.platform !== 'win32' && test.name.startsWith('Windows PowerShell forwards ')));
	} catch (error) {
		result.error = error.message;
		console.error(error);
	}
	result.ms = Date.now() - started;
	result.passed = result.tests.filter(test => test.status === 'passed').length;
	result.skipped = result.tests.filter(test => test.status === 'skipped').length;
	console.log(stage, result.ok ? 'PASS' : 'FAIL', result.passed + '/' + result.tests.length, result.skipped + ' skipped', result.ms + 'ms');
	writeFileSync(summary, JSON.stringify(report, null, 2) + '\n');
}
report.ok = report.stages.every(stage => stage.ok);
report.passed = report.stages.reduce((count, stage) => count + stage.passed, 0);
report.total = report.stages.reduce((count, stage) => count + stage.tests.length, 0);
writeFileSync(summary, JSON.stringify(report, null, 2) + '\n');
console.log(report.ok ? 'PASS' : 'FAIL', mode, report.passed + '/' + report.total, local(summary));
process.exitCode = report.ok ? 0 : 1;
