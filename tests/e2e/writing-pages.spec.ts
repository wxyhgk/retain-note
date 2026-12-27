import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { editor, removeArticle, writeArticle } from './retainnote.ts';
import { bodyOf, caretAt, copied, openPage, pasteHere, save, selectTried } from './writing/page.ts';

/** Pages moved about from what is written in them: a page block cut and pasted in another page, a page dragged in from the tree. docs/writing/pages.md. */
const [FROM, TO, UNDER] = ['writing-from', 'writing-to', 'writing-under'] as const;
const front = (title: string, parent = '') => `---\ntitle: '${title}'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n${parent && `parent: ${parent}\n`}---\n\n`;
const parentOf = (slug: string) => /^parent: *["']?([\w-]*)/mu.exec(readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md'), 'utf8'))?.[1] ?? '';
const LINK = `[写作丙页](/blog/${UNDER}/)`;
const row = (page: Page, title: string) => page.locator('#article-list .page-row', { hasText: title });

const clean = () => [UNDER, TO, FROM].forEach((slug) => removeArticle(slug));
test.beforeEach(() => {
	clean();
	writeArticle(FROM, `${front('写作甲页')}开头。\n\n${LINK}\n\n结尾。\n`);
	writeArticle(TO, `${front('写作乙页')}乙页正文。\n\n乙页第二段。\n`);
	writeArticle(UNDER, `${front('写作丙页', FROM)}丙页正文。\n`);
});
test.afterEach(clean);

async function pasteIn(page: Page, data: Record<string, string>): Promise<void> {
	await row(page, '写作乙页').click();
	await caretAt(page, '乙页正文。');
	await page.keyboard.press('Enter');
	await pasteHere(page, data);
	await expect(editor(page).getByText('写作丙页')).toBeVisible();
}

test('a page block cut and pasted in another page: its page goes under that one, its block there once', async ({ page }) => {
	await openPage(page, FROM);
	await selectTried(page);
	const data = await copied(page, 'x');
	await save(page, FROM);
	await pasteIn(page, data);
	await expect.poll(() => parentOf(UNDER)).toBe(TO);
	await expect.poll(() => bodyOf(TO)).toBe(`乙页正文。\n\n${LINK}\n\n乙页第二段。\n`);
	expect(bodyOf(FROM)).toBe('开头。\n\n结尾。\n');
	await expect(row(page, '写作丙页')).toHaveCSS('--depth', '1');
	// Written on after: nothing changed under it.
	await caretAt(page, '乙页第二段。');
	await page.keyboard.type('接着写。');
	await save(page, TO);
	expect(bodyOf(TO)).toBe(`乙页正文。\n\n${LINK}\n\n乙页第二段。接着写。\n`);
});

test('a page block cut in another window, its cut saved only after the paste: its page goes under that one all the same', async ({ page, context }) => {
	await openPage(page, FROM);
	await selectTried(page);
	const data = await copied(page, 'x');
	const other = await context.newPage();
	await openPage(other, TO);
	await caretAt(other, '乙页正文。');
	await other.keyboard.press('Enter');
	await pasteHere(other, data);
	await expect(editor(other).getByText('写作丙页')).toBeVisible();
	// Read once already by then, mostly (a page left for another window may have saved by itself: the same comes of it).
	await other.waitForTimeout(500);
	await save(page, FROM);
	await expect.poll(() => parentOf(UNDER)).toBe(TO);
	await expect.poll(() => bodyOf(FROM)).toBe('开头。\n\n结尾。\n');
	await expect.poll(() => bodyOf(TO)).toBe(`乙页正文。\n\n${LINK}\n\n乙页第二段。\n`);
});

test('a page block copied, or cut and put back before the paste: its page stays where it is', async ({ page }) => {
	await openPage(page, FROM);
	await selectTried(page);
	const data = await copied(page, 'x');
	await page.keyboard.press('ControlOrMeta+z');
	await save(page, FROM);
	await pasteIn(page, data);
	await save(page, TO);
	await page.waitForTimeout(500);
	expect(parentOf(UNDER)).toBe(FROM);
	expect(bodyOf(FROM)).toContain(LINK);
	expect(bodyOf(TO)).toContain(LINK);
});

test('a page dragged from the tree into the text: a page block where it is let go, one step to undo; the page not moved', async ({ page }) => {
	await openPage(page, TO);
	const drag = async (title: string) => {
		const from = (await row(page, title).boundingBox())!;
		const to = (await editor(page).getByText('乙页第二段。').boundingBox())!;
		await page.mouse.move(from.x + 40, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + 60, from.y + from.height / 2 + 6, { steps: 4 });
		await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 12 });
	};
	await drag('写作丙页');
	await expect(page.getByText('松手放一个页面链接')).toBeVisible();
	await page.mouse.up();
	await expect(page.getByText('松手放一个页面链接')).toHaveCount(0);
	expect(await save(page, TO)).toBe(`乙页正文。\n\n乙页第二段。\n\n${LINK}\n`);
	expect(parentOf(UNDER)).toBe(FROM);
	await page.keyboard.press('ControlOrMeta+z');
	expect(await save(page, TO)).toBe('乙页正文。\n\n乙页第二段。\n');
	// Not a link to the page it is in.
	await drag('写作乙页');
	await page.mouse.up();
	expect(await save(page, TO)).toBe('乙页正文。\n\n乙页第二段。\n');
});

test('written at once after another page is pressed, that one slow to come: nothing goes into the page left', async ({ page }) => {
	await openPage(page, TO);
	await page.route(`**/api/retainnote/articles/${UNDER}*`, async (route) => {
		await new Promise((done) => setTimeout(done, 1000));
		await route.continue();
	});
	await row(page, '写作丙页').click();
	// A moment after the press, as a hand is: the page is let go of once that press is over (main.ts `leaving`).
	await expect(page.locator('.editor-scroll')).toHaveJSProperty('inert', true);
	const text = (await editor(page).getByText('乙页第二段。').boundingBox())!;
	await page.mouse.click(text.x + 20, text.y + text.height / 2);
	await page.keyboard.type('写给丙的');
	await expect(editor(page).getByText('丙页正文。')).toBeVisible();
	await caretAt(page, '丙页正文。');
	await page.keyboard.type('接着写。');
	expect(await save(page, UNDER)).toBe('丙页正文。接着写。\n');
	expect(bodyOf(TO)).toBe('乙页正文。\n\n乙页第二段。\n');
});
