import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { startFakeWeb } from '../../src/retainnote/server/web/fixtures/fake-web.mjs';
import { editor, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 剪藏网页 (server/web/): an address asked for, the article there made a page and opened, where it is from in its
// properties; a page with nothing to read said so. The web is a stand-in on this machine (fixtures/fake-web.mjs).

let web: Awaited<ReturnType<typeof startFakeWeb>>;
const blog = () => process.env.RETAINNOTE_BLOG_DIR!;
/** The pages clipped from the stand-in (their `source:` its address). */
const clipped = () => readdirSync(blog()).filter((slug) => {
	try {
		return readFileSync(join(blog(), slug, 'index.md'), 'utf8').includes(`source: "${web.base}/`);
	} catch {
		return false;
	}
});

test.beforeEach(async () => {
	resetFixture();
	web = await startFakeWeb();
});

test.afterEach(async () => {
	for (const slug of clipped()) rmSync(join(blog(), slug), { recursive: true, force: true });
	await web.close();
});

test('剪藏网页: the article at an address made a page and opened, its formulas, table and picture link kept; one that cannot be read, why', async ({ page }) => {
	await openRetainNote(page);
	page.once('dialog', (asked) => {
		expect(asked.type()).toBe('prompt');
		void asked.accept(`${web.base}/moved`);
	});
	await workspaceMenu(page, 'clip-web');
	await expect(page.locator('#breadcrumb-title')).toHaveText('DFT 入门：从 Hohenberg–Kohn 定理说起');
	await expect(page.getByText(/已剪藏「DFT 入门：从 Hohenberg–Kohn 定理说起」（\d+ 字）/u)).toBeVisible();
	await expect(editor(page).getByRole('heading', { name: '能量泛函' })).toBeVisible();
	// (Milkdown draws two <table> for one.)
	await expect(editor(page).locator('table', { hasText: 'ωB97X-D' }).first()).toBeVisible();
	await expect(editor(page).locator('[data-type="math_inline"], .pm-inline-math').first()).toBeVisible();
	await expect(page.locator('#article-list .page-row', { hasText: 'DFT 入门' })).toHaveCount(1);
	const [slug] = clipped();
	const source = readFileSync(join(blog(), slug, 'index.md'), 'utf8');
	expect(source).toContain(`source: "${web.base}/article"`);
	expect(source).toContain('site: "127.0.0.1"');
	expect(source).toContain(`![电子密度](${web.base}/img/density.png)`);
	expect(source).not.toContain('版权所有');

	// Nothing at the address: said why, nothing made.
	page.once('dialog', (asked) => void asked.accept(`${web.base}/missing`));
	await workspaceMenu(page, 'clip-web');
	await expect(page.getByText('没能剪藏：127.0.0.1 上没有这个网页（HTTP 404）')).toBeVisible();
	expect(clipped()).toHaveLength(1);
});
