import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentMemory, lineChanges } from './agent-memory.mjs';

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'agent-memory-'));
	const memory = new AgentMemory({ folder: join(root, '.agents', 'memory') });
	t.after(async () => {
		memory.stop();
		await rm(root, { recursive: true, force: true });
	});
	return { root, memory, file: (path) => join(root, '.agents', 'memory', path) };
}

/** A conversation as AgentMemory sees one: its id, folder, items, and what is put after them. */
function conversation(cwd, id = 'chat-20261122-100000') {
	const items = [{ kind: 'user', id: 'u1', text: '记一下' }, { kind: 'message', id: 'm1', text: '好' }];
	return {
		id,
		cwd,
		items,
		item: (key) => items.find((entry) => entry.id === key),
		addItem: (item) => items.push(item),
		putItem: (item) => items.splice(items.findIndex((entry) => entry.id === item.id), 1, item),
	};
}

test('lines added and taken out, blank lines left aside, a line there twice counted twice', () => {
	assert.deepEqual(lineChanges('a\nb\n\nb\n', 'a\nb\nc\n'), { added: ['c'], removed: ['b'] });
	assert.deepEqual(lineChanges(null, '# 记忆\n\n- 一条\n'), { added: ['# 记忆', '- 一条'], removed: [] });
	assert.deepEqual(lineChanges('- 一条\n', null), { added: [], removed: ['- 一条'] });
});

test('its files listed, the index and the preferences first; written, read, taken out; none outside it, hidden or not Markdown', async (t) => {
	const { memory } = await folder(t);
	assert.deepEqual(await memory.files(), []);
	await memory.write('projects/hf.md', '# HF\n');
	await memory.write('preferences.md', '# 作者的偏好\n');
	await memory.write('MEMORY.md', '# 记忆\n');
	await memory.write('lessons.md', '- 一条\n');
	assert.deepEqual((await memory.files()).map((file) => file.path), ['MEMORY.md', 'preferences.md', 'lessons.md', 'projects/hf.md']);
	assert.equal(await memory.read('projects/hf.md'), '# HF\n');
	assert.equal(await memory.read('none.md'), null);
	for (const path of ['../x.md', '/etc/passwd', '.secret.md', 'notes.txt', '']) await assert.rejects(memory.read(path), { statusCode: 400 }, path);
	await memory.remove('lessons.md');
	assert.equal(await memory.read('lessons.md'), null);
});

test('written over what it was read as only: changed meanwhile (by an AI), refused', async (t) => {
	const { memory, file } = await folder(t);
	await memory.write('MEMORY.md', '一\n');
	await writeFile(file('MEMORY.md'), '二\n');
	await assert.rejects(memory.write('MEMORY.md', '三\n', { base: '一\n' }), { statusCode: 409 });
	await memory.write('MEMORY.md', '三\n', { base: '二\n' });
	assert.equal(await memory.read('MEMORY.md'), '三\n');
	// A new file, read as none.
	await memory.write('new.md', '新\n', { base: null });
	await assert.rejects(memory.write('new.md', '再\n', { base: null }), { statusCode: 409 });
});

test('told each conversation: its folder from the agent’s, the index and the preferences, cut when too long; the same key while they are', async (t) => {
	const { root, memory } = await folder(t);
	const empty = await memory.told({ cwd: root, conversation: 'chat-1' });
	assert.deepEqual({ ...empty, key: undefined }, { folder: '.agents/memory', conversation: 'chat-1', index: '', preferences: '', cut: false, key: undefined });
	await memory.write('MEMORY.md', '# 记忆\n\n- 2026-11-22 HF 项目做到第三章（来源 chat-1；已确认）\n');
	await memory.write('preferences.md', '# 作者的偏好\n\n- 2026-10-24 回复一律用中文。\n');
	const told = await memory.told({ cwd: join(root, 'blog'), conversation: 'chat-1' });
	assert.equal(told.folder, '../.agents/memory');
	assert.match(told.index, /HF 项目做到第三章/u);
	assert.match(told.preferences, /回复一律用中文/u);
	assert.notEqual(told.key, empty.key);
	assert.equal((await memory.told({ cwd: join(root, 'blog'), conversation: 'chat-2' })).key, told.key);
	await memory.write('MEMORY.md', Array.from({ length: 300 }, (_, at) => `- 第 ${at} 条`).join('\n'));
	const long = await memory.told({ cwd: root });
	assert.equal(long.cut, true);
	assert.equal(long.index.split('\n').length, 200);
});

