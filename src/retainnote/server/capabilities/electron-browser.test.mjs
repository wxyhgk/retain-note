import assert from 'node:assert/strict';
import test from 'node:test';

import { CapabilityRegistry } from './registry.mjs';
import { createElectronBrowserCapability } from './electron-browser.mjs';

const URL = 'http://127.0.0.1:39421/';
const TOKEN = 'a'.repeat(64);

function response(value, status = 200, headers = {}) {
	return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function capabilityFor(reply) {
	const requests = [];
	const capability = createElectronBrowserCapability({
		url: URL,
		token: TOKEN,
		fetchImpl: async (url, options) => {
			requests.push({ url: String(url), options });
			return typeof reply === 'function' ? reply(url, options) : response(reply);
		},
	});
	return { capability, requests };
}

test('requires a loopback endpoint and a full-length random token', () => {
	for (const options of [
		{ url: 'http://example.org/', token: TOKEN },
		{ url: 'https://127.0.0.1/', token: TOKEN },
		{ url: 'http://127.0.0.1/', token: 'short' },
		{ url: 'http://user:pass@127.0.0.1/', token: TOKEN },
	]) {
		assert.throws(() => createElectronBrowserCapability(options), /loopback HTTP/u);
	}
});

test('lists bounded public tabs and authenticates only to the private invoke route', async () => {
	const { capability, requests } = capabilityFor([
		{ id: 'tab-1', title: 'Readme', url: 'https://example.org/docs', active: true },
		{ id: 'tab-2', title: 'blank', url: 'about:blank', active: false },
	]);
	const result = await capability.operations.tabs.execute({});
	assert.deepEqual(result, [
		{ id: 'tab-1', title: 'Readme', url: 'https://example.org/docs', active: true },
		{ id: 'tab-2', title: 'blank', url: null, active: false },
	]);
	assert.equal(requests[0].url, 'http://127.0.0.1:39421/invoke');
	assert.equal(requests[0].options.headers.Authorization, 'Bearer ' + TOKEN);
	assert.deepEqual(JSON.parse(requests[0].options.body), { action: 'tabs' });
});

test('rejects private or malformed page metadata and bounds the accessibility snapshot', async () => {
	const tabs = capabilityFor([{ id: 'tab-1', title: 'x', url: 'https://example.org/', active: true }]);
	const metadata = await tabs.capability.operations.tabs.execute({});
	const snapshot = capabilityFor((_url, options) => response(JSON.parse(options.body).action === 'tabs'
		? metadata
		: { snapshot: 'x'.repeat(30_000), refs: 1, revision: 2 }));
	assert.deepEqual(await snapshot.capability.operations.snapshot.execute({ tabId: metadata[0].id }), {
		url: 'https://example.org/',
		title: 'x',
		snapshot: 'x'.repeat(24_000),
		refs: 1,
		revision: 2,
	});

	for (const url of ['http://127.0.0.1:4321/retainnote', 'file:///etc/passwd', 'https://user:pass@example.org/']) {
		const invalid = capabilityFor([{ id: 'tab-1', title: 'x', url, active: true }]);
		await assert.rejects(invalid.capability.operations.tabs.execute({}), { statusCode: 502 });
	}
});

test('returns only a bounded PNG screenshot payload', async () => {
	const data = Buffer.from('png').toString('base64');
	const { capability } = capabilityFor({ mediaType: 'image/png', data });
	assert.deepEqual(await capability.operations.screenshot.execute({ tabId: 'tab-1' }), {
		image: { mediaType: 'image/png', data },
	});

	const tooLarge = capabilityFor({ image: { mediaType: 'image/png', data: 'A'.repeat(5 * 1024 * 1024 + 1) } });
	await assert.rejects(tooLarge.capability.operations.screenshot.execute({ tabId: 'tab-1' }), { statusCode: 413 });
});

test('denies browser mutations outside a writable desktop session before making a request', async () => {
	const { capability, requests } = capabilityFor({ ok: true });
	const operation = capability.operations.click;
	for (const context of [
		undefined,
		{ desktop: false, readOnly: true },
		{ desktop: true, remote: true },
		{ desktop: true, readOnly: true },
		{ desktop: true, canWrite: () => false },
	]) {
		await assert.rejects(operation.execute({ tabId: 'tab-1', ref: '@e' + 'a'.repeat(32) + '-1' }, context), { statusCode: 403 });
	}
	assert.equal(requests.length, 0);
	await assert.rejects(operation.execute({ tabId: 'tab-1', ref: '@e1' }, { desktop: true, canWrite: () => true }), { statusCode: 400 });
	assert.equal(requests.length, 0);
	const ref = '@e' + 'a'.repeat(32) + '-1';
	await operation.execute({ tabId: 'tab-1', ref }, { desktop: true, canWrite: () => true });
	assert.deepEqual(JSON.parse(requests[0].options.body), { action: 'click', tabId: 'tab-1', ref });
});

test('click and type are confirm-only writes in the shared capability registry', async () => {
	const { capability } = capabilityFor({ ok: true });
	const approvals = [];
	const registry = new CapabilityRegistry({
		approve: async ({ id, context }) => {
			approvals.push({ id, context });
			return true;
		},
	});
	registry.register(capability);
	assert.deepEqual(registry.listControls('/browser').map(({ path, kind, writable }) => ({ path, kind, writable })), [
		{ path: '/browser/click', kind: 'action', writable: undefined },
		{ path: '/browser/screenshot', kind: 'action', writable: undefined },
		{ path: '/browser/snapshot', kind: 'action', writable: undefined },
		{ path: '/browser/tabs', kind: 'action', writable: undefined },
		{ path: '/browser/type', kind: 'action', writable: undefined },
	]);
	const click = registry.list().find(({ id }) => id === 'browser.click');
	assert.equal(click.access, 'write');
	assert.equal(click.permission, 'confirm');
	await assert.rejects(registry.invoke('browser.click', { tabId: 'tab-1', ref: '@e' + 'a'.repeat(32) + '-1' }, { desktop: true }, { readOnly: true }), { code: 'denied' });
	assert.equal(approvals.length, 0);
});

test('refuses oversized and malformed bridge responses', async () => {
	const oversized = capabilityFor((_url, _options) => new Response('x'.repeat(5 * 1024 * 1024 + 1)));
	await assert.rejects(oversized.capability.operations.tabs.execute({}), { statusCode: 413 });
	const malformed = capabilityFor('not-json');
	await assert.rejects(malformed.capability.operations.tabs.execute({}), { statusCode: 502 });
});
