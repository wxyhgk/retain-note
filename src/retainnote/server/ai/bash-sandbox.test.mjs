import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SandboxManager } from '@anthropic-ai/sandbox-runtime';
import { sandboxedBash } from './bash-sandbox.mjs';

test('[SHELL-01] Pi bash can write its workspace while protected files and local network access are denied', async (t) => {
	if (!['darwin', 'linux'].includes(process.platform)) return t.skip('Requires macOS or Linux');
	const { errors } = await SandboxManager.checkDependenciesAsync();
	if (errors.length) return t.skip(errors.join(', '));
	const root = await mkdtemp(join(tmpdir(), 'retainnote-shell-test-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	t.after(() => SandboxManager.reset());
	const work = join(root, 'work');
	await mkdir(work);
	await writeFile(join(root, 'outside'), 'outside');
	await writeFile(join(work, 'private'), 'fixture-secret');
	let requests = 0;
	const host = createServer((_request, response) => { requests++; response.end('fixture'); });
	await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
	t.after(() => host.close());
	const bash = sandboxedBash({ roots: [work], protectedPaths: [join(work, 'private')] });
	const run = (command) => bash.exec(command, work, { onData() {}, timeout: 10, env: { PATH: process.env.PATH } });
	assert.equal((await run('printf done > result')).exitCode, 0);
	assert.equal(await readFile(join(work, 'result'), 'utf8'), 'done');
	assert.notEqual((await run('printf bad > ../outside')).exitCode, 0);
	assert.notEqual((await run('printf bad > private')).exitCode, 0);
	assert.notEqual((await run('cat private')).exitCode, 0);
	assert.equal(await readFile(join(root, 'outside'), 'utf8'), 'outside');
	assert.equal(await readFile(join(work, 'private'), 'utf8'), 'fixture-secret');
	const url = 'http://127.0.0.1:' + host.address().port;
	assert.notEqual((await run('curl --fail --silent --max-time 3 ' + url)).exitCode, 0);
	assert.equal(requests, 0);
});
