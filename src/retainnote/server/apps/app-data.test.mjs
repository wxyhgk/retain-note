import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AppData } from './app-data.mjs';

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-app-data-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return { root, data: new AppData(join(root, 'app-data')) };
}

test('app data persists across host instances and keeps JSON and binary bytes with per-app names', async (t) => {
	const { root, data } = await fixture(t);
	assert.equal(await data.readJson('one', 'state.json'), null);
	const value = { filter: '样品', rows: [1, 2] };
	const saved = await data.writeJson('one', 'state.json', value, null);
	const bytes = Buffer.from([0, 128, 255]);
	const file = await data.writeFile('one', 'raw.bin', bytes, null);
	const reopened = new AppData(join(root, 'app-data'));
	assert.deepEqual(await reopened.readJson('one', 'state.json'), { value, ...saved });
	assert.deepEqual(await reopened.readFile('one', 'raw.bin'), { bytes, ...file });
	assert.equal(await reopened.readJson('two', 'state.json'), null);
	await reopened.writeJson('two', 'state.json', null, null);
	assert.deepEqual(await reopened.readJson('one', 'state.json'), { value, ...saved });
});

test('app data diagnostics list file names and sizes without reading file contents', async (t) => {
	const { data } = await fixture(t);
	await data.writeJson('one', 'state.json', { private: 'value' }, null);
	await data.writeFile('one', 'report.bin', Buffer.from([0, 1, 2]), null);
	assert.deepEqual(await data.list('one'), [
		{ name: 'report.bin', size: 3, kind: 'file' },
		{ name: 'state.json', size: 19, kind: 'json' },
	]);
	assert.deepEqual(await data.list('empty'), []);
});

test('only one concurrent revision-matched write wins and a stale write leaves the winner intact', async (t) => {
	const { data } = await fixture(t);
	const { revision } = await data.writeJson('one', 'state.json', { count: 0 }, null);
	const attempts = await Promise.allSettled([1, 2].map((count) => data.writeJson('one', 'state.json', { count }, revision)));
	const winner = attempts.findIndex(({ status }) => status === 'fulfilled');
	assert.ok(winner >= 0);
	assert.equal(attempts[1 - winner].status, 'rejected');
	assert.equal(attempts[1 - winner].reason.code, 'changed');
	await assert.rejects(data.writeJson('one', 'state.json', { count: 3 }, null), { code: 'changed' });
	assert.deepEqual(await data.readJson('one', 'state.json'), { value: { count: winner + 1 }, ...attempts[winner].value });
});

test('app data rejects traversal, linked directories and linked files', async (t) => {
	const { root, data } = await fixture(t);
	await assert.rejects(data.readJson('../other', 'state.json'), { statusCode: 400 });
	await assert.rejects(data.writeJson('one', '../other/state.json', {}, null), { statusCode: 400 });
	await data.writeJson('one', 'state.json', {}, null);
	const outsideFile = join(root, 'outside.json');
	await writeFile(outsideFile, '{}');
	await symlink(outsideFile, join(root, 'app-data', 'one', 'linked.json'));
	await link(outsideFile, join(root, 'app-data', 'one', 'hard.json'));
	await symlink(root, join(root, 'app-data', 'two'));
	await mkdir(join(root, 'other'));
	await symlink(join(root, 'other'), join(root, 'linked-root'));
	await assert.rejects(new AppData(join(root, 'linked-root')).writeJson('one', 'state.json', {}, null), { statusCode: 400 });
	await assert.rejects(data.writeJson('two', 'state.json', {}, null), { statusCode: 400 });
	for (const name of ['linked.json', 'hard.json']) {
		await assert.rejects(data.readJson('one', name), { statusCode: 400 });
		await assert.rejects(data.writeJson('one', name, {}, null), { statusCode: 400 });
	}
});
