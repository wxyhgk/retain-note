import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createPagesCapability } from '../capabilities/pages.mjs';
import { OpenPage } from './open-page.mjs';

const blogRoot = join('/notes', 'blog');
const articles = { list: async () => [{ slug: 'method', title: '方法' }, { slug: 'untitled' }], read: async () => ({ source: '' }) };
const openPage = () => new OpenPage({ articles, blogRoot, articleFolder: (slug) => join(blogRoot, slug) });

test('the page open, as the page said: its title, its file from blog/, the lines selected; none, or one gone, not open', async () => {
	const open = openPage();
	assert.deepEqual(await open.read(), { open: false });
	open.set({ slug: 'method', selection: { start: 3, end: 5, text: '三行' } });
	const read = await open.read();
	assert.equal(read.open, true);
	assert.equal(read.title, '方法');
	assert.equal(read.path, join('method', 'index.md'));
	assert.deepEqual(read.selection, { start: 3, end: 5, text: '三行' });
	assert.equal(read.device, undefined);
	// Another device's: said so. A selection not of lines: none.
	open.set({ slug: 'untitled', selection: { start: 'a' } }, { remote: true });
	assert.deepEqual({ ...(await open.read()), since: undefined }, { open: true, slug: 'untitled', title: 'untitled', path: join('untitled', 'index.md'), selection: null, since: undefined, device: 'remote' });
	open.set({ slug: 'gone' });
	assert.deepEqual(await open.read(), { open: false });
	open.set({ slug: null });
	assert.deepEqual(await open.read(), { open: false });
});

test('an AI reads it as the control /pages/open, read-only', async () => {
	const open = openPage();
	open.set({ slug: 'method' });
	const capabilities = new CapabilityRegistry();
	capabilities.register(createPagesCapability(articles, null, open));
	assert.ok(capabilities.listControls('/pages', { readOnly: true }).some((node) => node.path === '/pages/open' && node.kind === 'state' && !node.writable));
	const read = await capabilities.readControl('/pages/open', { readOnly: true }, { readOnly: true });
	assert.equal(read.slug, 'method');
	assert.equal(read.title, '方法');
});
