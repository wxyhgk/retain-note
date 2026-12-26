import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { spawn } from 'node:child_process';

import { readAgentHostFile, running } from '../agent-host-file.mjs';
import { rpcClient } from '../rpc.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { agentProcess } from './launcher.mjs';

// Without the slash at its end, as the AI's process has it: the code's version is of the paths under it.
const projectRoot = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));

/** A main side of its own: only what keeps the AI's process (launcher.mjs), on a port the system gives. */
async function mainSide(t, privateRoot, warn = () => {}) {
	let url = null;
	let launcher = null;
	const capabilities = new CapabilityRegistry({ approve: (request) => launcher.aiSide.approveCapability(request) });
	const server = createServer((request, response) => {
		void launcher.handle(request, response).then((handled) => {
			if (!handled) {
				response.writeHead(404);
				response.end();
			}
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	url = `http://127.0.0.1:${server.address().port}/`;
	launcher = agentProcess({
		projectRoot,
		privateRoot,
		testing: true,
		mainUrl: () => url,
		main: { capabilities, articles: { list: async () => [], read: async () => null, readMacros: async () => ({ macros: {} }) }, repositories: { list: async () => [] }, toReview: null },
		warn,
	});
	await launcher.start();
	const close = () => {
		server.closeAllConnections();
		server.close();
	};
	t.after(close);
	return { url, launcher, capabilities, close };
}

/** `method path` of the main side, its JSON answer. */
function ask(url, method, path, body) {
	return new Promise((resolve, reject) => {
		const text = body === undefined ? '' : JSON.stringify(body);
		const request = httpRequest(new URL(path, url), { method, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) } }, (response) => {
			let answer = '';
			response.setEncoding('utf8');
			response.on('data', (chunk) => { answer += chunk; });
			response.on('end', () => resolve({ status: response.statusCode, json: answer ? JSON.parse(answer) : null }));
		});
		request.on('error', reject);
		request.end(text);
	});
}

/** A conversation's events through the main side, till `until(event)` (all of them given back), or `ms`. */
function follow(url, id, until, ms = 30_000) {
	return new Promise((resolve, reject) => {
		const seen = [];
		const request = httpRequest(new URL(`/api/retainnote/conversations/${id}/events`, url), (response) => {
			let text = '';
			response.setEncoding('utf8');
			response.on('data', (chunk) => {
				text += chunk;
				let at;
				while ((at = text.indexOf('\n\n')) >= 0) {
					const data = /^data: (.*)$/mu.exec(text.slice(0, at))?.[1];
					text = text.slice(at + 2);
					if (!data) continue;
					const event = JSON.parse(data);
					seen.push(event);
					if (until(event, seen)) {
						clearTimeout(timer);
						request.destroy();
						resolve(seen);
					}
				}
			});
		});
		const timer = setTimeout(() => {
			request.destroy();
			reject(new Error(`not seen in ${ms} ms: ${JSON.stringify(seen.map((event) => event.type))}`));
		}, ms);
		request.on('error', (error) => error.code !== 'ECONNRESET' && reject(error));
		request.end();
	});
}

const answered = (event) => (event.type === 'item' || event.type === 'put') && event.item?.kind === 'message' && event.item.text?.includes('这是很长的一段回答');
const said = (seen) => seen.some(answered) || seen.some((event) => event.type === 'all' && event.items?.some((item) => item.kind === 'message' && item.text?.includes('这是很长的一段回答')));

test('the main side started again while an AI answers: the answer goes on, and the main side started again goes on with it', { timeout: 120_000 }, async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-process-')));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
	const blog = join(root, 'blog');
	await mkdir(blog);
	// As a browser test's server has it: its own notes, the agents' stand-ins (tests/e2e/fake-agents).
	const kept = { ...process.env };
	t.after(() => {
		process.env = kept;
	});
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = join(root, 'notes');
	process.env.RETAINNOTE_DRIVE_DIR = join(root, 'drive');
	process.env.RETAINNOTE_TERMINAL_AGENT_DIR = join(projectRoot, 'tests/e2e/fake-agents');
	process.env.RETAINNOTE_AGENTS_ON = 'claude';
	process.env.RETAINNOTE_SESSIONS_HOME = join(root, 'sessions-home');

	const first = await mainSide(t, blog);
	const ai = first.launcher.where();
	assert.ok(ai && running(ai.pid));
	t.after(() => {
		if (running(ai.pid)) process.kill(ai.pid, 'SIGTERM');
	});
	// Its own capabilities, in the main side's registry.
	for (let tries = 0; tries < 200 && first.capabilities.packages().length < 3; tries += 1) await new Promise((done) => setTimeout(done, 50));
	assert.deepEqual(first.capabilities.packages().map(({ id }) => id).sort(), ['acp-agents', 'files', 'settings']);
	// Run where it was registered, its control's mapping too: a setting read from the main side's registry.
	assert.equal(await first.capabilities.readControl('/settings/theme', { readOnly: true }, { readOnly: true }), 'system');
	assert.ok((await first.capabilities.listControls('/settings')).some(({ path }) => path === '/settings/theme'));
	// Its event loop, as it measures it (loop-delay.mjs), asked for the runtime status.
	const measured = await first.launcher.loop();
	assert.equal(measured.name, 'ai');
	assert.equal(measured.pid, ai.pid);

	const started = await ask(first.url, 'POST', '/api/retainnote/conversations', { agent: 'claude' });
	assert.equal(started.status, 201, JSON.stringify(started.json));
	const { id } = started.json;
	const thinking = follow(first.url, id, (event) => event.type === 'item' && event.item?.kind === 'thought');
	assert.equal((await ask(first.url, 'POST', `/api/retainnote/conversations/${id}/prompt`, { text: '慢慢想' })).status, 202);
	await thinking;
	// Even a valid update must wait for this answer and keep its PID.
	await assert.rejects(first.launcher.replace(1, 'export const api = 1;'), { code: 'UPDATE_BUSY' });
	assert.equal(first.launcher.where()?.pid, ai.pid);

	// Started again while the AI is at work (thinking, before it answers).
	first.launcher.stop({ withAi: false });
	first.close();
	const second = await mainSide(t, blog);
	assert.equal(second.launcher.where()?.pid, ai.pid, 'the AI’s process gone on with, not another');
	// Its capabilities registered again with the main side that knew none of them.
	for (let tries = 0; tries < 200 && second.capabilities.packages().length < 3; tries += 1) await new Promise((done) => setTimeout(done, 50));
	assert.deepEqual(second.capabilities.packages().map(({ id: package_ }) => package_).sort(), ['acp-agents', 'files', 'settings']);

	// The answer came, the turn over, never cut off.
	const seen = await follow(second.url, id, (event, all) => said(all) && ((event.type === 'session' && event.session?.state === 'idle') || (event.type === 'all' && event.session?.state === 'idle')));
	assert.ok(said(seen));
	assert.ok(!seen.some((event) => event.type === 'item' && event.item?.kind === 'notice' && /重启|cut off|中断/u.test(event.item.title ?? '')), 'no notice of being cut off');

	// The main side's going (a browser test's): the AI's process goes with it.
	second.launcher.stop({ withAi: true });
	for (let tries = 0; tries < 100 && running(ai.pid); tries += 1) await new Promise((done) => setTimeout(done, 100));
	assert.equal(running(ai.pid), false);
});

test('another server has the AI of these notes: said so, and taken over once that server is gone', { timeout: 120_000 }, async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-process-')));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
	const blog = join(root, 'blog');
	await mkdir(blog);
	const kept = { ...process.env };
	t.after(() => {
		process.env = kept;
	});
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = join(root, 'notes');
	process.env.RETAINNOTE_DRIVE_DIR = join(root, 'drive');
	process.env.RETAINNOTE_TERMINAL_AGENT_DIR = join(projectRoot, 'tests/e2e/fake-agents');
	process.env.RETAINNOTE_AGENTS_ON = 'claude';
	process.env.RETAINNOTE_SESSIONS_HOME = join(root, 'sessions-home');

	const first = await mainSide(t, blog);
	const ai = first.launcher.where();
	// Both main sides are of this process here: the other server is a process of its own, said to have the AI.
	const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
	t.after(() => {
		other.kill();
		if (running(ai.pid)) process.kill(ai.pid, 'SIGTERM');
	});
	first.launcher.stop({ withAi: false });
	// It keeps who said so, then cannot register its capabilities there: nobody answers for that server here.
	await rpcClient(() => readAgentHostFile(blog)).call('hello', { url: first.url, token: 'other', pid: other.pid, quitFile: join(root, 'other.quit') }).catch(() => {});

	const warned = [];
	const second = await mainSide(t, blog, (message) => warned.push(message));
	t.after(() => second.launcher.stop({ withAi: true }));
	const asked = () => ask(second.url, 'GET', '/api/retainnote/agents');
	const refused = await asked();
	assert.equal(refused.status, 503);
	assert.equal(refused.json.code, 'ai-taken');
	assert.equal(second.launcher.where(), null);
	// Looked at again while the other runs: left to it, and not said over and over.
	await new Promise((done) => setTimeout(done, 7000));
	assert.equal((await asked()).json.code, 'ai-taken');
	assert.equal(warned.filter((message) => message.includes('不带 AI')).length, 1);

	other.kill();
	let status = 0;
	for (let tries = 0; tries < 60 && status !== 200; tries += 1) {
		await new Promise((done) => setTimeout(done, 250));
		status = (await asked()).status;
	}
	assert.equal(status, 200);
	assert.equal(second.launcher.where()?.pid, ai.pid, 'the same code: the AI there gone on with');
});

