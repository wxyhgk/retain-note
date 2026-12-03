import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { childPi, subagentsSaid } from './pi-agent.mjs';
import retainnoteGuard from './pi-child-guard.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

test('pi in the RetainNote’s server: pi started again by its extensions is pi-child.mjs, handed the AIs’ environment (no key is in it: services are read from the settings), not whether a session only reads', () => {
	const [argv, handed] = [process.argv[1], process.env.RETAINNOTE_PI_CHILD_ENV];
	try {
		childPi({ ...process.env, RETAINNOTE_PI_SERVICE: 'svc-1', RETAINNOTE_READ_ONLY: '1', RETAINNOTE_NOTES_DIR: '/notes', GIT_CONFIG_COUNT: '9' });
		assert.match(process.argv[1], /pi-child\.mjs$/u);
		const env = JSON.parse(process.env.RETAINNOTE_PI_CHILD_ENV);
		assert.deepEqual(env, { RETAINNOTE_PI_SERVICE: 'svc-1', RETAINNOTE_NOTES_DIR: '/notes', GIT_CONFIG_COUNT: '9' });
	} finally {
		process.argv[1] = argv;
		if (handed === undefined) delete process.env.RETAINNOTE_PI_CHILD_ENV;
		else process.env.RETAINNOTE_PI_CHILD_ENV = handed;
	}
});

test('a subagent runs unrestricted by default; a sandboxed conversation applies the command and article guards', async () => {
	let hook = null;
	retainnoteGuard({ on: (name, listener) => void (name === 'tool_call' && (hook = listener)) });
	const run = (command) => hook({ toolName: 'bash', input: { command } }, { cwd: tmpdir() });
	assert.equal(await run('ls -la'), undefined);
	assert.equal(await hook({ toolName: 'read', input: { path: 'a' } }, {}), undefined);
	assert.equal(await run('git push origin main'), undefined);
	assert.equal(await run('rm -r ~/Documents/notes'), undefined);
	assert.equal(await hook({ toolName: 'write', input: { path: '/notes/blog/hf/index.md' } }, { cwd: tmpdir() }), undefined);

	const previous = process.env.RETAINNOTE_PI_BASH_POLICY;
	process.env.RETAINNOTE_PI_BASH_POLICY = JSON.stringify({ roots: [], protectedPaths: [], privateFiles: [] });
	try {
		hook = null;
		retainnoteGuard({ registerTool() {}, on: (name, listener) => void (name === 'tool_call' && (hook = listener)) });
		assert.equal((await run('git push origin main')).block, true);
		const blocked = await run('rm -r ~/Documents/notes');
		assert.equal(blocked.block, true);
		assert.match(blocked.reason, /子代理不能问作者/u);
		assert.match((await hook({ toolName: 'write', input: { path: '/notes/blog/hf/index.md' } }, { cwd: tmpdir() })).reason, /retainnote create-page/u);
	} finally {
		if (previous === undefined) delete process.env.RETAINNOTE_PI_BASH_POLICY;
		else process.env.RETAINNOTE_PI_BASH_POLICY = previous;
	}
});

test('the RetainNote’s server started with pi’s options is pi, never a second RetainNote', async (t) => {
	const blog = await mkdtemp(join(tmpdir(), 'retainnote-pi-child-'));
	t.after(() => rm(blog, { recursive: true, force: true }));
	const out = await new Promise((done, fail) => {
		execFile(process.execPath, [join(ROOT, 'src/retainnote/serve.mjs'), '--mode', 'json', '--version'], { cwd: blog, env: { ...process.env, RETAINNOTE_BLOG_DIR: blog, PI_OFFLINE: '1' }, timeout: 60_000 }, (error, stdout, stderr) => (error ? fail(new Error(`${error.message}\n${stderr}`)) : done(`${stdout}${stderr}`)));
	});
	assert.match(out, /\d+\.\d+\.\d+/u);
	assert.doesNotMatch(out, /RetainNote: http/u);
});

test('the subagents there are, said to pi by name (its tool names none)', async (t) => {
	const dir = await mkdtemp(join(tmpdir(), 'retainnote-pi-agents-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	assert.equal(subagentsSaid(dir), '');
	await mkdir(join(dir, 'agents'));
	await writeFile(join(dir, 'agents', 'worker.md'), '---\nname: worker\ndescription: General-purpose subagent\n---\nYou work.\n');
	await writeFile(join(dir, 'agents', 'scout.md'), '---\nname: scout\n---\n');
	assert.match(subagentsSaid(dir), /worker（General-purpose subagent）/u);
	assert.match(subagentsSaid(dir), /scout/u);
});
