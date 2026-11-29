import assert from 'node:assert/strict';
import test from 'node:test';

import { preflightAgent } from '../acp-preflight.mjs';

test('reports a missing agent executable without blocking the normal launch path', async () => {
	const issues = await preflightAgent(['/missing/retainnote-acp-fixture'], { PATH: '' });
	assert.deepEqual(issues, [{ kind: 'agent-missing', command: '/missing/retainnote-acp-fixture' }]);
});

test('checks only runtimes with trusted requirements and reports a version below the declared floor', async () => {
	const calls = [];
	const issues = await preflightAgent(['agent-acp'], { PATH: '/fixture/bin' }, { nodeRequired: '22.12.0' }, {
		resolve: async (command) => ({ 'agent-acp': '/fixture/bin/agent-acp', node: '/fixture/bin/node' })[command] ?? null,
		runVersion: async (executable, args, options) => {
			calls.push({ executable, args, options });
			return { stdout: 'v20.19.1\n', stderr: '' };
		},
	});
	assert.deepEqual(issues, [{ kind: 'runtime-too-old', runtime: 'node', required: '22.12.0', actual: '20.19.1' }]);
	assert.deepEqual(calls.map(({ executable, args }) => [executable, args]), [['/fixture/bin/node', ['--version']]]);
	assert.ok(calls[0].options.timeout <= 2000);
	assert.ok(calls[0].options.maxBuffer <= 4096);
});

test('a sufficient runtime passes and an unparseable runtime version remains non-blocking', async () => {
	const sufficient = await preflightAgent(['agent-acp'], { PATH: '/fixture/bin' }, { uvRequired: '0.5.0' }, {
		resolve: async (command) => ({ 'agent-acp': '/fixture/bin/agent-acp', uv: '/fixture/bin/uv' })[command] ?? null,
		runVersion: async () => ({ stdout: 'uv 0.6.2\n', stderr: '' }),
	});
	assert.deepEqual(sufficient, []);

	const unknown = await preflightAgent(['agent-acp'], { PATH: '/fixture/bin' }, { uvRequired: '0.5.0' }, {
		resolve: async () => '/fixture/bin/program',
		runVersion: async () => ({ stdout: 'development build', stderr: '' }),
	});
	assert.deepEqual(unknown, []);
});

test('does not interpret prerelease or non-semver requirement strings as runtime floors', async () => {
	const runVersion = async () => ({ stdout: 'v20.0.0\n', stderr: '' });
	const resolve = async () => '/fixture/bin/program';
	assert.deepEqual(await preflightAgent(['agent'], {}, { nodeRequired: '20.0.0-beta.1' }, { resolve, runVersion }), []);
	assert.deepEqual(await preflightAgent(['agent'], {}, { nodeRequired: 'latest' }, { resolve, runVersion }), []);
});

test('does not execute an agent command or interpolate its arguments into a shell', async () => {
	const ran = [];
	const argv = ['agent-acp', '$(touch /tmp/retainnote-preflight-must-not-run)'];
	const issues = await preflightAgent(argv, { PATH: '/fixture/bin' }, { nodeRequired: '1.0.0' }, {
		resolve: async (command) => ({ 'agent-acp': '/fixture/bin/agent-acp', node: '/fixture/bin/node' })[command] ?? null,
		runVersion: async (executable, args, options) => {
			ran.push([executable, args, options.shell]);
			return { stdout: 'v22.0.0\n', stderr: '' };
		},
	});
	assert.deepEqual(issues, []);
	assert.deepEqual(ran, [['/fixture/bin/node', ['--version'], undefined]]);
});

test('runtime requirements do not block when their runtime cannot be resolved', async () => {
	const issues = await preflightAgent(['agent-acp'], { PATH: '/fixture/bin' }, { uvRequired: '0.5.0' }, {
		resolve: async (command) => command === 'agent-acp' ? '/fixture/bin/agent-acp' : null,
	});
	assert.deepEqual(issues, [{ kind: 'runtime-missing', runtime: 'uv', required: '0.5.0' }]);
});
