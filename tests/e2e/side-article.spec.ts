import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

import { editFixture, editor, openRetainNote, removeArticle, resetFixture, slug, writeArticle, writeFixtureFile } from './retainnote.ts';

// 在旁边打开: another page (or the same) in a column beside the article open, read only (wiring/side-article.ts): its
// formulas drawn with its own macros, its pictures with its own sizes; swapped into the middle, closed, there again
// after a reload (`?beside=`), found in with ⌘F.

const OTHER = 'side-other';
const item = (page: Page, title: string) => page.locator('.page-item', { has: page.locator('.page-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
const pane = (page: Page) => page.locator('.side-article');
const sideEditor = (page: Page) => pane(page).locator('.milkdown .ProseMirror');

/** A PNG `width` × `height`, one gray. */
function png(width: number, height: number): Buffer {
	const crc = (bytes: Buffer) => {
		let c = ~0;
		for (const byte of bytes) {
			c ^= byte;
			for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
		}
		return ~c >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc(body));
		return Buffer.concat([length, body, sum]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 0, 0, 0, 0], 8);
	const rows = Buffer.alloc((width + 1) * height, 0x88);
	for (let row = 0; row < height; row += 1) rows[row * (width + 1)] = 0;
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The other page: its own macro `\V` (B, not the fixture's A), its own `./img/p.png` (a different size), a book's worth of `extra`. */
function writeOther(extra = ''): void {
	writeArticle(OTHER, `---\ntitle: '旁边那篇'\ndescription: '对照用'\npubDate: '2026-11-30'\ntags: []\ndraft: true\nmacros:\n  V: \\mathbf{B}\n---\n\n旁边的段落，公式 $\\V_2$。\n\n$$\n\\V = 2\n$$\n\n## 旁边的小节\n\n![另一张](./img/p.png)\n\n旁边独有的词：琥珀色。\n${extra}`);
	mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'img'), { recursive: true });
	mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets'), { recursive: true });
	writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'img', 'p.png'), png(120, 40));
}

test.beforeEach(() => {
	resetFixture();
	removeArticle(OTHER);
	// The fixture's own macro `\V` (A) and picture `./img/p.png` (300 × 90).
	editFixture((markdown) => markdown.replace('draft: true\n', 'draft: true\nmacros:\n  V: \\mathbf{A}\n') + '\n主编辑区的公式 $\\V_1$。\n\n![这一张](./img/p.png)\n');
	writeFixtureFile('img/p.png', png(300, 90));
});

test.afterEach(() => removeArticle(OTHER));

/** Opens the other page beside the fixture, from its menu in the tree. */
async function openBeside(page: Page): Promise<void> {
	await item(page, '旁边那篇').locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在旁边打开' }).click();
	await expect(sideEditor(page)).toContainText('旁边的段落');
}

