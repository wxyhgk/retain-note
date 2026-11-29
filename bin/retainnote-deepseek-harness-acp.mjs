#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '0.2.2-rc.5';
const patch = fileURLToPath(new URL('../src/retainnote/server/ai/deepseek-harness-acp.patch.yml', import.meta.url));
const installedApp = process.env.DEEPSEEK_HARNESS_APP || (process.platform === 'darwin' ? '/Applications/DeepSeek Harness.app' : '');
const electron = join(installedApp, 'Contents', 'MacOS', 'DeepSeek Harness');
const runtime = join(installedApp, 'Contents', 'Resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const archive = join(installedApp, 'Contents', 'Resources', 'app.asar');
const usesInstalledApp = installedApp && existsSync(electron) && existsSync(archive);
// The dsh RetainNote chose (DeepSeek Harness.app's, its own downloaded one, the tests' stand-in: deepseek-account.mjs's
// launch(), given with its home and what it needs in the environment); else as before: the app's, or npx's.
const told = process.env.RETAINNOTE_DSH_COMMAND ? JSON.parse(process.env.RETAINNOTE_DSH_COMMAND) : null;
const [executable, ...start] = told ?? (usesInstalledApp ? [electron, runtime] : [process.platform === 'win32' ? 'npx.cmd' : 'npx', '--yes', '--package', `@deepseek-ai/dsh@${version}`, 'dsh']);
const args = [...start, '--profile', 'acp', '--patch', patch];
const child = spawn(executable, args, {
	cwd: process.cwd(),
	env: {
		...process.env,
		DSH_HOME: process.env.DSH_HOME || join(homedir(), '.dsh'),
		NO_COLOR: '1',
		...(!told && usesInstalledApp ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
	},
	stdio: 'inherit',
	...(process.platform === 'win32' ? { shell: true } : {}),
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
	process.on(signal, () => child.kill(signal));
}

child.once('error', (error) => {
	process.stderr.write(`DeepSeek Harness could not start: ${error.message}\n`);
	process.exitCode = 1;
});
child.once('exit', (code, signal) => {
	process.exitCode = code ?? (signal ? 1 : 0);
});
