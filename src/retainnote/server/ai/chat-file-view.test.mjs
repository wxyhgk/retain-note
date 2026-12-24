import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chatFileView, TEXT_LIMIT } from './chat-file-view.mjs';
import { createChatWorkspace } from './chat-workspaces.mjs';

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
	// A PowerPoint, a Keynote (zips: `PK\x03\x04`), an older Keynote (a folder), a key that ends as a Keynote does.
	const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0x08, 0x00]);
	await writeFile(join(home, '报告.pptx'), zip);
	await writeFile(join(home, 'talk.key'), zip);
	await mkdir(join(home, 'old.key', 'Data'), { recursive: true });
	await writeFile(join(home, 'server.key'), '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----\n');
	await writeFile(join(home, 'big.log'), `${'一行字\n'.repeat(Math.ceil(TEXT_LIMIT / 10) + 100)}`);
	await symlink(join(home, 'unsaid.md'), join(blog, 'link-out.md'));
	const view = chatFileView({ notesRoot: notes, blogRoot: blog, chatsRoot: join(notes, 'chats'), home });
	const session = (items = []) => ({ cwd: blog, items });
	return { top, notes, blog, home, view, session };
}

test('a legacy text preview keeps the byte cap and binary guard, including for manual retries', async () => {
	const top = await realpath(await mkdtemp(join(tmpdir(), 'chat-file-encoding-')));
	try {
		const view = chatFileView({ notesRoot: top, blogRoot: top, chatsRoot: top, home: top });
		const session = { cwd: top, items: [] };
		const path = join(top, 'sample.log');
		const head = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 10]);
		await writeFile(path, Buffer.concat([head, Buffer.alloc(TEXT_LIMIT - head.length - 1, 65), head]));
		const auto = await view.look(session, path);
		assert.equal(auto.encoding, 'gb18030');
		assert.equal(auto.truncated, true);
		assert.equal(auto.bytesRead, TEXT_LIMIT);
		assert.equal(auto.text, '中文');
		assert.equal((await view.look(session, path, { encoding: 'windows-1252' })).text, 'ÖÐÎÄ');
		await writeFile(path, Buffer.concat([Buffer.alloc(TEXT_LIMIT - 1, 65), Buffer.from('中文')]));
		const unbroken = await view.look(session, path);
		assert.equal(unbroken.encoding, 'utf-8');
		assert.equal(unbroken.text.length, TEXT_LIMIT - 1);
		await writeFile(path, Buffer.from([0, 2, 0]));
		assert.equal((await view.look(session, path, { encoding: 'gb18030' })).kind, 'binary');
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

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

test('outside the notes: any file, asked from this machine (named in the conversation or not); none through 其他设备访问; `..` and links out count as outside', async () => {
	const { top, home, view, session } = await place();
	try {
		const outside = join(home, 'outside.md');
		const said = session([{ kind: 'tool', id: 't', locations: [{ path: outside }] }]);
		const found = await view.look(said, outside);
		assert.equal(found.where, 'outside');
		assert.equal(found.shown, '~/outside.md');
		assert.equal(found.opens, true);
		// Not named anywhere (a 子 AI's card, a group chat): this machine's author may look at it all the same.
		const unsaid = await view.look(session(), join(home, 'unsaid.md'));
		assert.equal(unsaid.kind, 'text');
		assert.equal(unsaid.text, 'unsaid\n');
		assert.equal((await view.look(session(), '../../home/unsaid.md')).where, 'outside');
		assert.equal((await view.look(session(), 'link-out.md')).where, 'outside');
		// Another device: only the notes, named or not.
		await assert.rejects(view.look(said, outside, { remote: true }), (error) => error.statusCode === 403 && error.code === 'outside');
		await assert.rejects(view.look(session(), 'link-out.md', { remote: true }), (error) => error.statusCode === 403 && error.code === 'outside');
		await assert.rejects(view.raw(session(), join(home, 'unsaid.md'), { remote: true }), (error) => error.statusCode === 403);
		assert.equal((await view.look(session(), 'a-page/run.py', { remote: true })).opens, false);
		await assert.rejects(view.look(session(), 'nothing-here.md'), (error) => error.statusCode === 404);
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

test('a document the panel cannot show (PowerPoint, Keynote): bytes, to be opened with its own app; a key that ends in .key is still a key', async () => {
	const { top, home, view, session } = await place();
	try {
		const slides = await view.look(session(), join(home, '报告.pptx'));
		assert.equal(slides.kind, 'binary');
		assert.equal(slides.size, 10);
		assert.ok(slides.modified > 0);
		assert.equal((await view.look(session(), join(home, 'talk.key'))).kind, 'binary');
		// An older Keynote is a folder: a document, not listed.
		assert.equal((await view.look(session(), join(home, 'old.key'))).kind, 'binary');
		assert.equal(await view.openable(session(), join(home, '报告.pptx')), join(home, '报告.pptx'));
		assert.equal(await view.openable(session(), join(home, 'old.key')), join(home, 'old.key'));
		await assert.rejects(view.openable(session(), home), (error) => error.statusCode === 400);
		await assert.rejects(view.look(session(), join(home, 'server.key')), (error) => error.statusCode === 403 && error.code === 'secret');
		await assert.rejects(view.openable(session(), join(home, 'server.key')), (error) => error.code === 'secret');
		// A folder's list leaves the key out, the Keynote in.
		const listed = (await view.look(session(), home)).entries.map((entry) => entry.name);
		assert.ok(listed.includes('talk.key') && listed.includes('old.key') && listed.includes('报告.pptx'));
		assert.ok(!listed.includes('server.key') && !listed.includes('.ssh'));
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});

test('a Word document and a workbook: drawn by the panel from their bytes (raw); a CSV sent whole too; the same files only', async () => {
	const { top, home, view, session } = await place();
	try {
		const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
		await writeFile(join(home, '报告.docx'), zip);
		await writeFile(join(home, 'data.xlsx'), zip);
		await writeFile(join(home, 'old.xls'), zip);
		await writeFile(join(home, 'rows.csv'), 'a,b\n1,2\n');
		const word = await view.look(session(), join(home, '报告.docx'));
		assert.equal(word.kind, 'office');
		assert.equal(word.office, 'document');
		assert.equal((await view.look(session(), join(home, 'data.xlsx'))).office, 'sheet');
		assert.equal((await view.look(session(), join(home, 'old.xls'))).office, 'sheet');
		assert.equal((await view.look(session(), join(home, 'rows.csv'))).kind, 'text');
		assert.match((await view.raw(session(), join(home, '报告.docx'))).type, /wordprocessingml/u);
		assert.match((await view.raw(session(), join(home, 'data.xlsx'))).type, /spreadsheetml/u);
		assert.match((await view.raw(session(), join(home, 'rows.csv'))).type, /^text\/csv/u);
		// A PowerPoint is still not drawn, nor sent.
		assert.equal((await view.look(session(), join(home, '报告.pptx'))).kind, 'binary');
		await assert.rejects(view.raw(session(), join(home, '报告.pptx')), (error) => error.statusCode === 415);
		// Who may read them is as for any file: not from another device, outside the notes.
		await assert.rejects(view.raw(session(), join(home, 'data.xlsx'), { remote: true }), (error) => error.statusCode === 403);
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
		await assert.rejects(view.openable(said, key), (error) => error.statusCode === 403 && error.code === 'secret');
		await assert.rejects(view.look(said, '~/.ssh'), (error) => error.code === 'secret');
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

test('a conversation’s own folder counts as the notes’ even when blog/ is elsewhere (RETAINNOTE_BLOG_DIR): another device may look in it', async () => {
	const top = await realpath(await mkdtemp(join(tmpdir(), 'chat-file-view-')));
	try {
		const notes = join(top, 'notes');
		const blog = join(top, 'elsewhere', 'blog');
		await mkdir(join(notes, 'chats'), { recursive: true });
		await mkdir(blog, { recursive: true });
		const cwd = await createChatWorkspace(blog);
		await writeFile(join(cwd, 'made.ts'), 'export {};\n');
		const view = chatFileView({ notesRoot: notes, blogRoot: blog, chatsRoot: join(notes, 'chats'), home: join(top, 'home') });
		const found = await view.look({ cwd, items: [] }, 'made.ts', { remote: true });
		assert.equal(found.where, 'notes');
		assert.equal(found.shown, 'made.ts');
	} finally {
		await rm(top, { recursive: true, force: true });
	}
});
