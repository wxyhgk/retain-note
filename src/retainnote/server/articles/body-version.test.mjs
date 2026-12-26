import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rename, rm, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { ArticleRepository } from './article-repository.mjs';

test('window stamps distinguish changed text, molecule views and replacement folders, ignoring unrelated pages', async t => {
	const root = await mkdtemp(join(tmpdir(), 'rn-body-version-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const path = join(root, 'note');
	const markdown = join(path, 'index.md');
	const body = '---\ntitle: Test\ndescription: ""\npubDate: 2026-10-01\ndraft: true\n---\n\nFirst\n';
	await mkdir(path);
	await writeFile(markdown, body);
	const articles = new ArticleRepository(root);
	const first = await articles.read('note', { forWindow: true });
	assert.match(first.bodyStamp, /^[a-f0-9]{64}$/u);
	assert.ok(first.pageIdentity);
	assert.equal((await articles.read('note')).bodyStamp, undefined);
	const version = () => articles.bodyVersion('note');
	await mkdir(join(root, 'other'));
	await writeFile(join(root, 'other', 'index.md'), body);
	assert.deepEqual(await version(), { stamp: first.bodyStamp, identity: first.pageIdentity });
	await writeFile(markdown, body.replace('First', 'Other'));
	await utimes(markdown, 1, 1);
	const edited = await version();
	assert.notEqual(edited.stamp, first.bodyStamp);
	assert.equal(edited.identity, first.pageIdentity);
	await writeFile(join(path, 'article.views.json'), '{}');
	assert.notEqual((await version()).stamp, edited.stamp);
	await rename(path, join(root, 'previous'));
	await assert.rejects(version(), { statusCode: 404 });
	await rename(join(root, 'other'), path);
	const now = await version();
	assert.notEqual(now.identity, first.pageIdentity);
	assert.notEqual(now.stamp, first.bodyStamp);
	const next = { source: body + 'new text', expectedRevision: first.revision };
	await assert.rejects(articles.save('note', { ...next, expectedIdentity: first.pageIdentity }), { code: 'page-replaced' });
	await assert.rejects(articles.save('note', { ...next, expectedIdentity: now.identity }, {
		before: async () => {
			await rename(path, join(root, 'another'));
			await mkdir(path);
			await writeFile(markdown, body);
		},
	}), { code: 'page-replaced' });
	assert.equal((await articles.read('note')).source, body);
	await assert.rejects(articles.bodyVersion('../other'), { statusCode: 400 });
});
