import assert from 'node:assert/strict';
import test from 'node:test';

import { approvePackageCall } from '../../panels/app-permissions.mjs';

const article = { slug: 'paper', title: 'Paper', source: '# Paper' };
const app = { id: 'pkg-demo', name: 'Demo', permissions: ['article', 'data'] };

test('third-party bridge permissions are checked before confirmation and bind article access to the current page', () => {
	let prompts = 0;
	const confirm = () => { prompts += 1; return true; };
	assert.throws(() => approvePackageCall({ ...app, permissions: [] }, 'article', [], article, confirm), /小程序没有这项权限/u);
	assert.equal(prompts, 0);
	assert.equal(approvePackageCall(app, 'article', [], article, confirm), article);
	assert.equal(prompts, 1);
	assert.throws(() => approvePackageCall({ ...app, permissions: ['run'] }, 'run', [['echo', 'x'], { inArticle: true }], article, confirm), /没有读取当前文章/u);
	assert.equal(approvePackageCall(app, 'toast', ['done'], article, confirm), undefined);
	assert.equal(prompts, 1);
});

test('every declared third-party bridge call requires a one-time confirmation', () => {
	assert.throws(() => approvePackageCall(app, 'data.readJson', ['draft'], null, () => false), /未获批准/u);
	assert.deepEqual(approvePackageCall(app, 'data.readJson', ['draft'], null, () => true), undefined);
});
