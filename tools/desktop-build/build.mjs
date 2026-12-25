#!/usr/bin/env node
/**
 * Builds the RetainNote desktop app for one platform (the cross-platform driver behind
 * tools/retainnote-app/build.sh on macOS and .github/workflows/desktop.yml everywhere):
 *
 *   node tools/desktop-build/build.mjs [--target mac|win|linux] [--repo <folder>] [--out <folder>]
 *                                      [--no-bundled] [--skip-install]
 *
 * It installs the Electron shell's dependencies, packages it with electron-builder (RETAINNOTE_TARGET
 * picks mac/win/linux `dir`), copies the result to --out, and unless --no-bundled stages the bundled
 * server into it (stage-bundled.mjs). On macOS the app is ad-hoc codesigned (deep) at the end, as
 * build.sh always did. Defaults: the target of this machine, this repository, tools/desktop-build/out/<target>.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { publisherConfig } from '../../src/retainnote/server/updates/config.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
	const at = args.indexOf(name);
	return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const target = value('--target', process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux');
const repo = resolve(value('--repo', join(here, '..', '..')));
const out = resolve(value('--out', join(here, 'out', target)));
const bundled = !flag('--no-bundled');
const skipInstall = flag('--skip-install');
const shellDir = join(repo, 'tools', 'retainnote-electron');
const updateKey = value('--update-key', process.env.RETAINNOTE_UPDATE_KEY_FILE);
const updateFeed = value('--update-feed', process.env.RETAINNOTE_UPDATE_FEED);
if (updateFeed && !updateKey) throw new Error('--update-feed requires --update-key');
const publisher = updateKey && publisherConfig(readFileSync(updateKey, 'utf8'), updateFeed);

function run(command, runArgs, options = {}) {
	console.log(`[build] ${command} ${runArgs.join(' ')}`);
	// A .cmd shim requires a shell on Windows. Invoke npm's JS entry with Node
	// so build arguments and paths are always passed as separate values.
	if (command === 'npm' && process.platform === 'win32') {
		const cli = process.env.npm_execpath?.endsWith('npm-cli.js') ? process.env.npm_execpath
			: join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
		return run(process.execPath, [cli, ...runArgs], options);
	}
	const result = spawnSync(command, runArgs, { stdio: 'inherit', windowsHide: true, ...options });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`${command} exited ${result.status}`);
}

function findBuiltApp() {
	const targetDir = join(shellDir, 'target');
	const found = [];
	const walk = (dir, depth) => {
		if (depth > 3) return;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory() && (entry.name === 'RetainNote.app' || entry.name === 'win-unpacked' || entry.name === 'linux-unpacked')) found.push(path);
			else if (entry.isDirectory()) walk(path, depth + 1);
		}
	};
	walk(targetDir, 0);
	// The folder for this run's target (a stale one from another target may sit beside it).
	const wanted = target === 'mac' ? '.app' : target === 'win' ? 'win-unpacked' : 'linux-unpacked';
	return found.find((p) => p.endsWith(wanted)) ?? found[0] ?? null;
}

if (!existsSync(join(repo, 'src', 'retainnote', 'serve.mjs'))) throw new Error(`${repo} 不是 RetainNote 的文件夹（没有 src/retainnote/serve.mjs）`);
if (!skipInstall) {
	run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: shellDir });
	if (!existsSync(join(shellDir, 'node_modules', 'electron', 'dist'))) {
		run(process.execPath, [join(shellDir, 'node_modules', 'electron', 'install.js')], { cwd: join(shellDir, 'node_modules', 'electron') });
	}
	if (bundled) run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: repo });
}

run('npm', ['run', 'package'], {
	cwd: shellDir,
	env: { ...process.env, RETAINNOTE_REPO: repo, RETAINNOTE_TARGET: target, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
});

const built = findBuiltApp();
if (!built) throw new Error(`Electron 打包没有产物（${join(shellDir, 'target')}）`);
const appName = target === 'mac' ? 'RetainNote.app' : 'RetainNote';
const destination = join(out, appName);
rmSync(destination, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const { copyTree } = await import('./stage-bundled.mjs');
copyTree(built, destination);
console.log(`[build] ${built} -> ${destination}`);

if (bundled) {
	const { stageBundled } = await import('./stage-bundled.mjs');
	const resourcesDir = target === 'mac' ? join(destination, 'Contents', 'Resources') : join(destination, 'resources');
	await stageBundled({ repo, resourcesDir });
	if (publisher) writeFileSync(join(resourcesDir, 'retainnote', 'update-publisher.json'), JSON.stringify(publisher));
}

if (process.platform === 'darwin') {
	// Not --deep: electron-builder already signed the nested frameworks/helpers, and deep-signing the
	// bundle fails on the Electron Framework ("unsealed contents"); a shallow sign re-seals the bundle
	// (including the staged server) over those existing signatures.
	run('codesign', ['--force', '--sign', '-', destination]);
}
console.log(`[build] done: ${destination}${bundled ? ' (bundled)' : ''}`);
