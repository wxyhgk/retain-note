import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
	t.after(() => rm(root, { recursive: true, force: true }));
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
	t.after(() => rm(root, { recursive: true, force: true }));
	const store = new ChatStore(join(root, 'chats'));
	assert.equal(store.format, plainPage);
	const kept = record(store, '一段对话');
	await store.append(kept, turn);
	assert.equal(await readFile(store.page(kept.id), 'utf8'), '---\ntitle: "一段对话"\ncreated: 2026-11-20\n---\n\n> > 引的话\n>\n> 问一句\n\n![](ai/pictures/p.png)\n\n答一句\n');
});

test('what the author said, whole: what they quoted before their words, what they pasted after, each fenced long enough', () => {
	assert.equal(saidWhole({ text: ' 看这个 ', quotes: ['一\n二'], pastes: ['a ``` b\n\n'] }), '> 一\n> 二\n\n看这个\n\n````text\na ``` b\n````');
	assert.equal(saidWhole({ text: '只有话' }), '只有话');
});
