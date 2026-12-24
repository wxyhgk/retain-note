import assert from 'node:assert/strict';
import test from 'node:test';
import { CapabilityRegistry } from './registry.mjs';

const EMPTY = { type: 'object', properties: {}, additionalProperties: false };
const WITH_VALUE = {
	type: 'object',
	properties: { value: { type: 'string', minLength: 1 } },
	required: ['value'],
	additionalProperties: false,
};
const operation = (execute, fields = {}) => ({ description: 'Read a value', access: 'read', inputSchema: EMPTY, execute, ...fields });
const define = (version, operations) => ({ id: 'example.settings', version, operations });

test('an asynchronous control mapping holds the old plugin and cannot write into a changed registration', async () => {
	const registry = new CapabilityRegistry();
	const gate = Promise.withResolvers();
	const writes = [];
	const definition = (version) => ({
		...define(version, {
			read: operation(() => 'before'),
			edit: operation(({ value }) => writes.push(value), { access: 'write', permission: 'allow', inputSchema: WITH_VALUE }),
		}),
		nodes: { '/example': {
			schema: { type: 'string' }, read: 'read', write: 'edit', select: (value) => value,
			input: async (value) => { await gate.promise; return { value }; },
		} },
	});
	const old = registry.register(definition(1));
	const call = registry.writeControl('/example', 'new');
	registry.register(definition(2));
	let drained = false;
	const done = old.drain().then(() => { drained = true; });
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(drained, false);
	gate.resolve();
	await assert.rejects(call, { code: 'unavailable' });
	await done;
	assert.deepEqual(writes, []);
});

test('registers packages dynamically and swaps handlers without interrupting work', async () => {
	const registry = new CapabilityRegistry();
	const old = Promise.withResolvers();
	const dispose = registry.register(define(1, { read: operation(() => old.promise) }));
	assert.deepEqual(registry.list(), [{ id: 'example.settings.read', packageId: 'example.settings', version: 1, name: 'read', description: 'Read a value', access: 'read', permission: 'allow', inputSchema: EMPTY }]);
	const inFlight = registry.invoke('example.settings.read');

	assert.throws(() => registry.register(define(1, { read: operation(() => 'same') })), /newer version/u);
	assert.throws(() => registry.register(define(2, { read: operation(() => 'invalid', { inputSchema: { type: 'array' } }) })), /must describe an object/u);
	assert.equal(registry.list()[0].version, 1);
	const removeNew = registry.register(define(2, { read: operation(() => 'new') }));
	assert.equal(dispose(), false);
	assert.equal(await registry.invoke('example.settings.read'), 'new');
	assert.equal(removeNew(), true);
	assert.deepEqual(registry.list(), []);
	await assert.rejects(registry.invoke('example.settings.read'), { code: 'unavailable' });
	old.resolve('old');
	assert.equal(await inFlight, 'old');
});

test('validates arguments before confirming, and passes the approved input snapshot to the handler', async () => {
	const approval = Promise.withResolvers();
	const requests = [];
	const registry = new CapabilityRegistry({
		approve: (request) => {
			requests.push(request);
			return approval.promise;
		},
	});
	const inputSchema = structuredClone(WITH_VALUE);
	registry.register(define(1, { write: operation((args, context) => ({ value: args.value, context }), { access: 'write', inputSchema }) }));
	inputSchema.properties.value.minLength = 0;
	for (const input of [{}, { value: '' }, { value: 123 }, { value: 'valid', extra: 'x' }]) {
		await assert.rejects(registry.invoke('example.settings.write', input), { code: 'invalid_input' });
	}
	assert.equal(requests.length, 0);
	const args = { value: 'approved' };
	const context = { conversation: 'one' };
	const pending = registry.invoke('example.settings.write', args, context);
	args.value = 'different';
	assert.throws(() => { requests[0].args.value = 'different'; }, TypeError);
	assert.equal(requests[0].id, 'example.settings.write');
	approval.resolve(true);
	assert.deepEqual(await pending, { value: 'approved', context });
});

test('a package switch hides its tools, preserves grants, and invalidates pending approvals', async () => {
	const id = 'example.settings';
	const approval = Promise.withResolvers();
	const work = Promise.withResolvers();
	const registry = new CapabilityRegistry({ disabled: [id], approve: () => approval.promise, now: () => 100 });
	const dispose = registry.register(define(1, {
		read: operation(() => work.promise, { permission: 'grant' }),
		write: operation(() => assert.fail('The stale approval must not run'), { access: 'write' }),
	}));
	assert.deepEqual(registry.packages(), [{ id, version: 1, enabled: false }]);
	assert.deepEqual(registry.list(), []);
	await assert.rejects(registry.invoke(`${id}.read`), { code: 'unavailable' });
	registry.setEnabled(id, true);
	registry.grant(`${id}.read`, { expiresAt: 200 });
	const running = registry.invoke(`${id}.read`);
	const waiting = registry.invoke(`${id}.write`);
	registry.setEnabled(id, false);
	assert.equal(registry.granted(`${id}.read`), false);
	await assert.rejects(registry.invoke(`${id}.read`), { code: 'unavailable' });
	registry.setEnabled(id, true);
	assert.equal(registry.granted(`${id}.read`), true);
	approval.resolve(true);
	await assert.rejects(waiting, { code: 'unavailable' });
	work.resolve('done');
	assert.equal(await running, 'done');
	assert.equal(dispose(), true);
});