test('what a turn wrote into it, put after the turn (记下了); the Studio’s own writes meanwhile are not the AI’s; nothing written, nothing put', async (t) => {
	const { root, memory, file } = await folder(t);
	await memory.write('MEMORY.md', '# 记忆\n\n- 旧的一条\n');
	const chat = conversation(root);
	const told = await memory.beforeTurn(chat);
	assert.equal(told.memory.conversation, 'chat-20261122-100000');
	assert.match(told.memory.index, /旧的一条/u);
	// The AI, with its own tools: the index changed, a file of a project begun.
	await writeFile(file('MEMORY.md'), '# 记忆\n\n- 新的一条（来源 chat-20261122-100000；已确认）\n');
	await mkdir(file('projects'), { recursive: true });
	await writeFile(file('projects/hf.md'), '# HF\n\n- 第三章\n');
	// The author, in the 记忆 window, meanwhile: theirs.
	await memory.write('preferences.md', '# 作者的偏好\n');
	const item = await memory.turnOver(chat);
	assert.equal(chat.items.at(-1), item);
	assert.equal(item.kind, 'remembered');
	assert.deepEqual(
		item.changes.map(({ path, added, removed, before }) => ({ path, added, removed, before })),
		[
			{ path: 'MEMORY.md', added: ['- 新的一条（来源 chat-20261122-100000；已确认）'], removed: ['- 旧的一条'], before: '# 记忆\n\n- 旧的一条\n' },
			{ path: 'projects/hf.md', added: ['# HF', '- 第三章'], removed: [], before: null },
		],
	);
	// A turn that wrote nothing.
	await memory.beforeTurn(chat);
	assert.equal(await memory.turnOver(chat), null);
	assert.equal(chat.items.length, 3);
	// Over without having begun (the Studio started meanwhile): nothing.
	assert.equal(await memory.turnOver(conversation(root, 'other')), null);
});

test('two turns at once: what one wrote is not listed after the other', async (t) => {
	const { root, memory, file } = await folder(t);
	const one = conversation(root, 'one');
	const two = conversation(root, 'two');
	await mkdir(file(''), { recursive: true });
	await memory.beforeTurn(one);
	await memory.beforeTurn(two);
	await writeFile(file('MEMORY.md'), '- 一的\n');
	assert.ok(await memory.turnOver(one));
	await writeFile(file('MEMORY.md'), '- 一的\n- 二的\n');
	const item = await memory.turnOver(two);
	assert.deepEqual(item.changes[0].added, ['- 二的']);
});

test('撤销: each file put back as it was before the turn (one it began, taken out); one changed since, left and said', async (t) => {
	const { root, memory, file } = await folder(t);
	await memory.write('MEMORY.md', '- 旧\n');
	await memory.write('lessons.md', '- 经验\n');
	const chat = conversation(root);
	await memory.beforeTurn(chat);
	await writeFile(file('MEMORY.md'), '- 旧\n- 新\n');
	await writeFile(file('new.md'), '- 新文件\n');
	await writeFile(file('lessons.md'), '- 经验（改过）\n');
	const item = await memory.turnOver(chat);
	assert.equal(item.changes.length, 3);
	// The author changed one since.
	await writeFile(file('lessons.md'), '- 经验（作者又改了）\n');
	const undone = await memory.undo(chat, item.id);
	assert.equal(undone.undone, true);
	assert.deepEqual(undone.kept, ['lessons.md']);
	assert.equal(await readFile(file('MEMORY.md'), 'utf8'), '- 旧\n');
	await assert.rejects(stat(file('new.md')), { code: 'ENOENT' });
	assert.equal(await readFile(file('lessons.md'), 'utf8'), '- 经验（作者又改了）\n');
	assert.equal(chat.items.at(-1), undone);
	// Twice: as it is.
	assert.equal(await memory.undo(chat, item.id), undone);
	await assert.rejects(memory.undo(chat, 'm1'), { statusCode: 404 });
});

test('a file too large to keep with the conversation: listed, not undone', async (t) => {
	const { root, memory, file } = await folder(t);
	await mkdir(file(''), { recursive: true });
	const chat = conversation(root);
	await memory.beforeTurn(chat);
	const big = `${Array.from({ length: 6000 }, (_, at) => `- 第 ${at} 条很长很长的记忆`).join('\n')}\n`;
	await writeFile(file('lessons.md'), big);
	const item = await memory.turnOver(chat);
	assert.equal(item.changes[0].large, true);
	assert.equal(item.changes[0].before, null);
	assert.equal(item.changes[0].added.length, 40);
	assert.ok(item.changes[0].more > 0);
	const undone = await memory.undo(chat, item.id);
	assert.deepEqual(undone.kept, ['lessons.md']);
	assert.equal(await readFile(file('lessons.md'), 'utf8'), big);
});
