import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ChatLibrary, DEPTH_MAX } from './chat-library.mjs';
import { ChatSettled } from './chat-settled.mjs';

async function made(t) {
	const root = await mkdtemp(join(tmpdir(), 'chat-library-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return { library: new ChatLibrary({ file: join(root, 'library.json'), now: () => 1000 }), file: join(root, 'library.json') };
}

test('folders: made, nested, renamed, moved (not into themselves), not too deep; taken out, what was in them goes up', async (t) => {
	const { library, file } = await made(t);
	const work = await library.addFolder({ name: ' 课题 ' });
	const hf = await library.addFolder({ name: 'HF 推导', parent: work.id });
	assert.equal(work.name, '课题');
	assert.equal(await library.pathOf(hf.id), '课题 / HF 推导');
	await assert.rejects(library.addFolder({ name: ' ' }), { statusCode: 400 });
	await assert.rejects(library.changeFolder(work.id, { parent: hf.id }), { statusCode: 400 });
	let deepest = hf;
	for (let depth = 3; depth <= DEPTH_MAX; depth += 1) deepest = await library.addFolder({ name: `第 ${depth} 层`, parent: deepest.id });
	await assert.rejects(library.addFolder({ name: '太深', parent: deepest.id }), { statusCode: 400 });
	await library.changeFolder(hf.id, { name: 'HF', pinned: true });
	await library.place(['chat-1'], { folder: hf.id });
	await library.removeFolder(hf.id);
	const { folders, chats } = await library.shown();
	assert.equal(chats['chat-1'].folder, work.id);
	assert.equal(folders.find((each) => each.name === '第 3 层').parent, work.id);
	// Kept on disk.
	assert.equal(JSON.parse(await readFile(file, 'utf8')).chats['chat-1'].folder, work.id);
});

test('placed by the author or the AI: the AI never moves what the author placed, and what it did can be undone', async (t) => {
	const { library } = await made(t);
	const a = await library.addFolder({ name: 'A' });
	const b = await library.addFolder({ name: 'B' });
	await library.place(['chat-1', 'chat-2'], { folder: a.id });
	assert.deepEqual(await library.place(['chat-1', 'chat-3'], { folder: b.id }, { by: 'ai' }), ['chat-3']);
	assert.equal((await library.placed('chat-1')).folder, a.id);
	await library.place(['chat-3'], { archived: true }, { by: 'ai' });
	assert.deepEqual((await library.placed('chat-3')).was, { folder: b.id, archived: false });
	await library.undoAi('chat-3');
	const back = await library.placed('chat-3');
	assert.equal(back.folder, b.id);
	assert.equal(back.archived, false);
	assert.equal(back.by, 'you');
	await assert.rejects(library.undoAi('chat-1'), { statusCode: 409 });
	// Pinned without moving: who placed it stays.
	await library.place(['chat-1'], { pinned: true }, { by: 'ai' });
	assert.equal((await library.placed('chat-1')).by, 'you');
	await assert.rejects(library.place(['chat-1'], { folder: 'none' }), { statusCode: 404 });
	await library.setDigest('chat-1', { points: [] });
	await library.forget('chat-1');
	assert.deepEqual(await library.placed('chat-1'), {});
	assert.equal(await library.digest('chat-1'), null);
});

test('settled: told once its last turn has been over a while; spoken to again meanwhile, waited on anew', async (t) => {
	// The clock moved by the test: real pauses of 100 and 150 ms came to more than 200 on a busy machine (the whole suite).
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const settled = new ChatSettled({ quiet: 200 });
	const told = [];
	settled.on((session) => told.push(session.id));
	const session = { id: 'chat-1', state: 'idle' };
	const pause = async (ms) => {
		t.mock.timers.tick(ms);
		// What is told, told (a promise away).
		await new Promise((resolve) => setImmediate(resolve));
	};
	settled.turnOver(session);
	await pause(100);
	settled.turnOver(session);
	await pause(150);
	// 250 since the first, 150 since the last: not yet.
	assert.deepEqual(told, []);
	await pause(250);
	assert.deepEqual(told, ['chat-1']);
	session.state = 'running';
	settled.turnOver(session);
	await pause(400);
	assert.deepEqual(told, ['chat-1']);
	settled.stop();
});

test('changed on disk by another hand: read anew', async (t) => {
	const { library, file } = await made(t);
	await library.addFolder({ name: '课题' });
	const { writeFile, utimes } = await import('node:fs/promises');
	await writeFile(file, JSON.stringify({ folders: [{ id: 'f-x', name: '手改的', parent: null, created: 1 }], chats: { a: { folder: 'f-x', by: 'ai' } } }));
	// Another time than written at (the same millisecond would look unchanged).
	await utimes(file, new Date(), new Date(Date.now() + 5000));
	const shown = await library.shown();
	assert.deepEqual(shown.folders.map((folder) => folder.name), ['手改的']);
	assert.equal(shown.chats.a.by, 'ai');
});
