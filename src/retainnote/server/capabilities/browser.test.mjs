import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';

import { createBrowserCapability, readPublicDocument } from './browser.mjs';
import { CapabilityRegistry } from './registry.mjs';
import { launchWebBrowser } from '../web/web-render.mjs';

function response(statusCode, headers, body = '') {
	return Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers });
}

const publicIpv4 = { address: '93.184.215.14', family: 4 };
const publicIpv6 = { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 };

test('browser reads only checked addresses, including each redirect', async () => {
	const addresses = new Map([
		['docs.example.com', [publicIpv4]],
		['guide.example.com', [publicIpv6]],
	]);
	const calls = [];
	const document = await readPublicDocument('https://docs.example.com/start', {
		resolve: async (host) => addresses.get(host),
		request: async (url, pinned) => {
			calls.push({ url: url.href, pinned });
			return calls.length === 1
				? response(302, { location: 'https://guide.example.com/read' })
				: response(200, { 'content-type': 'text/html; charset=utf-8' }, '<p>Guide</p>');
		},
	});
	assert.deepEqual(calls, [
		{ url: 'https://docs.example.com/start', pinned: [publicIpv4] },
		{ url: 'https://guide.example.com/read', pinned: [publicIpv6] },
	]);
	assert.equal(document.url, 'https://guide.example.com/read');
	assert.equal(document.body.toString(), '<p>Guide</p>');
});

test('browser refuses local, special-purpose, authenticated and non-web destinations', async () => {
	const never = async () => assert.fail('The refused destination was requested');
	for (const url of [
		'file:///private/file.html',
		'https://user:secret@example.com/',
		'https://localhost/',
		'http://127.0.0.1/',
		'http://[::1]/',
		'http://[64:ff9b::7f00:1]/',
		'http://[2002:7f00:1::]/',
		'https://docs.example.com:8443/',
	]) {
		await assert.rejects(readPublicDocument(url, { resolve: never, request: never }), { name: 'WebError', statusCode: 400 });
	}
	await assert.rejects(readPublicDocument('https://docs.example.com/', {
		resolve: async () => [publicIpv4, { address: '10.0.0.14', family: 4 }],
		request: never,
	}), { name: 'WebError', statusCode: 400 });

	let requested = 0;
	await assert.rejects(readPublicDocument('https://docs.example.com/', {
		resolve: async () => [publicIpv4],
		request: async () => {
			requested += 1;
			return response(302, { location: 'http://127.0.0.1/' });
		},
	}), { name: 'WebError', statusCode: 400 });
	assert.equal(requested, 1);
});

test('browser refuses responses other than readable bounded documents', async () => {
	const resolve = async () => [publicIpv4];
	const read = (request) => readPublicDocument('https://docs.example.com/', { resolve, request });
	await assert.rejects(read(async () => response(401, {})), { name: 'WebError' });
	await assert.rejects(read(async () => response(200, { 'content-type': 'application/pdf' })), { statusCode: 415 });
	await assert.rejects(
		read(async () => response(200, { 'content-type': 'text/plain' }, 'a'.repeat(2 * 1024 * 1024 + 1))),
		{ statusCode: 413 },
	);
});

test('browser inspects static content in a fresh Chromium context for each operation', { timeout: 30_000 }, async (t) => {
	let browser;
	try {
		browser = await launchWebBrowser();
	} catch (error) {
		if (error.name === 'WebError') return t.skip(error.message);
		throw error;
	}
	t.after(() => browser.close());
	let contexts = 0;
	let closed = 0;
	const capability = createBrowserCapability({
		launch: async () => {
			let context;
			return {
				async newContext(options) {
					context = await browser.newContext(options);
					contexts += 1;
					return context;
				},
				async close() {
					await context.close();
					closed += 1;
				},
			};
		},
		readDocument: async (url) => ({
			url,
			contentType: 'text/html',
			body: Buffer.from(`<!doctype html><title>Guide</title>
				<h1>Public guide</h1><p>Read the documentation.</p>
				<script>document.body.textContent = 'Script ran';</script>
				<iframe srcdoc="Hidden frame content"></iframe>`),
		}),
	});
	const args = { url: 'https://docs.example.com/' };
	const registry = new CapabilityRegistry();
	registry.register(capability);
	const [read, screenshot, snapshot] = registry.listControls('/browser');
	assert.deepEqual(await registry.invoke(read.id, args), {
		title: 'Guide', url: args.url, text: 'Public guide\n\nRead the documentation.', truncated: false,
	});
	const structure = await registry.invoke(snapshot.id, args);
	assert.match(structure.text, /heading "Public guide" \[level=1\]/u);
	assert.doesNotMatch(structure.text, /Script ran|Hidden frame content/u);
	const image = (await registry.invoke(screenshot.id, args)).image;
	assert.equal(image.mediaType, 'image/png');
	assert.equal(Buffer.from(image.data, 'base64').subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
	assert.equal(contexts, 3);
	assert.equal(closed, contexts);
});
