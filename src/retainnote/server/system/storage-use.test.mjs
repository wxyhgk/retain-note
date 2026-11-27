import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { BIGGEST, storageUse } from './storage-use.mjs';

function files(root, list) {
	for (const [path, size] of Object.entries(list)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), 'x'.repeat(size));
	}
}

test('the space taken, by kind, and the biggest files, each counted once', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'storage-use-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	files(root, {
		'blog/first/index.md': 100,
		'blog/first/article.views.json': 10,
		'blog/first/img/a.png': 5000,
		'blog/first/assets/data/run.log': 3000,
		'blog/first/ai/history/1.md': 400,
		'blog/second/index.md': 50,
		'blog/.retainnote-cache/text-index.json': 700,
		'blog/Not-A-Page/x.md': 9999,
		'chats/one/conversation.json': 800,
		'apps/tool/index.html': 60,
		'repos/r/.git/HEAD': 20,
		'.retainnote-trash/2026-first/img/old.png': 2000,
		'drive/.retainnote-text/paper.txt': 900,
		'code/.retainnote-cache/client/main.js': 1200,
	});
	// Not followed: a link to elsewhere.
	symlinkSync(join(root, 'chats'), join(root, 'blog', 'first', 'assets', 'link'));

	const use = await storageUse({
		blogRoot: join(root, 'blog'),
		chatsRoot: join(root, 'chats'),
		appsRoot: join(root, 'apps'),
		reposRoot: join(root, 'repos'),
		trashRoot: join(root, '.retainnote-trash'),
		notesCaches: [join(root, 'blog', '.retainnote-cache'), join(root, 'blog', '.studio-cache')],
		driveText: join(root, 'drive', '.retainnote-text'),
		codeCaches: [join(root, 'code', '.retainnote-cache'), join(root, 'blog', '.retainnote-cache')],
	});
	const by = Object.fromEntries(use.kinds.map((kind) => [kind.kind, [kind.size, kind.files]]));
	assert.deepEqual(by, {
		pages: [160, 3],
		attachments: [8000, 2],
		history: [400, 1],
		chats: [800, 1],
		apps: [60, 1],
		repos: [20, 1],
		trash: [2000, 1],
		'notes-cache': [700, 1],
		'drive-text': [900, 1],
		'code-cache': [1200, 1],
	});
	assert.equal(use.kinds[0].kind, 'attachments');
	assert.equal(use.total, 14240);
	assert.equal(use.files, 13);
	assert.equal(use.cut, false);
	assert.deepEqual(use.biggest.slice(0, 3), [
		{ kind: 'attachments', path: 'first/img/a.png', size: 5000 },
		{ kind: 'attachments', path: 'first/assets/data/run.log', size: 3000 },
		{ kind: 'trash', path: '2026-first/img/old.png', size: 2000 },
	]);
});

test('only the biggest few are listed; nothing there is nothing taken', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'storage-use-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const many = {};
	for (let index = 1; index <= BIGGEST + 5; index += 1) many[`chats/c${index}.json`] = index;
	files(root, many);
	const use = await storageUse({ blogRoot: join(root, 'blog'), chatsRoot: join(root, 'chats'), appsRoot: null, reposRoot: join(root, 'repos'), trashRoot: join(root, 'trash'), notesCaches: [], driveText: null, codeCaches: [] });
	assert.equal(use.biggest.length, BIGGEST);
	assert.equal(use.biggest[0].path, `c${BIGGEST + 5}.json`);
	assert.equal(use.biggest.at(-1).size, 6);
	assert.deepEqual(use.kinds, [{ kind: 'chats', size: ((BIGGEST + 5) * (BIGGEST + 6)) / 2, files: BIGGEST + 5 }]);
});
