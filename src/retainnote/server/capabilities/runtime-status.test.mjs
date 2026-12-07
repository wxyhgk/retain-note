import assert from 'node:assert/strict';
import test from 'node:test';
import { Tasks } from '@blog/process/tasks.mjs';
import { CapabilityRegistry } from './registry.mjs';
import { createPagesCapability } from './pages.mjs';
import { createRuntimeStatusCapability } from './runtime-status.mjs';

test('[TREE-02] page paths discover the existing read operations', async () => {
	let approved = false;
	let created = 0;
	const registry = new CapabilityRegistry({ approve: () => approved });
	registry.register(createPagesCapability({
		list: () => [{ slug: 'draft', title: 'Draft' }],
		read: () => ({ source: '# Draft' }),
	}, { createPage: ({ title }) => ({ title, revision: ++created }) }));
	const [read] = registry.listControls('/pages/read');
	assert.deepEqual(await registry.invoke(read.id, { slug: 'draft' }), { slug: 'draft', markdown: '# Draft', truncated: false });
	await assert.rejects(registry.invoke(read.id, { slug: 'missing' }), { statusCode: 404 });
	const [create] = registry.listControls('/pages/create-page');
	await assert.rejects(registry.invoke(create.id, { title: 'Test' }), { code: 'denied' });
	assert.equal(created, 0);
	approved = true;
	assert.deepEqual(await registry.invoke(create.id, { title: 'Test' }), { title: 'Test', revision: 1 });
});

test('[TREE-03] task status follows work finishing and keeps private result fields out', async () => {
	const tasks = new Tasks();
	const registry = new CapabilityRegistry();
	const first = Promise.withResolvers();
	const second = Promise.withResolvers();
	registry.register(createRuntimeStatusCapability({
		tasks,
		semantic: { describe: () => ({ configured: false, state: 'off', done: 0, total: 0, available: true, sources: 0, chunks: 0, failed: 0, error: 'private-path' }) },
	}));
	const a = tasks.start({ kind: 'compute', title: 'private command' }, () => first.promise);
	const b = tasks.start({ kind: 'compute', title: 'other' }, () => second.promise);
	const read = () => registry.readControl('/tasks/background');
	const states = async () => (await read()).map(({ id, state, hasResult }) => [id, state, hasResult]);
	assert.deepEqual(await states(), [[b.id, 'running', false], [a.id, 'running', false]]);
	first.resolve({ secret: 'private-result' });
	await first.promise;
	assert.deepEqual(await states(), [[b.id, 'running', false], [a.id, 'done', true]]);
	assert.doesNotMatch(JSON.stringify(await read()), /private/u);
	assert.doesNotMatch(JSON.stringify(await registry.readControl('/settings/vector-index')), /private/u);
	second.resolve();
});

test('each process’s event loop, as it measures it, read at /runtime/event-loop', async () => {
	const registry = new CapabilityRegistry();
	const measured = [{ name: 'main', minutes: [], stalls: [] }, { name: 'ai', minutes: [], stalls: [{ ms: 320, busy: ['POST /rpc/capability.execute'] }] }];
	registry.register(createRuntimeStatusCapability({ tasks: new Tasks(), semantic: { describe: () => ({}) }, loops: async () => measured }));
	assert.deepEqual(await registry.readControl('/runtime/event-loop'), measured);
	assert.ok(registry.listControls('/runtime').some(({ path }) => path === '/runtime/event-loop'));
});
