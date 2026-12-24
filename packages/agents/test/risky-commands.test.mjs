import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { noPushEnv, riskOf } from '../risky-commands.mjs';

const cwd = '/notes/blog';

test('a push is refused, however it is written', () => {
	for (const command of ['git push', 'git push origin main', 'cd .. && git -C apps/x push --force', 'echo hi; /usr/bin/git push', 'GIT_TRACE=1 git push']) {
		assert.equal(riskOf(command, cwd)?.refuse, true, command);
	}
	assert.equal(riskOf('git commit -m "push it"', cwd), null);
	assert.equal(riskOf('git log --oneline | grep push', cwd), null);
});

test('what loses work or stops the RetainNote is asked about; the everyday is not', () => {
	const asked = ['rm -rf old', 'rm -r ../apps/scf-opt', 'git reset --hard HEAD~1', 'git clean -fd', 'git checkout -- .', 'git restore .', 'git stash drop', 'pkill -f node', 'kill 4321', 'npm run dev', 'nohup npm run dev --port 4311 &', 'npx astro dev', 'node src/retainnote/serve.mjs', 'npm run retainnote:serve'];
	for (const command of asked) assert.equal(riskOf(command, cwd)?.refuse, false, command);
	const left = ['rm old.png', 'rm -f a.tmp', `rm -rf "${join(tmpdir(), 'x')}"`, 'git reset --soft HEAD~1', 'git status', 'git checkout -b x', 'npm run build', 'ls -la', 'grep -rn kill src', 'echo "rm -rf /"'];
	for (const command of ['rm -rf /tmp/retainnote-x', 'rm -rf "$TMPDIR/shots"']) {
		if (process.platform === 'win32') assert.equal(riskOf(command, cwd)?.refuse, false, command);
		else left.push(command);
	}
	const working = join(tmpdir(), 'project', 'notes');
	for (const folder of [tmpdir(), working, join(working, 'nested'), join(working, '..')]) {
		assert.equal(riskOf(`rm -rf "${folder}"`, working)?.refuse, false);
	}
	for (const command of left) assert.equal(riskOf(command, cwd), null, command);
	// The temporary folders themselves are not.
	assert.equal(riskOf('rm -rf /tmp', cwd)?.refuse, false);
});

test('in an AI’s environment git pushes nowhere, and still fetches; to the host’s helper, saying why, when given', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'retainnote-no-push-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const git = (args, options = {}) => execFileSync('git', args, { cwd: join(root, 'work'), stdio: 'pipe', encoding: 'utf8', ...options });
	execFileSync('git', ['init', '-q', '--bare', join(root, 'remote.git')]);
	execFileSync('git', ['init', '-q', join(root, 'work')]);
	git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x']);
	git(['remote', 'add', 'origin', join(root, 'remote.git')]);
	// No helper given, none there: git refuses all the same.
	assert.throws(() => git(['push', 'origin', 'HEAD:main'], { env: { ...process.env, ...noPushEnv() } }), (error) => /ai-may-not-push/u.test(String(error.stderr)));
	// The host's helper, on the PATH: it says why.
	mkdirSync(join(root, 'bin'));
	writeFileSync(join(root, 'bin', 'git-remote-host-says-no'), '#!/bin/sh\necho "the host says no" >&2\nexit 1\n', { mode: 0o755 });
	const env = { ...process.env, ...noPushEnv(process.env, { helper: 'host-says-no' }), PATH: [join(root, 'bin'), process.env.PATH].join(delimiter) };
	assert.throws(() => git(['push', 'origin', 'HEAD:main'], { env }), (error) => /the host says no/u.test(String(error.stderr)));
	git(['fetch', 'origin'], { env });
	// Its own settings (GIT_CONFIG_COUNT) kept.
	assert.equal(noPushEnv({ GIT_CONFIG_COUNT: '2' }, { helper: 'host-says-no' }).GIT_CONFIG_KEY_2, 'url.host-says-no::.pushInsteadOf');
	git(['push', '-q', 'origin', 'HEAD:main']);
});