test('opened beside from the tree: read only, its own macros and picture sizes; the address says so', async ({ page }) => {
	writeOther();
	await openRetainNote(page);
	await openBeside(page);
	await expect(pane(page).locator('.side-article-name')).toHaveText('旁边那篇');
	await expect(pane(page).locator('.side-article-title')).toHaveText('旁边那篇');
	expect(new URL(page.url()).searchParams.get('beside')).toBe(OTHER);
	expect(new URL(page.url()).searchParams.get('article')).toBe(slug);

	// Each article's `\V`: A in the middle, B beside it; no error either side.
	const mainFormula = editor(page).locator('.pm-inline-math', { hasText: 'A' });
	await expect(mainFormula.locator('.mathbf')).toHaveText('A');
	await expect(sideEditor(page).locator('.pm-inline-math .mathbf')).toHaveText('B');
	await expect(sideEditor(page).locator('.pm-display-math .mathbf')).toHaveText('B');
	await expect(sideEditor(page).locator('.katex-error, .is-error')).toHaveCount(0);
	await expect(editor(page).locator('.katex-error, .pm-inline-math.is-error')).toHaveCount(0);

	// Each article's picture its own size, kept before it is loaded.
	const size = (image: ReturnType<Page['locator']>) => image.evaluate((img: HTMLImageElement) => [img.getAttribute('width'), img.getAttribute('height')]);
	expect(await size(editor(page).locator('img[data-path="./img/p.png"]'))).toEqual(['300', '90']);
	expect(await size(sideEditor(page).locator('img[data-path="./img/p.png"]'))).toEqual(['120', '40']);
	// And loaded from its own folder.
	await sideEditor(page).locator('img[data-path="./img/p.png"]').scrollIntoViewIfNeeded();
	await expect.poll(() => sideEditor(page).locator('img[data-path="./img/p.png"]').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(120);

	// Read only: typed into, nothing changes; it is not editable; selected and copied from all the same.
	await expect(sideEditor(page)).toHaveAttribute('contenteditable', 'false');
	const before = await sideEditor(page).textContent();
	await sideEditor(page).getByText('旁边独有的词').click();
	await page.keyboard.type('不该出现');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Backspace');
	await expect(sideEditor(page)).not.toContainText('不该出现');
	expect(await sideEditor(page).textContent()).toBe(before);
	await expect(pane(page).locator('.milkdown-block-handle[data-show="true"]')).toHaveCount(0);
	await sideEditor(page).getByText('旁边独有的词').dblclick();
	expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(0);
	// The article open still takes what is typed.
	await editor(page).getByText('主编辑区的公式').click();
	await page.keyboard.press('End');
	await page.keyboard.type('写在左边');
	await expect(editor(page)).toContainText('写在左边');
	await expect(sideEditor(page)).not.toContainText('写在左边');
});

test('换成主编辑区 swaps the two; × closes it; a reload keeps it; the same page beside itself', async ({ page }) => {
	writeOther();
	await openRetainNote(page);
	await openBeside(page);

	// Swapped: the other page in the middle (the address follows), the fixture beside it.
	await pane(page).locator('.side-article-to-main').click();
	await expect(editor(page)).toContainText('旁边的段落');
	await expect.poll(() => new URL(page.url()).searchParams.get('article')).toBe(OTHER);
	await expect(sideEditor(page)).toContainText('开头段落');
	expect(new URL(page.url()).searchParams.get('beside')).toBe(slug);
	// Still each its own macros, now the other way round.
	await expect(editor(page).locator('.pm-display-math .mathbf')).toHaveText('B');
	await expect(sideEditor(page).locator('.pm-inline-math .mathbf').last()).toHaveText('A');

	// Loaded again: both where they were.
	await page.reload();
	await expect(editor(page)).toContainText('旁边的段落');
	await expect(sideEditor(page)).toContainText('开头段落');

	// Closed: the article open alone, the address without it.
	await pane(page).locator('.side-article-close').click();
	await expect(pane(page)).toBeHidden();
	await expect.poll(() => new URL(page.url()).searchParams.get('beside')).toBeNull();
	await page.reload();
	await expect(editor(page)).toContainText('旁边的段落');
	await expect(pane(page)).toBeHidden();

	// The same page beside itself, to compare one part with another.
	await item(page, '旁边那篇').locator('.page-row').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在旁边打开' }).click();
	await expect(sideEditor(page)).toContainText('旁边的段落');
	await expect(pane(page).locator('.side-article-name')).toHaveText('旁边那篇');
	await expect(editor(page)).toContainText('旁边的段落');
	expect(new URL(page.url()).searchParams.get('beside')).toBe(OTHER);
});

test('a page link: its right-click opens it beside; ⌘K opens one beside with ⌘↵; changed on disk, shown anew', async ({ page }) => {
	writeOther();
	editFixture((markdown) => `${markdown}\n见 [旁边那篇](/blog/${OTHER}/)。\n`);
	await openRetainNote(page);
	await editor(page).locator(`a[href="/blog/${OTHER}/"]`).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在旁边打开' }).click();
	await expect(sideEditor(page)).toContainText('旁边的段落');
	// The article open is still the fixture.
	expect(new URL(page.url()).searchParams.get('article')).toBe(slug);
	await pane(page).locator('.side-article-close').click();

	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('旁边那篇');
	await expect(page.locator('#quick-find-dialog .quick-find-title').first()).toContainText('旁边那篇');
	await page.keyboard.press('ControlOrMeta+Enter');
	await expect(sideEditor(page)).toContainText('旁边的段落');
	await expect(editor(page)).toContainText('开头段落');

	// Written on disk (an AI, another editor): shown as it is now.
	writeOther('\n磁盘上新写的一段。\n');
	await expect(sideEditor(page)).toContainText('磁盘上新写的一段');
});

test('⌘F finds in the page beside when the keys were last there, in the article open otherwise', async ({ page }) => {
	writeOther();
	await openRetainNote(page);
	await openBeside(page);
	await sideEditor(page).getByText('旁边的段落').click();
	await page.keyboard.press('ControlOrMeta+f');
	const bar = pane(page).locator('.find-bar');
	await expect(bar).toBeVisible();
	await bar.locator('input').first().fill('琥珀色');
	await expect(bar.locator('.find-count')).toHaveText('1/1');
	await expect(sideEditor(page).locator('.pm-find-match, .find-match').first()).toBeVisible();
	// Nothing to replace in a page only read.
	await expect(bar.getByRole('button', { name: '替换这一处' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(bar).toBeHidden();

	// Back in the article open: its own find bar.
	await editor(page).getByText('开头段落').click();
	await page.keyboard.press('ControlOrMeta+f');
	await expect(page.locator('#find-query')).toBeFocused();
	await expect(bar).toBeHidden();
});

test('the plugins\' blocks beside it are its own: a widget\'s file from its folder, a comparison of its files', async ({ page }) => {
	const block = '\n```widget title="模块"\n@file ./assets/w.html\n```\n\n```compare\n@file ./assets/r.xyz\n@file ./assets/t.xyz\n```\n';
	editFixture((markdown) => markdown + block);
	writeFixtureFile('assets/w.html', '<p id="out">左边的模块</p>');
	writeOther(block);
	writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'w.html'), '<p id="out">右边的模块</p>');
	await openRetainNote(page);
	await openBeside(page);
	// The fixture's blocks are far down it: drawn as they come near.
	await page.locator('.editor-panel .editor-scroll').evaluate((scroller) => scroller.scrollTo(0, scroller.scrollHeight));
	await expect(editor(page).locator('.note-compare')).toHaveAttribute('data-compare-slug', slug);
	await expect(sideEditor(page).locator('.note-compare')).toHaveAttribute('data-compare-slug', OTHER);
	await sideEditor(page).locator('.note-widget').scrollIntoViewIfNeeded();
	// Nothing in it runs: drawn in the page (widget-native.spec.ts), each from its own article's folder.
	await expect(sideEditor(page).locator('.note-widget-static #out')).toHaveText('右边的模块');
	await editor(page).locator('.note-widget').scrollIntoViewIfNeeded();
	await expect(editor(page).locator('.note-widget-static #out')).toHaveText('左边的模块');
});

test('a link to a page in the column opens there: the window stays', async ({ page }) => {
	writeOther(`\n[回到夹具](/blog/${slug}/)\n`);
	await openRetainNote(page);
	await openBeside(page);
	await sideEditor(page).locator('a[href]', { hasText: '回到夹具' }).click();
	await expect.poll(() => new URL(page.url()).searchParams.get('beside')).toBe(slug);
	await expect(sideEditor(page)).toContainText('主编辑区的公式');
	expect(new URL(page.url()).pathname).toMatch(/^\/retainnote/u);
});
