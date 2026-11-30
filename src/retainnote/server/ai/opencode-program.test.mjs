import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { OpenCodeProgram } from './opencode-program.mjs';

// Which OpenCode the AI panel's is (opencode-program.mjs): its installer's, else the PATH's; none, none.

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'opencode-program-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}
async function program(path) {
	await writeFile(path, '#!/bin/sh\necho "opencode v2.0.16"\n');
	await chmod(path, 0o755);
}

test('its installer’s first (~/.opencode/bin), then the PATH’s; its version asked once; told to the launcher', async (t) => {
	const root = await folder(t);
	const home = join(root, 'home');
	const onPath = join(root, 'path');
	await mkdir(join(home, '.opencode', 'bin'), { recursive: true });
	await mkdir(onPath, { recursive: true });
	await program(join(onPath, 'opencode'));
	const none = new OpenCodeProgram({ env: { PATH: '' }, home });
	assert.equal(none.find(), null);
	assert.deepEqual(none.acpEnv(), {});

	const viaPath = new OpenCodeProgram({ env: { PATH: onPath }, home });
	assert.deepEqual(viaPath.find(), { source: 'path', program: join(onPath, 'opencode') });

	await program(join(home, '.opencode', 'bin', 'opencode'));
	let asked = 0;
	const run = (file, args, options, done) => {
		asked += 1;
		done(null, 'opencode v2.0.16\n');
	};
	const installed = new OpenCodeProgram({ env: { PATH: onPath }, home, run });
	assert.deepEqual(installed.find(), { source: 'installer', program: join(home, '.opencode', 'bin', 'opencode') });
	assert.deepEqual(await installed.status(), { installed: true, source: 'installer', version: '2.0.16', site: 'https://opencode.ai' });
	await installed.status();
	assert.equal(asked, 1);
	assert.deepEqual(installed.acpEnv(), { RETAINNOTE_OPENCODE_COMMAND: JSON.stringify([join(home, '.opencode', 'bin', 'opencode')]) });
});

test('the tests’ stand-in, and none when it is set empty (a machine without OpenCode), whatever this one has', async (t) => {
	const root = await folder(t);
	const home = join(root, 'home');
	await mkdir(join(home, '.opencode', 'bin'), { recursive: true });
	await program(join(home, '.opencode', 'bin', 'opencode'));
	assert.deepEqual(new OpenCodeProgram({ env: { RETAINNOTE_OPENCODE_PROGRAM: '/fake/opencode' }, home }).find(), { source: 'test', program: '/fake/opencode' });
	assert.equal(new OpenCodeProgram({ env: { RETAINNOTE_OPENCODE_PROGRAM: '' }, home }).find(), null);
});
