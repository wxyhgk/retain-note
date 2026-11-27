import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const [mode = 'baseline', ...extra] = process.argv.slice(2);
if (!['baseline', 'phase1', 'phase2'].includes(mode) || extra.length) {
	console.error('Usage: npm run test:ai-capabilities -- [baseline|phase1|phase2]');
	process.exit(2);
}

const port = Number(process.env.E2E_PORT ?? 4460);
// Playwright also starts its RetainMol fixture at the base port plus 599.
const maxPort = 65535 - 599;
if (!Number.isInteger(port) || port < 4400 || port > maxPort) {
	console.error('E2E_PORT must be an integer between 4400 and ' + maxPort + '.');
	process.exit(2);
}
// Each invocation gets its own Playwright slots, test notes and settings.
for (const name of Object.keys(process.env)) {
	if (/^(?:E2E_|RETAINNOTE_|STUDIO_)/u.test(name) || name === 'TEST_PARALLEL_INDEX') delete process.env[name];
}
const require = createRequire(import.meta.url);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
// Playwright clears test-results/ when a regular browser run starts.
const outputParent = resolve('test-results-ai-capabilities');
mkdirSync(outputParent, { recursive: true });
const output = mkdtempSync(join(outputParent, 'run-'));

const server = 'src/retainnote/server';
const baselineNode = [
	...['registry', 'settings', 'package-settings', 'files'].map((name) => server + '/capabilities/' + name + '.test.mjs'),
	server + '/notify/notice-inbox.test.mjs',
	server + '/ai/pi-agent.test.mjs',
];
const baselineBrowser = ['theme.spec.ts', 'plugins-dialog.spec.ts', 'chat-attachment.spec.ts'];
const phaseNode = [...baselineNode, server + '/capabilities/virtual-paths.test.mjs'];
const phaseBrowser = [...baselineBrowser, 'ai-capability-settings.spec.ts'];
const phaseNodeCases = ['VFS-01', 'VFS-02', 'AUTH-01', 'AUTH-02', 'HOT-01', 'SET-02', 'SET-03'];
const phaseBrowserCases = ['SET-01'];

const report = {
	mode,
	commit: git('rev-parse', 'HEAD'),
	dirty: Boolean(git('status', '--porcelain')),
	node: process.version,
	platform: process.platform + '-' + process.arch,
	port,
	checks: [],
};

function record(check, tests, files, cases, runnerPassed) {
	const passed = tests.filter((test) => test.status === 'passed');
	const missingFiles = files.filter((file) => !tests.some((test) => test.file === file));
	const unverifiedCases = cases.filter((id) => !passed.some((test) => test.name.includes('[' + id + ']')));
	const ok = runnerPassed && tests.length > 0 && tests.every((test) => test.status === 'passed') &&
		!missingFiles.length && !unverifiedCases.length;
	const result = { check, ok, runnerPassed, tests, missingFiles, unverifiedCases };
	report.checks.push(result);
	console.log(check + ' — ' + passed.length + '/' + tests.length + ' passed');
	if (missingFiles.length) console.log('Missing test evidence: ' + missingFiles.join(', '));
	if (unverifiedCases.length) console.log('Unverified: ' + unverifiedCases.join(', '));
}

async function runNode(files, cases) {
	const results = [];
	const available = files.filter((file) => existsSync(file));
	let runnerPassed = false;
	if (available.length) {
		const stream = run({ files: available.map((file) => resolve(root, file)) });
		for (const type of ['test:pass', 'test:fail']) {
			stream.on(type, (test) => {
				// An empty file can be reported as a passing test named after the file.
				if (type === 'test:pass' && test.nesting === 0 && test.name === test.file) return;
				if (test.details?.type === 'suite' && !test.skip && !test.todo && type === 'test:pass') return;
				const status = test.skip || test.todo ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed';
				const file = test.file ? relative(root, test.file) : null;
				results.push({ name: test.name, file, status });
			});
		}
		stream.on('test:summary', (summary) => {
			if (!summary.file) runnerPassed = summary.success;
		});
		for await (const line of stream.compose(spec)) process.stdout.write(line);
	}
	record('Node', results, files, cases, runnerPassed);
}

function browserTests(suite, testDir) {
	const tests = (suite.specs ?? []).flatMap((entry) => entry.tests.map((test) => ({
		name: entry.title,
		file: relative(root, resolve(testDir, entry.file)),
		status: test.status === 'expected' && test.results[0]?.status === 'passed' ? 'passed' : test.status,
	})));
	return tests.concat((suite.suites ?? []).flatMap((child) => browserTests(child, testDir)));
}

function runBrowser(browser, specs, cases) {
	const files = specs.map((file) => 'tests/e2e/' + file);
	const available = files.filter((file) => existsSync(file));
	const jsonPath = join(output, browser + '.json');
	let results = [];
	let runnerPassed = false;
	if (available.length) {
		const child = spawnSync(process.execPath, [
			require.resolve('@playwright/test/cli'), 'test',
			'-c', 'tests/e2e/playwright.config.ts',
			'--browser=' + browser, '--reporter=list,json', '--retries=0', '--forbid-only',
			'--output', join(output, browser),
			...available,
		], {
			stdio: 'inherit',
			env: {
				...process.env,
				E2E_ISOLATED: '1',
				E2E_FILE_ACCEPTANCE: mode === 'phase2' ? '1' : '0',
				E2E_RUNTIME_CONTROLS: mode === 'baseline' ? '0' : '1',
				E2E_WORKERS: '1',
				E2E_PORT: String(port),
				E2E_TRACE: '1',
				PLAYWRIGHT_JSON_OUTPUT_FILE: jsonPath,
			},
		});
		if (child.error) console.error(child.error);
		if (existsSync(jsonPath)) {
			const browserReport = JSON.parse(readFileSync(jsonPath, 'utf8'));
			results = browserTests({ suites: browserReport.suites }, browserReport.config.rootDir);
			runnerPassed = child.status === 0 && browserReport.errors.length === 0;
		}
	}
	record(browser, results, files, cases, runnerPassed);
}

const baseline = mode === 'baseline';
const nodeCases = baseline ? [] : [...phaseNodeCases];
const browserCases = baseline ? [] : [...phaseBrowserCases];
if (mode === 'phase2') {
	nodeCases.push('FILE-01', 'FILE-02');
	browserCases.push('FILE-01');
}
try {
	await runNode(baseline ? baselineNode : phaseNode, nodeCases);
	for (const browser of ['chromium', 'webkit']) {
		runBrowser(browser, baseline ? baselineBrowser : phaseBrowser, browserCases);
	}
} catch (error) {
	console.error(error);
	report.error = error.message;
}
const ok = !report.error && report.checks.length === 3 && report.checks.every((check) => check.ok);
const summaryPath = join(output, 'summary.json');
writeFileSync(summaryPath, JSON.stringify({ ...report, ok }, null, 2) + '\n');
console.log('\n' + (ok ? 'PASS' : 'FAIL') + ' ' + mode + ' — ' + relative(root, summaryPath));
process.exitCode = ok ? 0 : 1;
