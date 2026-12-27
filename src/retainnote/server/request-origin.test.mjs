import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedUpgrade, fromRetainNote } from './request-origin.mjs';

test('HTTP and websocket requests share the same Origin and Fetch Metadata rules', () => {
	const host = 'localhost:4488';
	for (const [headers, expected] of [
		[{}, true],
		[{ origin: 'http://' + host, 'sec-fetch-site': 'same-origin' }, true],
		[{ origin: 'https://' + host, 'sec-fetch-site': 'none' }, true],
		[{ origin: 'http://localhost:4489' }, false],
		[{ origin: 'null' }, false],
		[{ 'sec-fetch-site': 'cross-site' }, false],
		[{ 'sec-fetch-site': 'same-site' }, false],
	]) {
		const request = { socket: { remoteAddress: '::1' }, headers: { host, ...headers } };
		assert.equal(fromRetainNote(request), expected);
		assert.equal(allowedUpgrade(request), expected);
	}
});

test('upgrades additionally check the peer address and local Host', () => {
	for (const [remoteAddress, host, expected] of [
		['127.0.0.1', 'localhost:4488', true],
		['::1', '[::1]:4488', true],
		['::ffff:127.0.0.1', 'app.localhost:4488', true],
		['192.0.2.1', 'localhost:4488', false],
		['127.0.0.1', 'example.invalid:4488', false],
	]) {
		assert.equal(allowedUpgrade({ socket: { remoteAddress }, headers: { host } }), expected);
	}
});
