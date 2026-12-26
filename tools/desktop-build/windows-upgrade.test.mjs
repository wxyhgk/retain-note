import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { agentHostFile } from '../../src/retainnote/server/agent-host-file.mjs';
import { rpcServer } from '../../src/retainnote/server/rpc.mjs';
import { compileWindowsUpgrade } from './installer.mjs';

test('Windows setup waits for locks and asks only its own orphaned agent to quit if idle', {
	skip: process.platform !== 'win32', timeout: 75_000,
}, async t => {
	const dir = mkdtempSync(join(tmpdir(), 'rn-upgrade-'));
	const root = join(dir, '安装 文件');
	const notes = join(dir, 'test-notes');
	const app = join(root, 'RetainNote.exe');
	const node = join(root, 'resources', 'node.exe');
	const cache = agentHostFile(notes);
	const children = [];
	const token = randomUUID();
	let owner = process.pid;
	let idle = false;
	let requests = 0;
	let host;
	const server = createServer(rpcServer({ token, methods: {
		health: () => ({ pid: host.pid, mainPid: owner }),
		shutdownIfIdle: (pid) => {
			requests++;
			if (pid !== owner || !idle) return false;
			host.stdin.end();
			return true;
		},
	} }));
	t.after(async () => {
		server.close();
		for (const p of children) {
			if (p.exitCode !== null || p.signalCode) continue;
			p.stdin.end();
			await once(p, 'exit');
		}
		rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
	});
	const helper = compileWindowsUpgrade(dir);
	const check = async () => {
		const p = spawn(helper, [root], {
			windowsHide: true, env: { ...process.env, RETAINNOTE_NOTES_DIR: notes },
		});
		return (await once(p, 'exit'))[0];
	};
	const hold = async file => {
		const p = spawn(file, ['-e', 'console.log("ready");process.stdin.resume()'], { windowsHide: true });
		children.push(p);
		await once(p.stdout, 'data');
		return p;
	};
	assert.equal(await check(), 0, 'fresh install');
	mkdirSync(join(root, 'resources'), { recursive: true });
	mkdirSync(join(notes, '.retainnote-cache'), { recursive: true });
	copyFileSync(process.execPath, app);
	copyFileSync(process.execPath, node);
	chmodSync(app, 0o444);
	try { assert.equal(await check(), 4, 'read-only executable'); }
	finally { chmodSync(app, 0o666); }
	const editor = await hold(app);
	assert.equal(await check(), 1, 'live editor');
	editor.stdin.end();
	await once(editor, 'exit');
	host = await hold(node);
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const record = pid => writeFileSync(cache, JSON.stringify({ pid, token, url: 'http://127.0.0.1:' + server.address().port + '/' }));
	record(process.pid);
	assert.equal(await check(), 2, 'different installation');
	record(host.pid);
	assert.equal(await check(), 2, 'live owner');
	assert.equal(requests, 0);
	owner = editor.pid;
	assert.equal(await check(), 2, 'agent declined shutdown');
	assert.equal(requests, 1);
	assert.equal(host.exitCode, null);
	idle = true;
	assert.equal(await check(), 0, 'idle orphan exited');
	assert.equal(requests, 2);
	assert.equal(host.exitCode, 0);
	const transient = await hold(node);
	setTimeout(() => transient.stdin.end(), 300);
	assert.equal(await check(), 0, 'short-lived lock');
});
