import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import test from 'node:test';

import { createCdpHttpBridge, CDP_HTTP_LIMITS } from '../src/cdp-http.ts';

const TOKEN = 'a'.repeat(64);

async function withServer(run: (url: string, called: unknown[]) => Promise<void>) {
	const called: unknown[] = [];
	const server = createCdpHttpBridge(TOKEN, async (input) => {
		called.push(input);
		return { ok: true, input };
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	try {
		await run('http://127.0.0.1:' + address.port, called);
	} finally {
		await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
	}
}

test('accepts only loopback JSON actions with the private bearer token', async () => {
	await withServer(async (url, called) => {
		const response = await fetch(url + '/invoke', {
			method: 'POST',
			headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
			body: JSON.stringify({ action: 'snapshot', tabId: 'tab_1' }),
		});
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { ok: true, input: { action: 'snapshot', tabId: 'tab_1' } });
		assert.deepEqual(called, [{ action: 'snapshot', tabId: 'tab_1' }]);
	});
});

test('rejects wrong path, method, token, content type and malformed JSON', async () => {
	await withServer(async (url, called) => {
		const request = (path: string, init: RequestInit = {}) => fetch(url + path, init);
		assert.equal((await request('/other', { method: 'POST' })).status, 404);
		assert.equal((await request('/invoke')).status, 404);
		assert.equal((await request('/invoke', { method: 'POST', headers: { authorization: 'Bearer bad', 'content-type': 'application/json' }, body: '{}' })).status, 403);
		assert.equal((await request('/invoke', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN }, body: '{}' })).status, 415);
		assert.equal((await request('/invoke', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: '{' })).status, 400);
		assert.deepEqual(called, []);
	});
});

test('bounds request and response bodies', async () => {
	await withServer(async (url) => {
		const request = await fetch(url + '/invoke', {
			method: 'POST',
			headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
			body: JSON.stringify({ action: 'x'.repeat(CDP_HTTP_LIMITS.requestBytes) }),
		});
		assert.equal(request.status, 413);

		const server = createCdpHttpBridge(TOKEN, async () => 'x'.repeat(CDP_HTTP_LIMITS.responseBytes));
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const address = server.address();
		assert.ok(address && typeof address !== 'string');
		try {
			const response = await fetch('http://127.0.0.1:' + address.port + '/invoke', {
				method: 'POST',
				headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
				body: '{}',
			});
			assert.equal(response.status, 413);
		} finally {
			await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
		}
	});
});