test('a production AI bundle survives a slow cold start, confirms ownership and rolls back on a crash', { timeout: 180_000 }, async (t) => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-replace-')));
	let owner;
	t.after(async () => {
		const active = owner?.where()?.pid;
		owner?.stop({ withAi: true });
		for (let tries = 0; tries < 100 && active && running(active); tries++) await new Promise((done) => setTimeout(done, 50));
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	});
	const blog = join(root, 'blog');
	await mkdir(blog);
	const kept = { ...process.env };
	t.after(() => { process.env = kept; });
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = join(root, 'notes');
	process.env.RETAINNOTE_DRIVE_DIR = join(root, 'drive');
	process.env.RETAINNOTE_TERMINAL_AGENT_DIR = join(projectRoot, 'tests/e2e/fake-agents');
	process.env.RETAINNOTE_AGENTS_ON = 'claude';
	process.env.RETAINNOTE_SESSIONS_HOME = join(root, 'sessions-home');

	const warnings = [];
	const { launcher, url } = await mainSide(t, blog, (message) => warnings.push(message));
	owner = launcher;
	const original = launcher.where();
	assert.ok(original);
	await assert.rejects(launcher.replace(1, 'syntax error'), /Invalid agent bundle/);
	assert.equal(launcher.where().pid, original.pid);
	const { buildModule } = await import('../../../../tools/hot-update/build.mjs');
	// A cold Windows launch used to be rolled back at 15s, even with a healthy
	// child. Stall the production bundle, before publishing its PID.
	const program = 'await new Promise(done => setTimeout(done, 16_000));\n' + await buildModule('agent-host');
	const started = await ask(url, 'POST', '/api/retainnote/conversations', { agent: 'claude' });
	assert.equal(started.status, 201);
	const id = started.json.id;
	const done = follow(url, id, (event, all) => said(all) && ['session', 'all'].includes(event.type) && event.session?.state === 'idle');
	assert.equal((await ask(url, 'POST', `/api/retainnote/conversations/${id}/prompt`, { text: '慢慢想' })).status, 202);
	await done;
	for (let attempt = 0; ; attempt++) {
		try {
			await launcher.replace(2, program);
			break;
		} catch (error) {
			if (error.code !== 'UPDATE_BUSY' || attempt >= 50) throw error;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
	const installed = launcher.where();
	assert.match(installed.version, /^hot-2-/);
	assert.equal(running(original.pid), false);
	assert.equal((await launcher.loop()).pid, installed.pid);
	const transcript = await ask(url, 'GET', `/api/retainnote/conversations/${id}/items`);
	assert.equal(transcript.status, 200);
	assert.ok(said([{ type: 'all', items: transcript.json.items }]));
	await launcher.replace(2, program);
	assert.equal(launcher.where().pid, installed.pid);
	await assert.rejects(launcher.replace(3, 'throw new Error("failed bootstrap");'), /failed to start/);
	assert.ok(warnings.some(message => /update, pid \d+, \d+ms, exit 1/u.test(message)), warnings.join('\n'));
	assert.equal(launcher.where().version, installed.version);
	assert.equal(running(installed.pid), false);
	assert.equal((await ask(url, 'GET', `/api/retainnote/conversations/${id}/summary`)).json.id, id);
	await launcher.replace(0, null);
	assert.equal(launcher.where().version, original.version);
	assert.equal((await launcher.loop()).pid, launcher.where().pid);
});
