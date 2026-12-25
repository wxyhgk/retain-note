import { mkdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { editFixture, fixtureHas, openRetainNote, resetFixture, savedMarkdown, saveStatus, writeFixtureFile } from './retainnote.ts';

// The page's look, from Ramet (PageCover.tsx, EmojiPicker.tsx): a cover from the gallery, a link, or the page's own,
// moved up and down to show the part wanted (heroImagePosition:); the icon picked from a searchable emoji picker (Chinese
// too), loaded only once it is opened.

const PLOT = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
/** Where the looks are kept to be looked at (E2E_SHOTS), when asked. */
const SHOTS = process.env.E2E_SHOTS ?? '';

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n');
}

async function shot(page: Page, scope: Locator, name: string): Promise<void> {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
		// The emoji picker takes the popover's colours as the theme changes (themechange): a moment for it.
		await page.waitForTimeout(150);
		await scope.screenshot({ path: `${SHOTS}/${name}-${scheme}.png`, animations: 'disabled' });
	}
	await page.emulateMedia({ colorScheme: 'light' });
}

const cover = (page: Page) => page.locator('#page-cover');
const coverImage = (page: Page) => page.locator('#page-cover img');

test.beforeEach(() => resetFixture());

test('a cover from the gallery is copied into img/, moved up and down, and where it shows from is kept', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('.page-head').hover();
	await page.locator('#add-cover').click();
	const picker = page.locator('.cover-picker');
	await expect(picker.getByRole('tab', { name: '图库' })).toHaveAttribute('aria-selected', 'true');
	await expect(picker.locator('.cover-picker-gallery button')).toHaveCount(12);
	await expect(picker.locator('.cover-picker-gallery img').first()).toHaveJSProperty('complete', true);
	await shot(page, picker, 'cover-gallery');
	await picker.getByRole('button', { name: '图库封面 冰河湖' }).click();
	await expect(picker).toHaveCount(0);
	await expect(coverImage(page)).toHaveJSProperty('complete', true);
	expect(await coverImage(page).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1920);
	let saved = await save(page);
	expect(saved).toMatch(/^heroImage: "\.\/img\/cover-jokulsarlon\.webp"$/mu);
	// The middle, as a cover is at first: nothing written for it.
	expect(saved).not.toMatch(/^heroImagePosition:/mu);
	expect(fixtureHas('img/cover-jokulsarlon.webp')).toBe(true);
	await expect(coverImage(page)).toHaveCSS('object-position', '50% 50%');

	// 调整位置: dragged down, more of its top shows; 取消 puts it back, 保存位置 keeps it.
	await cover(page).hover();
	await page.locator('#move-cover').click();
	await expect(page.locator('.page-cover-hint')).toBeVisible();
	await shot(page, cover(page), 'cover-moving');
	const box = (await cover(page).boundingBox())!;
	const drag = async (by: number) => {
		await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2 + by, { steps: 6 });
		await page.mouse.up();
	};
	await drag(80);
	const dragged = Number(await cover(page).getAttribute('data-cover-y'));
	expect(dragged).toBeLessThan(50);
	expect(dragged).toBeGreaterThan(0);
	await page.locator('#cancel-cover-position').click();
	await expect(cover(page)).toHaveAttribute('data-cover-y', '50');
	await cover(page).hover();
	await page.locator('#move-cover').click();
	await drag(80);
	const y = Number(await cover(page).getAttribute('data-cover-y'));
	await page.locator('#save-cover-position').click();
	await expect(page.locator('#save-cover-position')).toHaveCount(0);
	saved = await save(page);
	expect(saved).toMatch(new RegExp(`^heroImagePosition: ${y}$`, 'mu'));
	expect(saved).toMatch(/^heroImage: "\.\/img\/cover-jokulsarlon\.webp"\nheroImagePosition: /mu);

	// Opened again: shown from there.
	await page.reload();
	await expect(coverImage(page)).toBeVisible();
	await expect(cover(page)).toHaveAttribute('data-cover-y', String(y));
	await expect(coverImage(page)).toHaveCSS('object-position', `50% ${y}%`);

	// The same cover from the gallery again: the copy in img/ used, not another; another picture shows from its middle.
	await cover(page).hover();
	await page.locator('#change-cover').click();
	await page.getByRole('button', { name: '图库封面 冰河湖' }).click();
	await expect(page.locator('.cover-picker')).toHaveCount(0);
	saved = await save(page);
	expect(fixtureHas('img/cover-jokulsarlon-1.webp') || fixtureHas('img/cover-jokulsarlon (1).webp')).toBe(false);
	expect(saved).not.toMatch(/^heroImagePosition:/mu);

	// Removed: the cover and where it showed from both gone.
	await cover(page).hover();
	await page.locator('#move-cover').click();
	await drag(-60);
	await page.locator('#save-cover-position').click();
	expect(await save(page)).toMatch(/^heroImagePosition: /mu);
	await cover(page).hover();
	await page.locator('#remove-cover').click();
	await expect(cover(page)).toBeHidden();
	saved = await save(page);
	expect(saved).not.toMatch(/^heroImage:/mu);
	expect(saved).not.toMatch(/^heroImagePosition:/mu);
});

