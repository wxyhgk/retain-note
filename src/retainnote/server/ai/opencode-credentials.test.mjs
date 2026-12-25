import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { createServer } from 'node:http';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { OpenCodeCredentials } from './opencode-credentials.mjs';
import { RetainNoteApi } from '../api.mjs';
import { openCodeProviderRoutes } from '../routes/conversations.mjs';

const PASSWORD = /^[A-Fa-f0-9]{64}$/u;
const SECRET = 'sk-opencode-secret-must-not-leak';

class FakeChild extends EventEmitter {
	constructor({ ignoreStdin = false } = {}) {
		super();
		this.ignoreStdin = ignoreStdin;
		this.stdout = new PassThrough();
		this.stderr = new PassThrough();
		this.exitCode = null;
		this.signalCode = null;
		this.stdin = new Writable({
			write(_chunk, _encoding, callback) { callback(); },
			final: (callback) => {
				callback();
				if (!this.ignoreStdin) queueMicrotask(() => this.exit(0, null));
			},
		});
	}

	kill(signal) {
		this.exit(null, signal);
		return true;
	}

	exit(code, signal) {
		if (this.exitCode !== null || this.signalCode !== null) return;
		this.exitCode = code;
		this.signalCode = signal;
		this.emit('exit', code, signal);
	}
}

function providerPayload() {
	return {
		data: [{
			id: 'openai',
			name: 'OpenAI',
			methods: [{ type: 'key', label: 'API key' }, { type: 'oauth', label: 'Sign in' }],
			connections: [{
				type: 'credential', id: 'credential-1', label: 'OpenAI', method: 'key', active: true,
				status: { type: 'connected', message: SECRET },
				value: { type: 'key', key: SECRET },
				key: SECRET,
			}],
		}],
	};
}

test('lists OpenCode integrations through an authenticated loopback helper and returns only safe metadata', async (t) => {
	const child = new FakeChild();
	let launch;
	let request;
	const credentials = new OpenCodeCredentials({
		command: 'opencode-test',
		env: { PATH: '/test/bin', OPENCODE_CONFIG_DIR: '/test/config' },
		spawnImpl: (command, args, options) => {
			launch = { command, args, options };
			queueMicrotask(() => child.stdout.write('{"url":"http://127.0.0.1:43219"}\n'));
			return child;
		},
		fetchImpl: async (url, options) => {
			request = { url: String(url), options };
			return Response.json(providerPayload());
		},
	});

	const providers = await credentials.list();
	assert.deepEqual(launch.args, ['serve', '--stdio', '--port', '0']);
	assert.equal(launch.command, 'opencode-test');
	assert.equal(launch.options.stdio.join(','), 'pipe,pipe,pipe');
	assert.equal(launch.options.env.OPENCODE_CONFIG_DIR, '/test/config');
	assert.match(launch.options.env.OPENCODE_PASSWORD, PASSWORD);
	assert.equal(request.url, 'http://127.0.0.1:43219/api/integration');
	assert.equal(request.options.redirect, 'error');
	assert.equal(request.options.headers.Authorization, `Basic ${Buffer.from(`opencode:${launch.options.env.OPENCODE_PASSWORD}`).toString('base64')}`);
	assert.deepEqual(providers, [{
		id: 'openai',
		name: 'OpenAI',
		methods: [{ type: 'key', label: 'API key' }, { type: 'oauth', label: 'Sign in' }],
		connections: [{ type: 'credential', method: 'key', status: 'connected', active: true }],
	}]);
	assert.equal(JSON.stringify(providers).includes(SECRET), false);
	assert.equal(child.exitCode, 0);
});

test('rejects a non-loopback server URL and never reveals child output', async () => {
	const child = new FakeChild();
	const credentials = new OpenCodeCredentials({
		spawnImpl: () => {
			queueMicrotask(() => child.stdout.write(`{"url":"http://attacker.invalid/?key=${SECRET}"}\n`));
			return child;
		},
		fetchImpl: async () => assert.fail('must not fetch a non-loopback URL'),
	});
	await assert.rejects(credentials.list(), (error) => {
		assert.equal(error.statusCode, 503);
		assert.doesNotMatch(error.message, /attacker|secret/u);
		return true;
	});
	assert.equal(child.exitCode, 0);
});

test('provider checks use the program resolved at the time of the request', async () => {
	const program = { ensure: async () => ({ program: 'managed-opencode' }) };
	const calls = [];
	const credentials = new OpenCodeCredentials({
		program,
		spawnImpl(command) {
			calls.push(command);
			const child = new FakeChild();
			queueMicrotask(() => child.stdout.write('{"url":"http://127.0.0.1:43219"}\n'));
			return child;
		},
		fetchImpl: async () => Response.json(providerPayload()),
	});
	await credentials.list();
	assert.deepEqual(calls, ['managed-opencode']);
});

test('bounds OpenCode responses and hides error bodies which might contain credentials', async () => {
	const child = new FakeChild();
	const credentials = new OpenCodeCredentials({
		spawnImpl: () => {
			queueMicrotask(() => child.stdout.write('{"url":"http://[::1]:43220"}\n'));
			return child;
		},
		fetchImpl: async () => new Response(SECRET, { status: 500 }),
	});
	await assert.rejects(credentials.list(), (error) => {
		assert.equal(error.statusCode, 502);
		assert.doesNotMatch(error.message, /sk-opencode/u);
		return true;
	});
	assert.equal(child.exitCode, 0);
});

test('OpenCode provider route is local-only and returns injected metadata', async (t) => {
	const api = new RetainNoteApi();
	openCodeProviderRoutes(api, { list: async () => [{ id: 'openai', name: 'OpenAI', methods: [], connections: [] }] });
	const server = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	const url = `http://127.0.0.1:${server.address().port}/api/retainnote/opencode/providers`;
	const local = await fetch(url);
	assert.equal(local.status, 200);
	assert.deepEqual(await local.json(), { providers: [{ id: 'openai', name: 'OpenAI', methods: [], connections: [] }] });
	const remote = await fetch(url, { headers: { 'x-retainnote-remote': '1' } });
	assert.equal(remote.status, 403);
});

test('removes its temporary directory and escalates shutdown when the helper ignores stdin close', async (t) => {
	const tempRoot = await mkdtemp(join(tmpdir(), 'retainnote-opencode-test-'));
	t.after(() => import('node:fs/promises').then(({ rm }) => rm(tempRoot, { recursive: true, force: true })));
	const child = new FakeChild({ ignoreStdin: true });
	const credentials = new OpenCodeCredentials({
		tempRoot,
		shutdownTimeoutMs: 5,
		terminateTimeoutMs: 5,
		spawnImpl: () => {
			queueMicrotask(() => child.stdout.write('{"url":"http://127.0.0.1:43221"}\n'));
			return child;
		},
		fetchImpl: async () => Response.json(providerPayload()),
	});
	await credentials.list();
	assert.equal(child.signalCode, 'SIGTERM');
	assert.deepEqual(await readdir(tempRoot), []);
});
