import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ChatStore, plainPage } from '../chat-store.mjs';
import { saidWhole } from '../telling.mjs';

const record = (store, title = '') => ({ id: store.newId(new Date('2026-11-20T10:00:00')), title, created: '2026-11-20T10:00:00.000Z' });
const turn = [
	{ kind: 'user', id: 'u', text: '问一句', quotes: ['引的话'], pictures: ['/x/ai/pictures/p.png'] },
	{ kind: 'thought', id: 't', text: '想' },
	{ kind: 'message', id: 'm', text: '答一句' },
];

test('a conversation’s page written as the host’s page format says: begun by its front, each turn by what it makes of it', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'chat-store-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const fronts = [];
	const page = {
		front: (begun) => {
			fronts.push(begun.title);
			return `---\ntitle: ${JSON.stringify(begun.title || '新对话')}\nkind: chat\n---\n`;
		},
		said: (items) => items.map((item) => `[${item.kind}] ${item.text}`).join('\n'),
	};
	const store = new ChatStore(join(root, 'chats'), { page });
	const kept = record(store);
	await store.append(kept, turn);
	assert.equal(await readFile(store.page(kept.id), 'utf8'), '---\ntitle: "新对话"\nkind: chat\n---\n\n[user] 问一句\n[thought] 想\n[message] 答一句\n');
	// Titled since: its title put over 新对话, the front kept; begun once.
	await store.append({ ...kept, title: '标题' }, [{ kind: 'message', id: 'n', text: '又一句' }]);
	assert.match(await readFile(store.page(kept.id), 'utf8'), /^---\ntitle: "标题"\nkind: chat\n---\n\n[\s\S]*\[message\] 答一句\n\n\[message\] 又一句\n$/u);
	assert.deepEqual(fronts, ['']);
	// Written anew (gone back to): its front as it is, what is left as the format says.
	await store.rewrite(kept, turn.slice(0, 1));
	assert.equal(await readFile(store.page(kept.id), 'utf8'), '---\ntitle: "标题"\nkind: chat\n---\n\n[user] 问一句\n');
});

test('none given: the plain page, a title and the day it began, the author’s words quoted, the answers as they came', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'chat-store-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const store = new ChatStore(join(root, 'chats'));
	assert.equal(store.format, plainPage);
	const kept = record(store, '一段对话');
	await store.append(kept, turn);
	assert.equal(await readFile(store.page(kept.id), 'utf8'), '---\ntitle: "一段对话"\ncreated: 2026-11-20\n---\n\n> > 引的话\n>\n> 问一句\n\n![](ai/pictures/p.png)\n\n答一句\n');
});

test('stored records are validated on read; older metadata stays optional and unknown fields survive', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'chat-store-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const store = new ChatStore(join(root, 'chats'));
	const oldId = 'chat-20261101-120000';
	const invalidId = 'chat-20261101-120001';
	const oldRecord = {
		agent: { id: 'pi', name: 'pi' },
		cwd: '/work',
		title: '旧记录',
		created: '2026-11-01T12:00:00.000Z',
		goal: null,
		futureMetadata: { retained: true },
		items: [{ kind: 'user', id: 'u', text: '你好', futureField: 'kept' }],
	};
	const invalidRecord = {
		...oldRecord,
		items: [{ kind: 'message', id: 'm', text: 42 }],
	};
	for (const [id, value] of [[oldId, oldRecord], [invalidId, invalidRecord]]) {
		const folder = join(root, 'chats', id, 'ai');
		await mkdir(folder, { recursive: true });
		await writeFile(join(folder, 'conversation.json'), JSON.stringify(value));
	}

	const read = await store.read(oldId);
	assert.equal(read.id, oldId);
	assert.equal('updated' in read, false);
	assert.equal('goal' in read, false);
	assert.deepEqual(read.futureMetadata, { retained: true });
	assert.equal(read.items[0].futureField, 'kept');
	await assert.rejects(store.read(invalidId), (error) => error.statusCode === 500 && /记录格式不正确/u.test(error.message));
	assert.deepEqual((await store.list()).map((record) => record.id), [oldId]);
});

test('a save validates the serialized record before replacing it, during autosave and on shutdown', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'chat-store-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const store = new ChatStore(join(root, 'chats'));
	const saved = {
		...record(store, '已保存'),
		agent: { id: 'pi', name: 'pi' },
		cwd: root,
		acpSessionId: null,
		slug: null,
		updated: '2026-11-20T10:00:00.000Z',
		service: null,
		configOptions: [],
		items: turn,
		pageThrough: null,
	};
	await store.save(saved);
	await assert.rejects(store.save({ ...saved, configOptions: undefined }), /记录格式不正确/u);
	const message = { ...turn[2], toJSON: () => ({ kind: 'message', id: 'm', text: 42 }) };
	await assert.rejects(store.save({ ...saved, items: [message] }, { sync: true }), /记录格式不正确/u);
	assert.deepEqual(await store.read(saved.id), saved);
	await store.save({ ...saved, title: '已重试' }, { sync: true });
	assert.equal((await store.read(saved.id)).title, '已重试');
});

test('what the author said, whole: what they quoted before their words, what they pasted after, each fenced long enough', () => {
	assert.equal(saidWhole({ text: ' 看这个 ', quotes: ['一\n二'], pastes: ['a ``` b\n\n'] }), '> 一\n> 二\n\n看这个\n\n````text\na ``` b\n````');
	assert.equal(saidWhole({ text: '只有话' }), '只有话');
});
