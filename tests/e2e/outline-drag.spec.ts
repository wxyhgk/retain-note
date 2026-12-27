import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, saveStatus, savedMarkdown } from './retainnote.ts';

// The outline at the editor's right edge, as SiYuan's: a heading dragged in it takes all under it along; dropped
// between two headings it goes there at their level, onto one it goes under it a level lower, its sub-headings too.
// Its menu makes it a level higher or lower. One undo puts it back.

test.beforeEach(() => resetFixture());

const SECTIONS = '\n## 甲节\n\n甲的字。\n\n### 甲一\n\n甲一的字。\n\n## 乙节\n\n乙的字。\n\n## 丙节\n\n丙的字。\n';

/** The article's headings, as `## 甲节`. */
const headings = (page: Page) =>
	editor(page)
		.locator(':scope > h1, :scope > h2, :scope > h3, :scope > h4')
		.evaluateAll((found) => found.map((heading) => `${'#'.repeat(Number(heading.tagName[1]))} ${heading.textContent?.trim()}`));

/** The outline opened (pointed at), and its entry for `text`. */
async function entry(page: Page, text: string) {
	await page.locator('#editor-outline .outline-marks').hover();
	const found = page.locator('#editor-outline a.outline-item', { hasText: new RegExp(`^${text}$`, 'u') });
	await expect(found).toBeVisible();
	return found;
}

/** `from` dragged by the pointer onto `to`, `at` of the way down it (its upper edge: above it; its middle: into it). */
async function drag(page: Page, from: string, to: string, at: number) {
	// The outline is drawn a moment after the article changes (an undo): measured before, `to` is where another heading comes.
	const order = (await headings(page)).map((heading) => heading.replace(/^#+ /u, ''));
	await expect(page.locator('#editor-outline a.outline-item')).toHaveText(order);
	const source = (await (await entry(page, from)).boundingBox())!;
	const target = (await (await entry(page, to)).boundingBox())!;
	await page.mouse.move(source.x + 60, source.y + source.height / 2);
	await page.mouse.down();
	await page.mouse.move(target.x + 60, target.y + target.height * at, { steps: 6 });
	await page.mouse.move(target.x + 61, target.y + target.height * at, { steps: 2 });
	await page.mouse.up();
}

test('a heading dragged in the outline moves with its section; onto another it goes under it; its menu changes its level; one undo each', async ({ page }) => {
	appendToFixture(SECTIONS);
	await openRetainNote(page);
	await expect.poll(() => headings(page)).toEqual(['## 甲节', '### 甲一', '## 乙节', '## 丙节']);

	// 甲节 (with 甲一 and their words) between 乙节 and 丙节: dropped on the upper edge of 丙节.
	await drag(page, '甲节', '丙节', 0.1);
	await expect.poll(() => headings(page)).toEqual(['## 乙节', '## 甲节', '### 甲一', '## 丙节']);
	await expect(editor(page).locator(':scope > p', { hasText: '甲一的字。' })).toHaveCount(1);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('## 乙节\n\n乙的字。\n\n## 甲节\n\n甲的字。\n\n### 甲一\n\n甲一的字。\n\n## 丙节');
	// One undo: as it was.
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => headings(page)).toEqual(['## 甲节', '### 甲一', '## 乙节', '## 丙节']);

	// 丙节 onto 乙节: under it, a level lower.
	await drag(page, '丙节', '乙节', 0.5);
	await expect.poll(() => headings(page)).toEqual(['## 甲节', '### 甲一', '## 乙节', '### 丙节']);

	// Its menu: 升一级, back to a ## of its own.
	await (await entry(page, '丙节')).click({ button: 'right' });
	await page.getByRole('menuitem', { name: /升一级/u }).click();
	await expect.poll(() => headings(page)).toEqual(['## 甲节', '### 甲一', '## 乙节', '## 丙节']);
	// 降一级 on 甲节: 甲一 goes down with it.
	await (await entry(page, '甲节')).click({ button: 'right' });
	await page.getByRole('menuitem', { name: /降一级/u }).click();
	await expect.poll(() => headings(page)).toEqual(['### 甲节', '#### 甲一', '## 乙节', '## 丙节']);
});

test('a click on an outline entry still goes to its heading', async ({ page }) => {
	appendToFixture(SECTIONS + Array.from({ length: 60 }, (_, index) => `\n填充 ${index + 1}。\n`).join(''));
	await openRetainNote(page);
	await (await entry(page, '丙节')).click();
	await expect(editor(page).locator('h2', { hasText: '丙节' })).toBeInViewport();
	await expect(page.locator('#editor-outline a[aria-current]')).toHaveText('丙节');
});
