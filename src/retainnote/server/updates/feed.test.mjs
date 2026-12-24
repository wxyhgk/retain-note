import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { followFeed } from './feed.mjs';

const url = 'https://updates.invalid/latest.json';

async function until(predicate) {
	const expires = Date.now() + 3000;
	while (!predicate()) {
		assert.ok(Date.now() < expires, 'Feed operation timed out');
		await wait(5);
	}
}

test('feeds require HTTPS and reject embedded credentials and invalid intervals', () => {
	for (const address of ['file:///latest', 'http://updates.invalid/', 'https://user@updates.invalid/', url + '#foo']) {
		assert.throws(() => followFeed({ url: address, receive() {} }), /HTTPS/u);
	}
	for (const intervalMs of [NaN, 0, -1, 2 ** 31]) {
		assert.throws(() => followFeed({ url, intervalMs, receive() {} }), /timer/u);
	}
});

test('a successful batch enables conditional requests, 304 skips delivery and the next 200 replaces the validator', async (t) => {
	const sent = [];
	const received = [];
	const warnings = [];
	const responses = [
		Response.json([1], { headers: { etag: '"one"' } }),
		new Response(null, { status: 304 }),
		Response.json([2], { headers: { etag: 'W/"two"' } }),
		Response.json([3], { headers: { etag: '*' } }),
		Response.json([4]),
	];
	const stop = followFeed({
		url,
		intervalMs: 5,
		fetchImpl: async (_, { headers }) => {
			sent.push(new Headers(headers).get('if-none-match'));
			return responses.shift();
		},
		warn: (warning) => warnings.push(warning),
		receive(value) {
			received.push(value);
			if (value === 4) stop();
		},
	});
	t.after(stop);
	await until(() => received.includes(4));
	assert.deepEqual(sent, [null, '"one"', '"one"', 'W/"two"', null]);
	assert.deepEqual(received, [1, 2, 3, 4]);
	assert.deepEqual(warnings, []);
});

test('a partial receive or download failure retries the same feed, already processed versions are harmless', async (t) => {
	const sent = [];
	const warnings = [];
	let attempts = 0;
	const stop = followFeed({
		url,
		intervalMs: 5,
		fetchImpl: async (_, { headers }) => {
			sent.push(new Headers(headers).get('if-none-match'));
			if (sent.length === 1) return new Response('[', { headers: { etag: '"one"' } });
			if (sent.length === 4) {
				stop();
				return new Response(null, { status: 304 });
			}
			return Response.json([1, 2], { headers: { etag: '"one"' } });
		},
		warn: (warning) => warnings.push(warning),
		receive(value) {
			if (value === 1 && attempts > 0) throw Object.assign(new Error('installed'), { code: 'UPDATE_STALE' });
			if (value === 2 && ++attempts === 1) throw new Error('transient');
		},
	});
	t.after(stop);
	await until(() => sent.length >= 4);
	assert.deepEqual(sent, [null, null, null, '"one"']);
	assert.equal(attempts, 2);
	assert.deepEqual(warnings, ['Unable to download module updates', 'Module update rejected']);
});

test('requests use no credentials or redirects, process one item at a time and continue past a rejected item', async (t) => {
	const calls = [];
	const options = [];
	const warnings = [];
	const stop = followFeed({
		url,
		intervalMs: 5,
		fetchImpl: async (address, settings) => {
			options.push({ address, settings });
			return Response.json([1, 2, 3, 4]);
		},
		warn: (warning) => warnings.push(warning),
		async receive(value) {
			calls.push(value);
			if (value === 1) await wait(20);
			if (value === 2) throw Object.assign(new Error('old'), { code: 'UPDATE_STALE' });
			if (value === 3) throw new Error('invalid module');
			if (value === 4) stop();
		},
	});
	t.after(stop);
	await until(() => calls.length >= 4);
	await wait(20);
	assert.equal(options.length, 1);
	assert.equal(options[0].address, url);
	assert.equal(options[0].settings.redirect, 'error');
	assert.equal(options[0].settings.credentials, 'omit');
	assert.deepEqual(calls, [1, 2, 3, 4]);
	assert.deepEqual(warnings, ['Module update rejected']);
});

test('malformed, excessive or failed responses cannot reach the installer, subsequent polls can recover', async (t) => {
	const cases = [
		() => new Response('[]', { status: 503 }),
		() => new Response('['),
		() => Response.json({}),
		() => Response.json(Array.from({ length: 65 })),
		() => new Response('[1]', { headers: { 'content-length': '99999999' } }),
		() => new Response(new Uint8Array(16 * 1024 * 1024 + 1)),
	];
	const count = cases.length;
	const warnings = [];
	const received = [];
	const stop = followFeed({
		url,
		intervalMs: 5,
		fetchImpl: async () => cases.shift()?.() ?? Response.json([42]),
		warn: (warning) => warnings.push(warning),
		receive(value) {
			received.push(value);
			stop();
		},
	});
	t.after(stop);
	await until(() => received.length > 0);
	assert.deepEqual(received, [42]);
	assert.equal(warnings.length, count);
});

test('deadline expires, retries once, and stopping aborts the next fetch without a warning or a later retry', async (t) => {
	const requests = [];
	const warnings = [];
	const stop = followFeed({
		url,
		intervalMs: 5,
		timeoutMs: 40,
		fetchImpl: (_, { signal }) => new Promise((_, reject) => {
			requests.push(signal);
			signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		}),
		warn: (warning) => warnings.push(warning),
		receive() { assert.fail(); },
	});
	t.after(stop);
	await until(() => requests.length >= 2);
	stop();
	await wait(60);
	assert.equal(requests.length, 2);
	assert.ok(requests.every((signal) => signal.aborted));
	assert.deepEqual(warnings, ['Unable to download module updates']);
});
