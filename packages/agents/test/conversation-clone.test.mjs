import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSession } from '../agent-session.mjs';
import { AgentSessions } from '../agent-sessions.mjs';
import { ChatStore } from '../chat-store.mjs';
import { fileWorkspace, keepGeneratedFile, openGeneratedFile } from '../attachments.mjs';

test('a portable conversation clone imports as a fresh unopened session with verified local attachments and handoff', async (t) => {
	const sourceRoot = await mkdtemp(join(tmpdir(), 'conversation-clone-source-'));
	const targetRoot = await mkdtemp(join(tmpdir(), 'conversation-clone-target-'));
	t.after(async () => Promise.all([rm(sourceRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }), rm(targetRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })]));
	const sourceStore = new ChatStore(join(sourceRoot, 'chats'));
	const targetStore = new ChatStore(join(targetRoot, 'chats'));
	const sourceSessions = new AgentSessions({ binFolder: sourceRoot, store: sourceStore });
	const targetSessions = new AgentSessions({ binFolder: targetRoot, store: targetStore });
	t.after(() => Promise.all([sourceSessions.closeAll(), targetSessions.closeAll()]));

	const source = new AgentSession({
		agent: { id: 'claude', name: 'Claude' },
		cwd: sourceRoot,
		slug: 'source-page',
		id: sourceStore.newId(),
	});
	source.page = sourceStore.page(source.id);
	source.addItem({ kind: 'user', id: 'u1', text: 'Check these files', pictures: [source.keepPicture(Buffer.from('image-data'), 'image/png')], files: [source.keepFile('input.csv', Buffer.from('a,b\n1,2'))] });
	source.addItem({ kind: 'message', id: 'm1', text: 'The input has one data row.' });
	source.addItem({ kind: 'tool', id: 'tool1', title: 'read file', toolKind: 'read', status: 'completed', content: [], locations: [{ path: join(sourceRoot, 'secret') }], rawInput: { path: join(sourceRoot, 'secret') }, output: 'ok', exitCode: 0 });
	const workspace = await fileWorkspace(sourceStore.page(source.id));
	await writeFile(join(workspace, 'result.txt'), 'computed result');
	const publication = await keepGeneratedFile(sourceStore.page(source.id), 'result.txt');
	source.addItem(publication);
	await sourceStore.save(source.record());
	await sourceStore.rewrite(source.record(), source.items);
	const bundle = await sourceSessions.exportClone(source.id);
	const serialized = JSON.stringify(bundle);
	assert.equal(serialized.includes(sourceRoot), false);
	assert.equal(bundle.record.acpSessionId, null);
	assert.equal(bundle.record.cwd, '');
	assert.equal(bundle.record.items.some((item) => item.kind === 'tool'), false);
	assert.equal(bundle.assets.length, 3);

	const summary = await targetSessions.importClone(bundle, { cwd: targetRoot });
	assert.notEqual(summary.id, source.id);
	const imported = await targetStore.read(summary.id);
	assert.equal(imported.acpSessionId, null);
	assert.equal(imported.handoffPending, true);
	assert.equal(imported.cwd, targetRoot);
	assert.equal(imported.slug, null);
	assert.equal(imported.service, null);
	assert.deepEqual(imported.configOptions, []);
	assert.deepEqual(imported.items.filter((item) => item.kind === 'user')[0].files.length, 1);
	assert.notEqual(imported.items.find((item) => item.kind === 'user').files[0], source.items[0].files[0]);
	const copy = await openGeneratedFile(targetStore.page(summary.id), publication);
	try {
		assert.equal((await copy.handle.readFile()).toString(), 'computed result');
	} finally {
		await copy.handle.close();
	}
	const clonedImage = imported.items.find((item) => item.kind === 'user').pictures[0];
	assert.equal((await readFile(clonedImage)).toString(), 'image-data');
});

test('clone import rejects a corrupted attachment before creating any destination conversation', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'conversation-clone-corrupt-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const store = new ChatStore(join(root, 'chats'));
	const sessions = new AgentSessions({ binFolder: root, store });
	t.after(() => sessions.closeAll());
	const bundle = {
		format: 'retainnote.conversation-clone', version: 1, exportedAt: new Date().toISOString(),
		source: { id: 'chat-source', agent: { id: 'pi', name: 'pi' }, title: 'sample' },
		record: { agent: { id: 'pi', name: 'pi' }, title: 'sample', created: new Date().toISOString(), items: [{ kind: 'user', id: 'u1', text: 'see', pictures: ['asset:11111111-1111-4111-8111-111111111111'] }], asides: [], goal: { objective: 'x', status: 'active', updated: new Date().toISOString() } },
		assets: [{ ref: '11111111-1111-4111-8111-111111111111', kind: 'picture', name: 'x.png', mimeType: 'image/png', size: 3, sha256: 'bad', dataBase64: Buffer.from('abc').toString('base64') }],
	};
	await assert.rejects(sessions.importClone(bundle, { cwd: root }), (error) => error.statusCode === 400);
	assert.deepEqual(await store.list(), []);
});
