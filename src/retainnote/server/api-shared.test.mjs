import assert from 'node:assert/strict';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';

import { sendFile } from './api-shared.mjs';

test('a page gone before its file is sent: the file is closed (left open, it ends the server when collected)', async () => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-send-'));
	try {
		await writeFile(join(folder, 'run.json'), '{}');
		const handle = await open(join(folder, 'run.json'));
		const closed = new Promise((resolve) => handle.once('close', resolve));
		const response = Object.assign(new Writable({ write: (_chunk, _encoding, done) => done() }), { setHeader() {} });
		response.destroy();
		await assert.rejects(sendFile(response, { body: handle.createReadStream(), contentType: 'application/json', size: 2, range: null }));
		await closed;
		assert.equal(handle.fd, -1);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
