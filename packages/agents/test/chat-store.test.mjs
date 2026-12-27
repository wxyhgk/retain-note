import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ChatStore, plainPage } from '../chat-store.mjs';
import { validateSerializedConversationRecord } from '../conversation-validation.ts';
import { summaryOf } from '../session-record.mjs';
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

/** A store that counts the conversations it reads whole. */
class CountingStore extends ChatStore {
	reads = [];
	read(id) {
		this.reads.push(id);
		return super.read(id);
	}
}

const full = (id, more = {}) => ({ id, agent: { id: 'pi', name: 'pi' }, cwd: '/work', acpSessionId: null, slug: null, title: id, created: '2026-11-20T10:00:00.000Z', updated: '2026-11-20T10:00:00.000Z', service: null, configOptions: [], items: turn, pageThrough: null, ...more });

test('the heads of the conversations: as their records say, read again only once their files are others', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'chat-store-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const [a, b, c] = ['chat-20261101-120000', 'chat-20261101-120001', 'chat-20261101-120002'];
	const writer = new ChatStore(root);
	assert.deepEqual(await new ChatStore(join(root, 'none')).heads(), []);
	await writer.save(full(a, { updated: '2026-11-20T10:00:01.000Z', acpSessionId: 'acp' }));
	await writer.save(full(b, { updated: '2026-11-20T10:00:02.000Z', goal: { objective: '目标', status: 'active', updated: '' } }));
	await writer.save(full(c, { items: [] }));

	const store = new CountingStore(root);
	const heads = await store.heads();
	assert.deepEqual(heads.map((head) => head.id), [b, a, c]);
	assert.deepEqual(heads.map((head) => head.summary), (await writer.list()).map((record) => JSON.parse(JSON.stringify(summaryOf(record)))));
	assert.deepEqual(heads.map((head) => head.content), [true, true, false]);
	assert.equal(heads[1].acpSessionId, 'acp');
	assert.equal('items' in heads[0], false);
	assert.deepEqual(store.reads.splice(0).sort(), [a, b, c]);
	await store.heads();
	assert.deepEqual(store.reads, []);

	// Saved here: known without reading it back, as it was when it was saved.
	const saved = full(a, { title: '改过', items: [...turn] });
	const saving = store.save(saved);
	saved.title = '还在说';
	await saving;
	assert.equal((await store.heads()).find((head) => head.id === a).summary.title, (await writer.read(a)).title);
	assert.deepEqual(store.reads, []);

	// Written by another, put in place of the file: read again, that one only.
	const file = join(root, b, 'ai', 'conversation.json');
	await writeFile(`${file}.new`, JSON.stringify(full(b, { title: '别处改的' })));
	await rename(`${file}.new`, file);
	assert.equal((await store.heads()).find((head) => head.id === b).summary.title, '别处改的');
	assert.deepEqual(store.reads.splice(0), [b]);

	// Saved as the server stops: read again.
	await store.save(full(c, { title: '停之前' }), { sync: true });
	assert.equal((await store.heads()).find((head) => head.id === c).summary.title, '停之前');

	// Broken, then mended; removed.
	await writeFile(file, '{');
	assert.deepEqual((await store.heads()).map((head) => head.id).sort(), [a, c]);
	await writeFile(file, JSON.stringify(full(b)));
	assert.equal((await store.heads()).length, 3);
	await store.remove(b);
	assert.deepEqual((await store.heads()).map((head) => head.id).sort(), [a, c]);
});

test('a record is checked as its file will have it, its text parsed again only when it must be', (t) => {
	const parse = t.mock.method(JSON, 'parse');
	const check = (record) => {
		const json = JSON.stringify(record);
		const before = parse.mock.callCount();
		validateSerializedConversationRecord(record, json);
		return parse.mock.callCount() - before;
	};
	const tool = { kind: 'tool', id: 't', title: '', toolKind: '', status: 'completed', content: [], locations: [], rawInput: { a: undefined, b: [1, null] }, output: '', exitCode: 0 };
	assert.equal(check(full('x', { named: undefined, items: [...turn, tool] })), 0);
	// NaN is written null, which an exit code may be; a date as text.
	assert.equal(check(full('x', { items: [{ ...tool, exitCode: Number.NaN }] })), 1);
	assert.equal(check(full('x', { items: [{ ...tool, rawInput: { at: new Date(0) } }] })), 1);
	assert.throws(() => check(full('x', { created: new Date(0), items: [{ kind: 'message', id: 'm', text: 42 }] })));
	assert.throws(() => check(full('x', { cwd: undefined })));
	// A tool with no input: its file, which leaves that out, could not be read back.
	assert.throws(() => check(full('x', { items: [{ ...tool, rawInput: undefined }] })));
});

test('what the author said, whole: what they quoted before their words, what they pasted after, each fenced long enough', () => {
	assert.equal(saidWhole({ text: ' 看这个 ', quotes: ['一\n二'], pastes: ['a ``` b\n\n'] }), '> 一\n> 二\n\n看这个\n\n````text\na ``` b\n````');
	assert.equal(saidWhole({ text: '只有话' }), '只有话');
});