test('[AUTH-02] grants are keyed by operation ID and respect expiry, disable and revoke', async () => {
	let now = 100;
	const registry = new CapabilityRegistry({ now: () => now });
	const pack = define(1, { read: operation(() => 'ok', { permission: 'grant' }), other: operation(() => 'other', { permission: 'grant' }) });
	const dispose = registry.register(pack);
	const id = 'example.settings.read';
	await assert.rejects(registry.invoke(id), { code: 'denied' });
	assert.throws(() => registry.grant(id, { expiresAt: now }), /in the future/u);
	registry.grant(id, { expiresAt: 200 });
	assert.equal(await registry.invoke(id, {}, { channel: 'automation' }), 'ok');
	assert.equal(await registry.invoke(id, {}, { channel: 'panel' }), 'ok');
	await assert.rejects(registry.invoke('example.settings.other'), { code: 'denied' });
	dispose();
	assert.equal(registry.granted(id), false);
	await assert.rejects(registry.invoke(id), { code: 'unavailable' });
	registry.register(pack);
	assert.equal(registry.granted(id), true);
	now = 200;
	await assert.rejects(registry.invoke(id), { code: 'denied' });
	registry.grant(id, { expiresAt: 300 });
	assert.equal(registry.revoke(id), true);
	assert.equal(registry.revoke(id), false);
	await assert.rejects(registry.invoke(id), { code: 'denied' });
	assert.deepEqual(registry.auditLog().filter((event) => event.kind !== 'invoke').map((event) => event.kind), ['grant', 'expire', 'grant', 'revoke']);
});

test('[AUTH-02] confirms every sensitive invocation, denies by default and rechecks after waiting', async () => {
	const definition = (version) => define(version, { write: operation(() => 'ran', { access: 'write' }) });
	const withoutApproval = new CapabilityRegistry();
	withoutApproval.register(definition(1));
	await assert.rejects(withoutApproval.invoke('example.settings.write'), { code: 'denied' });

	let approval = Promise.withResolvers();
	let calls = 0;
	const registry = new CapabilityRegistry({ approve: () => { calls += 1; return approval.promise; } });
	registry.register(definition(1));
	const id = 'example.settings.write';
	const replaced = registry.invoke(id);
	registry.register(definition(2));
	approval.resolve(true);
	await assert.rejects(replaced, { code: 'unavailable' });
	assert.equal(await registry.invoke(id), 'ran');
	approval = Promise.withResolvers();
	const cancelled = new AbortController();
	const pending = registry.invoke(id, {}, { signal: cancelled.signal });
	cancelled.abort();
	approval.resolve(true);
	await assert.rejects(pending, { code: 'aborted' });
	approval = Promise.withResolvers();
	const denied = registry.invoke(id);
	approval.resolve(false);
	await assert.rejects(denied, { code: 'denied' });
	assert.equal(calls, 4);
});

test('enforces read-only mode at invocation and audits without argument or result values', async () => {
	const events = [];
	const registry = new CapabilityRegistry({ audit: async (event) => { events.push(event); throw new Error('sink failed'); } });
	registry.register(define(1, {
		write: operation(() => 'private result', { access: 'write', permission: 'allow', inputSchema: WITH_VALUE }),
		failed: operation(() => { throw new Error('private error'); }),
	}));
	const id = 'example.settings.write';
	await assert.rejects(registry.invoke(id, { value: 'private argument' }, {}, { readOnly: true }), { code: 'denied' });
	assert.equal(await registry.invoke(id, { value: 'private argument' }), 'private result');
	await assert.rejects(registry.invoke('example.settings.failed'), /private error/u);
	assert.deepEqual(events, registry.auditLog());
	assert.deepEqual(events.map((event) => event.outcome), ['denied', 'ok', 'failed']);
	assert.doesNotMatch(JSON.stringify(events), /private/u);
});

test('[AUTH-02] compatible upgrades retain a grant and scope or owner changes revoke it', async () => {
	const registry = new CapabilityRegistry({ now: () => 100 });
	const id = 'example.settings.read';
	let calls = 0;
	const version = (number, inputSchema = EMPTY) => define(number, {
		read: operation(() => ++calls, { permission: 'grant', inputSchema }),
	});
	registry.register(version(1), 'plugin:first');
	registry.grant(id, { expiresAt: 200 });
	registry.register(version(2), 'plugin:first');
	assert.equal(await registry.invoke(id), 1);
	assert.throws(() => registry.register(version(3), 'plugin:second'), /already owned/u);
	registry.register(version(3, WITH_VALUE), 'plugin:first');
	await assert.rejects(registry.invoke(id, { value: 'private' }), { code: 'denied' });
	registry.grant(id, { expiresAt: 300 });
	registry.unregister('example.settings');
	registry.register(version(4, WITH_VALUE), 'plugin:second');
	await assert.rejects(registry.invoke(id, { value: 'private' }), { code: 'denied' });
	assert.equal(calls, 1);
	const invokes = registry.auditLog().filter(({ kind }) => kind === 'invoke');
	assert.deepEqual(invokes.map(({ version, outcome }) => [version, outcome]), [[2, 'ok'], [3, 'denied'], [4, 'denied']]);
	assert.equal(new Set(invokes.map(({ requestId }) => requestId)).size, 3);
	assert.ok(invokes.every((entry) => entry.requestId && entry.id === id));
	assert.doesNotMatch(JSON.stringify(invokes), /private/u);
});
