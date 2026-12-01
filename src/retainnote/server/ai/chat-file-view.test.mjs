import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chatFileView, namesPath, TEXT_LIMIT } from './chat-file-view.mjs';

async function place() {
	const top = await realpath(await mkdtemp(join(tmpdir(), 'chat-file-view-')));
	const notes = join(top, 'notes');
	const blog = join(notes, 'blog');
	const home = join(top, 'home');
	await mkdir(join(blog, 'a-page', 'img'), { recursive: true });
	await mkdir(join(notes, 'chats'), { recursive: true });
	await mkdir(join(notes, '.agents', 'memory'), { recursive: true });
	await mkdir(join(home, '.ssh'), { recursive: true });
	await writeFile(join(blog, 'a-page', 'index.md'), '# 一页\n');
	await writeFile(join(blog, 'a-page', 'img', 'plot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
	await writeFile(join(blog, 'a-page', 'run.py'), 'print(1)\nprint(2)\n');
	await writeFile(join(notes, '.agents', 'memory', 'preferences.md'), '- 中文\n');
	await writeFile(join(notes, '.retainnote-settings.json'), '{"key":"sk-secret"}');
	await writeFile(join(home, 'outside.md'), 'outside\n');
	await writeFile(join(home, 'unsaid.md'), 'unsaid\n');
	await writeFile(join(home, '.ssh', 'id_ed25519'), 'KEY');
	await writeFile(join(home, 'data.bin'), Buffer.from([1, 0, 2, 3]));
	await writeFile(join(home, 'big.log'), `${'一行字\n'.repeat(Math.ceil(TEXT_LIMIT / 10) + 100)}`);
	await symlink(join(home, 'unsaid.md'), join(blog, 'link-out.md'));
	const view = chatFileView({ notesRoot: notes, blogRoot: blog, chatsRoot: join(notes, 'chats'), home });
	const session = (items = []) => ({ cwd: blog, items });
	return { top, notes, blog, home, view, session };
}

test('a file of the notes is read, said from where the AI works or from the notes, its page known', async () => {
	const { top, blog, notes, view, session } = await place();
	try {
		const script = await view.look(session(), 'a-page/run.py');
		assert.equal(script.kind, 'text');
		assert.equal(script.text, 'print(1)\nprint(2)\n');
		assert.equal(script.shown, 'a-page/run.py');
		assert.equal(script.where, 'notes');
		assert.deepEqual(script.page, { slug: 'a-page', path: 'run.py' });
		const memory = await view.look(session(), join(notes, '.agents', 'memory', 'preferences.md'));
		assert.equal(memory.shown, '.agents/memory/preferences.md');
		assert.equal(memory.page, null);
		assert.equal((await view.look(session(), join(blog, 'a-page', 'img', 'plot.png'))).kind, 'image');
		const folder = await view.look(session(), 'a-page');
		assert.equal(folder.kind, 'folder');
		assert.deepEqual(folder.entries.map((entry) => entry.name), ['img', 'index.md', 'run.py']);
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

test('outside the notes: only what the conversation names, only on this machine; `..` and links out count as outside', async () => {
	const { top, home, view, session } = await place();
	try {
		const outside = join(home, 'outside.md');
		const said = session([{ kind: 'tool', id: 't', locations: [{ path: outside }] }]);
		const found = await view.look(said, outside);
		assert.equal(found.where, 'outside');
		assert.equal(found.shown, '~/outside.md');
		await assert.rejects(view.look(said, outside, { remote: true }), (error) => error.statusCode === 403 && error.code === 'outside');
		await assert.rejects(view.look(said, join(home, 'unsaid.md')), (error) => error.statusCode === 403 && error.code === 'outside');
		await assert.rejects(view.look(said, '../../home/unsaid.md'), (error) => error.statusCode === 403);
		await assert.rejects(view.look(said, 'link-out.md'), (error) => error.statusCode === 403 && error.code === 'outside');
		await assert.rejects(view.look(said, 'nothing-here.md'), (error) => error.statusCode === 404);
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

test('files that keep keys are never shown, even named; bytes are not sent as text; a large text is cut', async () => {
	const { top, home, notes, view, session } = await place();
	try {
		const key = join(home, '.ssh', 'id_ed25519');
		const said = session([{ kind: 'message', text: `${key} ${join(home, 'data.bin')} ${join(home, 'big.log')}` }]);
		await assert.rejects(view.look(said, key), (error) => error.statusCode === 403 && error.code === 'secret');
		await assert.rejects(view.look(said, join(notes, '.retainnote-settings.json')), (error) => error.code === 'secret');
		assert.equal((await view.look(said, join(home, 'data.bin'))).kind, 'binary');
		const big = await view.look(said, join(home, 'big.log'));
		assert.equal(big.truncated, true);
		assert.ok(Buffer.byteLength(big.text) <= TEXT_LIMIT);
		assert.ok(big.text.endsWith('一行字'));
		await assert.rejects(view.raw(said, join(home, 'big.log')), (error) => error.statusCode === 415);
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

test('a path is named only whole: not as the folder of a longer one, after a line break as JSON writes it', () => {
	const record = JSON.stringify([{ text: 'see /Users/a/notes.md:12 and\n/tmp/x/out.log' }]);
	assert.equal(namesPath(record, '/Users/a/notes.md'), true);
	assert.equal(namesPath(record, '/tmp/x/out.log'), true);
	assert.equal(namesPath(record, '/Users/a'), false);
	assert.equal(namesPath(record, '/Users'), false);
	assert.equal(namesPath(record, 'notes.md'), false);
});
