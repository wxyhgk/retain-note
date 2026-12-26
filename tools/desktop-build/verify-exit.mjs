/** Exercise the actual Electron pipe and installed server, with a private empty notebook. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readAgentHostFile, running } from '../../src/retainnote/server/agent-host-file.mjs';
import { rpcClient } from '../../src/retainnote/server/rpc.mjs';

const desktop = readFileSync(new URL('../retainnote-electron/src/main.ts', import.meta.url), 'utf8');
const lifeline = JSON.parse(desktop.match(/^const LIFELINE = (".*");\r?$/mu)[1]);
const stage = join(dirname(process.execPath), 'retainnote');
const scratch = mkdtempSync(join(tmpdir(), 'rn-exit-'));
const notes = join(scratch, 'notes');
mkdirSync(join(notes, 'blog'), { recursive: true });
// BLOG_DIR switches on the agent test shortcut, which cannot test a detached
// desktop host. Use NOTES_DIR to keep both the notebook and its cache isolated.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(RETAINNOTE_|NODE_)/i.test(key)));
Object.assign(env, {
	E2E_ISOLATED: '1', RETAINNOTE_NOTES_DIR: notes, RETAINNOTE_RUNTIME_ROOT: scratch,
	RETAINNOTE_CLIENT: 'built', RETAINNOTE_CLIENT_DIR: join(stage, 'client'), RETAINNOTE_MILKDOWN_BUNDLED: '1',
	RETAINNOTE_DRIVE_DIR: join(scratch, 'drive'), RETAINNOTE_SESSIONS_HOME: join(scratch, 'sessions'),
});
const port = 4400 + (process.pid % 24000);
const main = spawn(process.execPath, ['--import', lifeline, 'server.mjs', '--desktop-review', '--port', String(port), '--host', '127.0.0.1'], {
	cwd: stage, env, stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true,
});
const exited = once(main, 'exit');
let host;
try {
	for (let i = 0; i < 600 && main.exitCode === null; i++) {
		host = readAgentHostFile(notes);
		if (host) break;
		await delay(100);
	}
	assert.ok(host, 'installed agent did not start');
	// /Applications and /opt are read-only to the user: mods go to the runtime root, not beside the code.
	assert.ok(existsSync(join(scratch, '.retainnote-mods')), 'mods folder is not in the runtime root');
	const client = rpcClient(() => host);
	const health = await client.call('health');
	assert.equal(health.mainPid, main.pid);
	assert.equal(health.pid, host.pid);
	main.stdin.end();
	await exited;
	for (let i = 0; i < 100 && running(host.pid); i++) await delay(100);
	assert.ok(!running(host.pid), 'desktop quit left the idle agent running');
	console.log('Desktop EOF released both installed server and idle agent');
} finally {
	main.stdin.end();
	await exited;
	if (host && running(host.pid)) {
		await rpcClient(() => host).call('shutdownIfIdle', main.pid).catch(() => {});
		for (let i = 0; i < 60 && running(host.pid); i++) await delay(100);
	}
	if (!host || !running(host.pid)) rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}