test('a page from before, its cover with no position: shown from the middle', async ({ page }) => {
	writeFixtureFile('img/cover.png', PLOT);
	editFixture((markdown) => markdown.replace(/^draft: true$/mu, 'draft: true\nheroImage: ./img/cover.png'));
	await openRetainNote(page);
	await expect(coverImage(page)).toBeVisible();
	await expect(cover(page)).toHaveAttribute('data-cover-y', '50');
	await expect(coverImage(page)).toHaveCSS('object-position', '50% 50%');
	// One written by hand at the top: shown from its top.
	editFixture((markdown) => markdown.replace(/^heroImage: \.\/img\/cover\.png$/mu, 'heroImage: ./img/cover.png\nheroImagePosition: 0'));
	await page.reload();
	await expect(cover(page)).toHaveAttribute('data-cover-y', '0');
	await expect(coverImage(page)).toHaveCSS('object-position', '50% 0%');
});

test.describe('a cover from a link', () => {
	let server: Server;
	let base = '';
	test.beforeAll(async () => {
		server = createServer((request, response) => {
			if (request.url === '/photos/harbour.png') {
				response.writeHead(200, { 'content-type': 'image/png' });
				response.end(PLOT);
			} else {
				response.writeHead(404).end();
			}
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	test.afterAll(() => new Promise<void>((done) => server.close(() => done())));

	test('is downloaded into img/; one that is not an address is refused', async ({ page }) => {
		await openRetainNote(page);
		await page.locator('.page-head').hover();
		await page.locator('#add-cover').click();
		await page.getByRole('tab', { name: '链接' }).click();
		const link = page.getByRole('textbox', { name: '图片链接' });
		await link.fill('not a link');
		await link.press('Enter');
		await expect(page.locator('.cover-picker-status.is-error')).toHaveText('要一个 http(s) 开头的图片链接');
		await link.fill(`${base}/photos/harbour.png`);
		await page.getByRole('button', { name: '使用' }).click();
		await expect(page.locator('.cover-picker')).toHaveCount(0);
		await expect(coverImage(page)).toHaveJSProperty('complete', true);
		expect(await coverImage(page).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(480);
		expect(await save(page)).toMatch(/^heroImage: "\.\/img\/harbour\.png"$/mu);
		expect(fixtureHas('img/harbour.png')).toBe(true);
	});
});

test('the icon from the emoji picker: loaded once opened, searched in Chinese and English, kept as 最近使用', async ({ page }) => {
	const asked: string[] = [];
	page.on('request', (request) => {
		if (/emoji-mart|emoji-zh|native\.json/u.test(request.url())) asked.push(request.url());
	});
	await openRetainNote(page);
	// Not loaded with the page.
	expect(asked).toEqual([]);

	await page.locator('.page-head').hover();
	await page.locator('#add-icon').click();
	const picker = page.locator('.icon-picker');
	const search = picker.locator('em-emoji-picker input[type=search]');
	await expect(search).toBeVisible();
	expect(asked.length).toBeGreaterThan(0);
	await expect(picker.locator('em-emoji-picker .category[data-id="people"]')).toBeVisible();
	await shot(page, picker, 'icon-picker');
	// 「箭」 finds 🚀 (火箭): the Chinese words, each from any of its characters.
	await search.fill('箭');
	await expect(picker.locator('em-emoji-picker button[aria-label="🚀"]').first()).toBeVisible();
	await shot(page, picker, 'icon-picker-search');
	await picker.locator('em-emoji-picker button[aria-label="🚀"]').first().click();
	await expect(picker).toHaveCount(0);
	await expect(page.locator('#page-icon')).toHaveText('🚀');
	expect(await save(page)).toMatch(/^icon: "🚀"$/mu);
	// Where the icon shows: the tree.
	await expect(page.locator('.page-row.active .page-icon')).toHaveText('🚀');

	// Again: 🚀 among 最近使用; English found too.
	await page.locator('#page-icon').click();
	await expect(picker.locator('em-emoji-picker .category[data-id="frequent"] button[aria-label="🚀"]')).toBeVisible();
	await search.fill('microscope');
	await picker.locator('em-emoji-picker button[aria-label="🔬"]').first().click();
	await expect(page.locator('#page-icon')).toHaveText('🔬');

	// Typed: the first emoji of what was typed, a family of several code points whole.
	await page.locator('#page-icon').click();
	await page.getByRole('textbox', { name: '自己的图标' }).fill('👨‍👩‍👧 一家');
	await page.getByRole('textbox', { name: '自己的图标' }).press('Enter');
	await expect(page.locator('#page-icon')).toHaveText('👨‍👩‍👧');
	expect(await save(page)).toMatch(/^icon: "👨‍👩‍👧"$/mu);
});
