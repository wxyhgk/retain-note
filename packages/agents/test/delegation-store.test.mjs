import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DelegationStore } from '../delegation-store.mjs';

async function fixture(t) {
	const directory = await mkdtemp(join(tmpdir(), 'retainnote-delegations-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const file = join(directory, 'delegations.json');
	return { file, store: new DelegationStore(file) };
}

function request(overrides = {}) {
	return {
		id: 'delegation-1',
		parentConversationId: 'parent-1',
		childConversationId: null,
		agentId: 'codex',
		task: 'Review the implementation and report issues.',
		idempotencyKey: 'call-1',
		contextRefs: ['chat:parent-1:item-4'],
		acceptanceCriteria: ['Report concrete findings'],
		depth: 0,
		...overrides,
	};
}

test('delegation records persist, preserve extension metadata, and update lifecycle revisions', async (t) => {
	const { file, store } = await fixture(t);
	const created = await store.create(request({ futureMetadata: { retained: true } }));
	assert.equal(created.status, 'queued');
	assert.equal(created.revision, 1);
	assert.equal(created.startedAt, null);
	assert.deepEqual(created.futureMetadata, { retained: true });

	const running = await store.update(created.id, created.parentConversationId, { childConversationId: 'chat-child-1', status: 'running' });
	assert.equal(running.revision, 2);
	assert.equal(running.childConversationId, 'chat-child-1');
	assert.ok(running.startedAt);

	const completed = await new DelegationStore(file).update(created.id, created.parentConversationId, {
		status: 'completed',
		result: 'Reviewed three files.',
		resultRefs: ['chat:chat-child-1:item-8'],
	});
	assert.equal(completed.revision, 3);
	assert.equal(completed.error, null);
	assert.ok(completed.endedAt);
	assert.deepEqual(completed.futureMetadata, { retained: true });

	const reopened = new DelegationStore(file);
	assert.deepEqual(await reopened.get(created.id), completed);
	assert.deepEqual(await reopened.list(created.parentConversationId), [completed]);
});

test('lifecycle events are append-only, atomic with updates, parent-scoped, and cursor-paginated', async (t) => {
	const { store } = await fixture(t);
	const created = await store.create(request());
	await store.update(created.id, created.parentConversationId, { status: 'running', childConversationId: 'chat-child-1' });
	await store.update(created.id, created.parentConversationId, { status: 'blocked' });
	await store.update(created.id, created.parentConversationId, { status: 'running' });

	const newest = await store.listEvents(created.id, created.parentConversationId, { limit: 2 });
	assert.deepEqual(newest.map((event) => event.action), ['status_changed', 'status_changed']);
	assert.deepEqual(newest.map((event) => event.id), [5, 4]);
	const older = await store.listEvents(created.id, created.parentConversationId, { beforeId: newest.at(-1).id, limit: 10 });
	assert.deepEqual(older.map((event) => event.id), [3, 2, 1]);
	assert.deepEqual((await store.listEvents(created.id, 'another-parent')), []);

	const saved = await store.listEvents(created.id);
	assert.deepEqual(saved.map((event) => event.toStatus), ['running', 'blocked', 'running', 'running', 'queued']);
	assert.deepEqual(saved.map((event) => event.action), ['status_changed', 'status_changed', 'child_attached', 'status_changed', 'created']);
});

test('follow-up identity and one-shot handoff markers survive reloading', async (t) => {
	const { file, store } = await fixture(t);
	const created = await store.create(request({ followUpOf: 'prior' }));
	await store.update(created.id, created.parentConversationId, { status: 'running', childConversationId: 'child' });
	await store.update(created.id, created.parentConversationId, { status: 'completed' });
	await store.update(created.id, created.parentConversationId, { handoff: 'sending' });
	const reopened = await new DelegationStore(file).get(created.id, created.parentConversationId);
	assert.equal(reopened.handoff, 'sending');
	assert.equal(reopened.followUpOf, 'prior');
	assert.equal(reopened.status, 'completed');
	await assert.rejects(store.create(request({ followUpOf: 'unrelated' })), { statusCode: 409 });
	await assert.rejects(store.update(created.id, created.parentConversationId, { handoff: 'unknown' }));
});

test('legacy version 1 stores open and migrate on the next write', async (t) => {
	const { file, store } = await fixture(t);
	const record = await store.create(request());
	const running = await store.update(record.id, record.parentConversationId, { status: 'running', childConversationId: 'chat-child-1' });
	await writeFile(file, JSON.stringify({ version: 1, records: [running] }));
	const reopened = new DelegationStore(file);
	assert.deepEqual(await reopened.listEvents(record.id), []);
	await reopened.update(record.id, record.parentConversationId, { status: 'blocked' });
	const migrated = JSON.parse(await readFile(file, 'utf8'));
	assert.equal(migrated.version, 2);
	assert.deepEqual(migrated.events.map((event) => event.action), ['status_changed']);
});

test('creation is idempotent within a parent and rejects a reused key for different work', async (t) => {
	const { store } = await fixture(t);
	const created = await store.create(request());
	const retry = await store.create(request({ id: 'delegation-retry', createdAt: '2026-11-30T00:00:00.000Z' }));
	assert.equal(retry.id, created.id);
	await assert.rejects(
		store.create(request({ id: 'delegation-conflict', task: 'Different work' })),
		(error) => error.statusCode === 409 && error.code === 'delegation_idempotency_conflict',
	);

	const anotherParent = await store.create(request({ id: 'delegation-2', parentConversationId: 'parent-2' }));
	assert.equal(anotherParent.parentConversationId, 'parent-2');
});

test('parent-scoped reads and updates do not disclose another parent’s task', async (t) => {
	const { store } = await fixture(t);
	const record = await store.create(request());
	assert.equal(await store.get(record.id, 'parent-2'), null);
	assert.deepEqual(await store.list('parent-2'), []);
	assert.equal(await store.update(record.id, 'parent-2', { status: 'cancelled' }), null);
	assert.equal((await store.get(record.id, 'parent-1')).status, 'queued');
	assert.equal((await store.list()).length, 1);
});

test('input, state transitions, and immutable fields are validated', async (t) => {
	const { store } = await fixture(t);
	await assert.rejects(store.create(request({ status: 'waiting' })), /status is invalid/u);
	await assert.rejects(store.create(request({ depth: -1 })), /depth is invalid/u);
	await assert.rejects(store.create(request({ createdAt: 'yesterday' })), /createdAt is invalid/u);
	const record = await store.create(request());
	await assert.rejects(store.update(record.id, record.parentConversationId, { task: 'rewritten task' }), (error) => error.code === 'delegation_field_immutable');
	await assert.rejects(store.update(record.id, record.parentConversationId, { status: 'completed' }), (error) => error.code === 'delegation_transition_invalid');
	const interrupted = await store.update(record.id, record.parentConversationId, { status: 'interrupted', error: 'server stopped' });
	assert.equal(interrupted.status, 'interrupted');
	const resumed = await store.update(record.id, record.parentConversationId, { status: 'running', error: null });
	assert.equal(resumed.status, 'running');
	assert.equal(resumed.endedAt, null);
});

test('a running delegation can be blocked on a child permission and resume afterward', async (t) => {
	const { store } = await fixture(t);
	const queued = await store.create(request());
	const running = await store.update(queued.id, queued.parentConversationId, { status: 'running', childConversationId: 'chat-child-1' });
	const blocked = await store.update(queued.id, queued.parentConversationId, { status: 'blocked', blockedOn: { kind: 'permission', id: 'permission-1' } });
	assert.equal(blocked.status, 'blocked');
	assert.equal(blocked.endedAt, null);
	assert.equal(blocked.revision, running.revision + 1);
	const resumed = await store.update(queued.id, queued.parentConversationId, { status: 'running', blockedOn: null });
	assert.equal(resumed.status, 'running');
	assert.equal(resumed.endedAt, null);
	await store.update(queued.id, queued.parentConversationId, { status: 'blocked' });
	const cancelled = await store.update(queued.id, queued.parentConversationId, { status: 'cancelled' });
	assert.equal(cancelled.status, 'cancelled');
	await assert.rejects(store.update(queued.id, queued.parentConversationId, { status: 'running' }), (error) => error.code === 'delegation_transition_invalid');
});

test('concurrent store instances serialize updates without losing fields', async (t) => {
	const { file, store } = await fixture(t);
	const record = await store.create(request());
	const secondStore = new DelegationStore(file);
	const [child, result] = await Promise.all([
		store.update(record.id, record.parentConversationId, { childConversationId: 'chat-child-1', status: 'running' }),
		secondStore.update(record.id, record.parentConversationId, { resultRefs: ['artifact:report.pdf'] }),
	]);
	assert.equal(child.revision, 2);
	assert.equal(result.revision, 3);
	const saved = await store.get(record.id, record.parentConversationId);
	assert.equal(saved.childConversationId, 'chat-child-1');
	assert.deepEqual(saved.resultRefs, ['artifact:report.pdf']);
});

test('corrupt storage is preserved instead of being replaced with an empty store', async (t) => {
	const { file, store } = await fixture(t);
	const original = '{ broken json';
	await writeFile(file, original);
	await assert.rejects(store.list(), (error) => error.statusCode === 500 && error.code === 'delegation_store_corrupt');
	await assert.rejects(store.create(request()), (error) => error.code === 'delegation_store_corrupt');
	assert.equal(await readFile(file, 'utf8'), original);
});
