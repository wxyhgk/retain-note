#!/usr/bin/env node
import { spawnProgram } from '../packages/process/tasks.mjs';

// The AI panel's OpenCode (src/retainnote/server/ai/opencode-program.mjs): the OpenCode RetainNote found on this machine,
// told as JSON in RETAINNOTE_OPENCODE_COMMAND, run as an ACP agent (`opencode acp`), its own setup and free models.
const told = process.env.RETAINNOTE_OPENCODE_COMMAND ? JSON.parse(process.env.RETAINNOTE_OPENCODE_COMMAND) : null;
if (!Array.isArray(told) || !told.length) {
	process.stderr.write('OpenCode was not found on this machine: install it from https://opencode.ai\n');
	process.exit(1);
}
const [executable, ...start] = told;
const child = spawnProgram(executable, [...start, 'acp'], { cwd: process.cwd(), env: { ...process.env, NO_COLOR: '1' }, stdio: 'inherit', windowsHide: true });

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
	process.on(signal, () => child.kill(signal));
}
child.once('error', (error) => {
	process.stderr.write(`OpenCode could not start: ${error.message}\n`);
	process.exitCode = 1;
});
child.once('exit', (code, signal) => {
	process.exitCode = code ?? (signal ? 1 : 0);
});
