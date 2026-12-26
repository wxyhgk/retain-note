import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { listenForUpgrade } from '../tools/retainnote-electron/src/windows-upgrade.ts';

test('desktop stays open on unsaved edits, a duplicate request or a lost installer', {
	skip: process.platform !== 'win32', timeout: 15000,
}, async t => {
	const cache = mkdtempSync(join(tmpdir(), 'rn-update-'));
	const record = join(cache, 'upgrade-' + process.pid);
	let saved = false, resumed = 0, exits = 0;
	const dispose = listenForUpgrade(cache, async () => saved, () => resumed++, () => exits++);
	t.after(() => {
		dispose();
		rmSync(cache, { force: true, recursive: true });
	});
	const until = async (ready: () => boolean) => {
		for (let i = 0; i < 100 && !ready(); i++) await wait(10);
		assert.ok(ready());
	};
	await until(() => existsSync(record));
	const connect = async (reply: string) => {
		const socket = createConnection('\\\\.\\pipe\\' + readFileSync(record, 'utf8'));
		t.after(() => { socket.destroy(); });
		socket.write('S');
		const [message] = await once(socket, 'data');
		assert.equal(String(message), reply);
		return socket;
	};
	(await connect('B')).end();
	await until(() => resumed === 1);
	saved = true;
	const first = await connect('R');
	(await connect('B')).end();
	first.end();
	await until(() => resumed === 2);
	assert.equal(exits, 0);
	(await connect('R')).end('Q');
	await until(() => exits === 1);
	assert.equal(resumed, 2);
});
