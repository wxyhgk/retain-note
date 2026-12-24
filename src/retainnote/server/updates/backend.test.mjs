import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';

import { buildModule } from '../../../../tools/hot-update/build.mjs';
import { JobRuns } from '../../../../plugins/job/server/job-runs.mjs';
import { xtb } from '../../../../plugins/xtb/program.mjs';
import { crest } from '../../../../plugins/crest/program.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createUpdateBackend } from './backend.mjs';

function fixture(t, aiProcess) {
	const capabilities = new CapabilityRegistry();
	const runtime = { tasks: { list: () => [{ id: 'active', result: 2, kind: 'test', slug: 'page', state: 'done', started: 1, ended: 2, logSize: 0 }] } };
	const backend = createUpdateBackend({ capabilities, runtime, aiProcess });
	t.after(() => backend.dispose());
	return { capabilities, backend };
}

test('a capability swap keeps the previous call alive, rejects a broken release and drains even on rollback', async (t) => {
	const key = Symbol.for('retainnote.test.backend');
	const gate = Promise.withResolvers();
	t.after(() => gate.resolve());
	const { capabilities, backend } = fixture(t);
	globalThis[key] = { gate, retired: [] };
	t.after(() => { delete globalThis[key]; });
	const source = (number) => `
		const probe = globalThis[Symbol.for('retainnote.test.backend')];
		let initialized = false;
		export function apply(ctx) {
			if (initialized) throw Error('plugin reused after disposal');
			initialized = true;
			ctx.effect(() => () => probe.retired.push(${number}));
		}
		export const capabilityPackages = [{
			id: 'live', version: 1,
			operations: {
				check: {
					access: 'read', description: 'test call', inputSchema: { type: 'object' },
					async execute({ wait }) { if (wait) await probe.gate.promise; return ${number}; }
				}
			}
		}];`;
	await backend.apply('server-plugin', 1, source(1));
	const old = capabilities.invoke('live.check', { wait: true });
	await backend.apply('server-plugin', 2, source(2));
	assert.equal(await capabilities.invoke('live.check'), 2);
	assert.deepEqual(globalThis[key].retired, []);
	gate.resolve();
	assert.equal(await old, 1);
	await tick();
	assert.deepEqual(globalThis[key].retired, [1]);
	await assert.rejects(backend.apply('server-plugin', 3, source(3).replace("access: 'read'", "access: 'bad'")));
	assert.equal(await capabilities.invoke('live.check'), 2);
	assert.deepEqual(globalThis[key].retired, [1, 3]);
	await backend.apply('server-plugin', 1, source(1));
	assert.equal(await capabilities.invoke('live.check'), 1);
	await backend.apply('server-plugin', 0, null);
	await assert.rejects(capabilities.invoke('live.check'), { code: 'unavailable' });
	await backend.dispose();
	assert.deepEqual(globalThis[key].retired, [1, 3, 2, 1]);
});

test('runtime-status uses live task services and upgrades independently of a blocked Agent', async (t) => {
	const gate = Promise.withResolvers();
	t.after(() => gate.resolve());
	const { capabilities, backend } = fixture(t, { replace: () => gate.promise });
	const switchAi = backend.apply('agent-host', 1, 'waiting');
	const status = () => capabilities.readControl('/tasks/background');
	assert.equal((await status())[0].hasResult, true);
	const code = await buildModule('server-runtime');
	await backend.apply('server-runtime', 1, code);
	assert.equal((await status())[0].hasResult, true);
	await backend.apply('server-runtime', 2, code.replace('hasResult:', 'updated:'));
	assert.equal((await status())[0].updated, true);
	await assert.rejects(backend.apply('server-runtime', 3, 'export const bad = true'));
	assert.equal((await status())[0].updated, true);
	await backend.apply('server-runtime', 0, null);
	assert.equal((await status())[0].hasResult, true);
	gate.resolve();
	await switchAi;
});

test('the computation implementation stays attached to its run after a new one takes over', async (t) => {
	const { backend } = fixture(t);
	const article = await mkdtemp(join(tmpdir(), 'hot-job-'));
	const gate = Promise.withResolvers();
	const ended = [];
	const runs = new JobRuns({
		articleFolder: () => article, inside: join, writeText: writeFile,
	}, {
		programs: { get: () => backend.program(xtb), list: () => [xtb] },
		hosts: { get: async () => ({ name: 'local', label: 'local', workdir: '/test', threads: 2 }) },
		shellFor: () => ({ async push() { await gate.promise; throw new Error('offline'); } }),
		ended: (_slug, record, _folder, program) => ended.push([record.id, program.label]),
		stateFile: join(article, 'runs.json'),
	});
	t.after(async () => {
		gate.resolve();
		await runs.settled();
		runs.close();
		await rm(article, { recursive: true, force: true, maxRetries: 5 });
	});
	const run = (id) => runs.start('sample', { id, program: 'xtb', body: '1\n\nH 0 0 0\n' });
	const before = await run('first');
	const source = await buildModule('compute-xtb');
	await backend.apply('compute-xtb', 1, source.replace('label:"xtb"', 'label:"new"').replaceAll('--parallel', '--updated'));
	await backend.apply('compute-crest', 1, await buildModule('compute-crest'));
	assert.notEqual(backend.program(crest), crest);
	assert.equal(backend.program(null), null);
	await assert.rejects(backend.apply('compute-xtb', 2, 'export const xtb = {};'));
	const after = await run('second');
	assert.match(before.command, /--parallel/);
	assert.match(after.command, /--updated/);
	await backend.apply('compute-xtb', 0, null);
	assert.equal(backend.program(xtb), xtb);
	gate.resolve();
	await runs.settled();
	assert.deepEqual(ended.sort(), [['first', 'xtb'], ['second', 'new']]);
});

test('a non-dedicated AI stays running and unknown modules are never imported', async (t) => {
	const { backend } = fixture(t);
	await assert.rejects(backend.apply('agent-host', 1, 'test'), /dedicated/);
	await assert.rejects(backend.apply('unknown', 1, 'throw new Error("evaluated")'), /Unknown/);
	await assert.rejects(backend.apply('server-runtime', 0, 'test'), /Invalid/);
	await backend.dispose();
	await assert.rejects(backend.apply('server-runtime', 1, 'test'), /closed/);
});
