import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);
const bundle = { format: 'retainnote.conversation-clone', version: 1, record: { items: [] }, attachments: [] };

async function cli(args: string[], env: NodeJS.ProcessEnv = {}) {
	return run(process.execPath, [join(root, 'bin/retainnote.mjs'), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
}

async function api(t: TestContext) {
	const calls: Array<{ method: string; url: string; body: any }> = [];
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(Buffer.from(chunk));
		const bodyText = Buffer.concat(chunks).toString('utf8');
		calls.push({ method: request.method ?? '', url: request.url ?? '', body: bodyText ? JSON.parse(bodyText) : null });
		response.setHeader('content-type', 'application/json');
		if (request.url?.endsWith('/clone-bundle')) response.end(JSON.stringify({ bundle }));
		else response.end(JSON.stringify({ conversation: { id: 'imported-chat' } }));
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	return { calls, url: `http://127.0.0.1:${address.port}` };
}

test('CLI exports a bundle without overwriting an existing file and imports it as a new conversation', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-clone-cli-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const { calls, url } = await api(t);
	const output = join(folder, 'conversation.json');
	const exported = await cli(['export-conversation', '--id', 'chat-123', '--output', output, '--url', url]);
	assert.deepEqual(JSON.parse(exported.stdout), { exported: true, file: output, bytes: Buffer.byteLength(JSON.stringify(bundle)) });
	assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), bundle);
	await assert.rejects(cli(['export-conversation', '--id', 'chat-123', '--output', output, '--url', url]));
	assert.deepEqual(calls[0], { method: 'GET', url: '/api/retainnote/conversations/chat-123/clone-bundle', body: null });

	const imported = await cli(['import-conversation', '--input', output, '--url', url]);
	assert.equal(JSON.parse(imported.stdout).conversation.id, 'imported-chat');
	assert.equal(calls[1].method, 'POST');
	assert.equal(calls[1].url, '/api/retainnote/conversations/import-bundle');
	assert.deepEqual(calls[1].body, { bundle });
});

test('CLI validates local URL and bundle envelope before making an import request', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-clone-cli-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const { calls, url } = await api(t);
	await assert.rejects(cli(['export-conversation', '--id', 'chat-1', '--output', join(folder, 'out'), '--url', 'https://example.com']), (error: any) => /NON_LOCAL_RETAINNOTE_URL/u.test(error.stderr));
	const malformed = join(folder, 'malformed.json');
	await writeFile(malformed, JSON.stringify({ format: 'unknown', version: 1 }));
	await assert.rejects(cli(['import-conversation', '--input', malformed, '--url', url]), (error: any) => /INVALID_CLONE_BUNDLE/u.test(error.stderr));
	assert.deepEqual(calls, []);
});

test('clone commands have independent help and reject oversized bundle files', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-clone-cli-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const help = await cli(['import-conversation', '--help']);
	assert.match(help.stdout, /retainnote import-conversation/u);
	const large = join(folder, 'large.json');
	await writeFile(large, Buffer.alloc(4 * 1024 * 1024 + 1, 0x20));
	await assert.rejects(cli(['import-conversation', '--input', large]), (error: any) => /CLONE_BUNDLE_TOO_LARGE/u.test(error.stderr));
});
