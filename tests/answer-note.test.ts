import assert from 'node:assert/strict';
import test from 'node:test';

import { answerBody, answerDestination, answerSlug, undoAppend, writeAnswer, type NoteIO, type NoteVersion } from '../src/retainnote/ai/panel/answer-note.ts';

const answer = { title: '有[括号]\n的对话', item: 'm-41', conversation: 'c-8', markdown: '  ## 回答\n\n  内容。\n' };
const create = { kind: 'new', title: ' 笔记 ', parent: 'root' } as const;
const before = { slug: 'existing', revision: '1', source: '---\ntitle: 原文\n---\n\n保留换行  \n' };
const append = { kind: 'append', before } as const;

test('answer links decode the exact message and never intercept external addresses', () => {
	assert.deepEqual(answerDestination('/retainnote?chat=conversation%2F1&item=answer%3A2'), { chat: 'conversation/1', item: 'answer:2' });
	assert.equal(answerDestination('/retainnote?chat=abc'), null);
	assert.equal(answerDestination('https://example.org/retainnote?chat=a&item=b'), null);
});

function fixture() {
	const notes = new Map<string, NoteVersion>([[before.slug, before]]);
	let revision = 1;
	const io: NoteIO = {
		read: async (slug) => {
			const found = notes.get(slug);
			if (!found) throw new Error('missing');
			return found;
		},
		create: async (slug, title, parent, { body }) => {
			if (notes.has(slug)) throw new Error('exists');
			notes.set(slug, { slug, revision: String(++revision), source: `---\ntitle: ${title}\nparent: ${parent}\n---\n\n${body}` });
			return { slug };
		},
		save: async (slug, source, expected) => {
			if (notes.get(slug)?.revision !== expected) throw new Error('conflict');
			const saved = { slug, source, revision: String(++revision) };
			notes.set(slug, saved);
			return saved;
		},
	};
	return { io, notes };
}

test('an answer creates a page with a source link, retries detect it even after a lost response', async () => {
	const { io, notes } = fixture();
	const saved = await writeAnswer(io, answer, create);
	assert.deepEqual(saved, { slug: answerSlug(answer), duplicate: false });
	const { source } = await io.read(saved.slug);
	assert.match(source, /title: 笔记\nparent: root/u);
	assert.match(source, /## 回答\n\n  内容。\n\n> \[来自对话「有 括号  的对话」\]\(\/retainnote\?chat=c-8&item=m-41\)\n/u);
	assert.deepEqual(await writeAnswer(io, { ...answer, title: '改了标题' }, create), { ...saved, duplicate: true });
	assert.equal(notes.size, 2);
	const second = { ...answer, item: 'm42' };
	const post = io.create;
	io.create = async (...args) => { await post(...args); throw new Error('lost response'); };
	assert.deepEqual(await writeAnswer(io, second, create), { slug: answerSlug(second), duplicate: true });
	assert.equal(notes.size, 3);
});

test('existing unrelated page, failed write, empty text or unverifiable result never count as success', async () => {
	const { io, notes } = fixture();
	await assert.rejects(writeAnswer(io, { ...answer, markdown: ' ' }, create), /没有可写入/u);
	await assert.rejects(writeAnswer(io, answer, { ...create, title: ' ' }), /请填写/u);
	const slug = answerSlug(answer);
	notes.set(slug, { ...before, slug });
	await assert.rejects(writeAnswer(io, answer, create), /exists/u);
	assert.equal((await io.read(slug)).source, before.source);
	io.create = async () => ({ slug });
	await assert.rejects(writeAnswer(io, answer, create), /未能核对新笔记/u);
	io.save = async () => ({ revision: '2' });
	await assert.rejects(writeAnswer(io, answer, append), /未能核对追加内容/u);
	io.save = async (slug, source) => {
		notes.set(slug, { slug, source: source.replace('内容。', ''), revision: '2' });
		return { revision: '2' };
	};
	await assert.rejects(writeAnswer(io, answer, append), /未能核对追加内容/u);
});

test('append preserves the original bytes, avoids duplicates and undoes only its own revision', async () => {
	const { io } = fixture();
	const saved = await writeAnswer(io, answer, append);
	assert.ok(saved.undo);
	const after = await io.read(before.slug);
	assert.equal(after.source, before.source + '\n' + answerBody(answer));
	assert.deepEqual(await writeAnswer(io, answer, append), { slug: before.slug, duplicate: true });
	assert.equal(await io.read(before.slug), after);
	await undoAppend(io, saved.undo);
	assert.equal((await io.read(before.slug)).source, before.source);
	await assert.rejects(undoAppend(io, saved.undo), /已有新改动/u);
});

test('append rejects edits before or after its last read, undo never rolls back a subsequent writer', async () => {
	const { io, notes } = fixture();
	const other = { ...before, source: '别人的编辑', revision: '3' };
	notes.set(before.slug, other);
	await assert.rejects(writeAnswer(io, answer, append), /预览后页面已变化/u);
	notes.set(before.slug, before);
	const save = io.save;
	io.save = async (...args) => { notes.set(before.slug, other); return save(...args); };
	await assert.rejects(writeAnswer(io, answer, append), /conflict/u);
	assert.equal(await io.read(before.slug), other);
	notes.set(before.slug, before);
	io.save = save;
	const saved = await writeAnswer(io, answer, append);
	assert.ok(saved.undo);
	notes.set(before.slug, other);
	await assert.rejects(undoAppend(io, saved.undo), /页面已有新改动/u);
	assert.equal(await io.read(before.slug), other);
});

test('a later revision retaining the answer must not enable undo of the later writer', async () => {
	const { io, notes } = fixture();
	const save = io.save;
	io.save = async (...args) => {
		const saved = await save(...args);
		notes.set(before.slug, { ...before, revision: '99', source: args[1] + '\n又写了点东西' });
		return saved;
	};
	const saved = await writeAnswer(io, answer, append);
	assert.equal(saved.duplicate, false);
	assert.equal(saved.undo, undefined);
});
