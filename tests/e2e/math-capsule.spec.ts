import { expect, test, type Page } from '@playwright/test';

import { caretAfter, displayFormulas, editor, inlineFormulas, openRetainNote, popup, popupInput, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

/**
 * Formulas written as ArcMD writes them: an inline formula being written stays drawn in its line (the capsule), its
 * source in a bar under it; `$$` lines becoming formula blocks, and the keys that leave one.
 */

test.beforeEach(async ({ page }) => {
	resetFixture();
	await openRetainNote(page);
});

const bar = (page: Page) => editor(page).locator('.pm-math-bar');
const capsule = (page: Page) => editor(page).locator('.pm-math-capsule');
const first = (page: Page) => editor(page).locator('p', { hasText: '开头段落' });

const newParagraph = async (page: Page) => {
	await caretAfter(page, '结尾段落。');
	await page.keyboard.press('Enter');
};

const saved = async (page: Page) => {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
};

/** The boxes of the first paragraph's line: the paragraph, the paragraph after it, and the 和 written after its formula (its baseline). */
const lineBoxes = (page: Page) =>
	first(page).evaluate((paragraph) => {
		const box = (rect: DOMRect) => ({ top: Math.round(rect.top * 2) / 2, bottom: Math.round(rect.bottom * 2) / 2, height: Math.round(rect.height * 2) / 2 });
		const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
		let after: Text | null = null;
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			if (text.data.includes('和') && !text.parentElement?.closest('.pm-math-bar')) after = text;
		}
		const range = document.createRange();
		const at = after!.data.indexOf('和');
		range.setStart(after!, at);
		range.setEnd(after!, at + 1);
		return { paragraph: box(paragraph.getBoundingClientRect()), next: box(paragraph.nextElementSibling!.getBoundingClientRect()), after: box(range.getBoundingClientRect()) };
	});

test('a formula clicked stays drawn in its line, its source in a bar under it; the line does not move; Tab leaves it', async ({ page }) => {
	const before = await lineBoxes(page);
	await first(page).locator('.pm-inline-math').first().click();
	await expect(bar(page)).toBeVisible();
	await expect(bar(page).locator('.pm-math-bar-source')).toHaveText('$E = mc^2$');
	await expect(capsule(page).locator('.katex')).toBeVisible();
	// The line: as high, where it was; the words after the formula on the same baseline.
	const open = await lineBoxes(page);
	expect(open.paragraph).toEqual(before.paragraph);
	expect(open.next).toEqual(before.next);
	expect(open.after.top).toBe(before.after.top);
	expect(open.after.bottom).toBe(before.after.bottom);
	// The bar: 6px under the frame round the drawing (2px), at least 116 × 30.
	const [drawn, source] = await Promise.all([capsule(page).boundingBox(), bar(page).boundingBox()]);
	expect(Math.round(source!.y - (drawn!.y + drawn!.height))).toBe(8);
	expect(source!.width).toBeGreaterThanOrEqual(116);
	expect(source!.height).toBeGreaterThanOrEqual(30);
	await expect(bar(page).locator('.pm-math-bar-tab')).toHaveText('⇥');
	// The caret is in the bar, at the end of the source; typing there draws as it goes.
	expect(await page.evaluate(() => document.getSelection()?.anchorNode?.parentElement?.closest('.pm-math-bar') != null)).toBe(true);
	await page.keyboard.type(' + 1');
	await expect(capsule(page)).toContainText('+1');
	expect((await lineBoxes(page)).paragraph).toEqual(before.paragraph);
	await page.keyboard.press('Tab');
	await expect(bar(page)).toHaveCount(0);
	await expect(first(page).locator('.pm-inline-math')).toHaveCount(2);
	expect(await saved(page)).toContain('行内公式 $E = mc^2 + 1$ 和');
});

test('a mistake keeps the last good drawing and makes the bar’s edge red; what is wrong shows once the typing stops', async ({ page }) => {
	await first(page).locator('.pm-inline-math').first().click();
	await expect(bar(page)).not.toHaveClass(/is-error/u);
	await page.keyboard.type(' }');
	await expect(bar(page)).toHaveClass(/is-error/u);
	await expect(capsule(page)).toHaveClass(/is-error/u);
	await expect(capsule(page).locator('.katex')).toContainText('mc');
	await expect(capsule(page).locator('.katex-error')).toHaveCount(0);
	const edge = await bar(page).evaluate((element) => getComputedStyle(element).borderTopColor);
	expect(edge).not.toBe('rgb(229, 229, 229)');
	await expect(bar(page).locator('.pm-math-bar-error')).toBeVisible({ timeout: 3000 });
	await page.screenshot({ path: test.info().outputPath('capsule-error.png') });
	await page.keyboard.press('Backspace');
	await expect(bar(page)).not.toHaveClass(/is-error/u);
	await expect(bar(page).locator('.pm-math-bar-error')).toBeHidden();
});

test('a $ typed comes with its closer: an empty capsule saying 输入公式; typing the closing $ leaves it', async ({ page }) => {
	await newParagraph(page);
	await page.keyboard.type('前 $');
	await expect(bar(page)).toBeVisible();
	await expect(bar(page)).toHaveClass(/is-empty/u);
	await expect(bar(page).locator('.pm-math-bar-hint')).toBeVisible();
	await expect(bar(page).locator('.pm-math-bar-hint')).toHaveText('输入公式');
	await expect(capsule(page)).toHaveClass(/is-empty/u);
	await page.screenshot({ path: test.info().outputPath('capsule-empty.png') });
	await page.keyboard.type('x^2');
	await expect(bar(page).locator('.pm-math-bar-hint')).toBeHidden();
	await expect(capsule(page).locator('.katex')).toBeVisible();
	await page.keyboard.type('$ 后');
	await expect(bar(page)).toHaveCount(0);
	await expect(inlineFormulas(page)).toHaveCount(3);
	expect(await saved(page)).toContain('前 $x^2$ 后');
});

test('Esc takes away the closer a $ came with ($5 stays text); in a formula opened by a click, Esc leaves it drawn', async ({ page }) => {
	await newParagraph(page);
	await page.keyboard.type('价格 $');
	await page.keyboard.press('Escape');
	await expect(bar(page)).toHaveCount(0);
	await page.keyboard.type('5 元');
	await expect(inlineFormulas(page)).toHaveCount(2);
	await expect(editor(page).locator('p', { hasText: '价格' })).toHaveText('价格 $5 元');
	// With a formula in it, Esc finishes it.
	await page.keyboard.type('，$x^2');
	await page.keyboard.press('Escape');
	await expect(bar(page)).toHaveCount(0);
	await expect(inlineFormulas(page)).toHaveCount(3);

	await first(page).locator('.pm-inline-math').first().click();
	await expect(bar(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(bar(page)).toHaveCount(0);
	await expect(first(page).locator('.pm-inline-math')).toHaveCount(2);
	expect(await saved(page)).toContain('行内公式 $E = mc^2$ 和');
});

test('in the bar, commands complete under the caret and braces pair; a click in it puts the caret there', async ({ page }) => {
	await newParagraph(page);
	await page.keyboard.type('角 $\\al');
	const menu = page.locator('.latex-completion:not([hidden])');
	await expect(menu.locator('.latex-completion-item.is-selected .latex-completion-name')).toHaveText('\\alpha');
	// The list under the bar (under the caret in it), not over the line.
	const [list, source] = await Promise.all([menu.boundingBox(), bar(page).boundingBox()]);
	expect(list!.y).toBeGreaterThan(source!.y);
	await page.keyboard.press('Enter');
	await expect(menu).toBeHidden();
	await page.keyboard.type('_{1');
	await expect(bar(page).locator('.pm-math-bar-source')).toHaveText('$\\alpha_{1}$');
	// A click at the start of the source: the caret there.
	const text = bar(page).locator('.pm-math-bar-source');
	const box = (await text.boundingBox())!;
	await page.mouse.click(box.x + 12, box.y + box.height / 2);
	await expect(bar(page)).toBeVisible();
	await page.keyboard.type('2');
	await expect(text).toHaveText('$2\\alpha_{1}$');
	await page.keyboard.press('Enter');
	await expect(bar(page)).toHaveCount(0);
	expect(await saved(page)).toContain('角 $2\\alpha_{1}$');
});

test('$$ and Enter make an empty formula block; Backspace or Esc right after give the $$ back', async ({ page }) => {
	await newParagraph(page);
	await page.keyboard.type('$$');
	await expect(bar(page)).toHaveCount(0);
	await page.keyboard.press('Enter');
	await expect(displayFormulas(page)).toHaveCount(3);
	await expect(popupInput(page)).toBeFocused();
	await page.keyboard.press('Backspace');
	await expect(popup(page)).toBeHidden();
	await expect(displayFormulas(page)).toHaveCount(2);
	await expect(editor(page).locator('p', { hasText: /^\$\$$/u })).toHaveCount(1);
	// The caret at the end of the line given back: Enter makes it a block again; Esc gives it back.
	await page.keyboard.press('Enter');
	await expect(displayFormulas(page)).toHaveCount(3);
	await expect(popupInput(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(displayFormulas(page)).toHaveCount(2);
	await expect(editor(page).locator('p', { hasText: /^\$\$$/u })).toHaveCount(1);
	// Written in, it is kept: Backspace deletes in the source.
	await page.keyboard.press('Enter');
	await page.keyboard.type('ab');
	await page.keyboard.press('Backspace');
	await expect(popupInput(page)).toHaveValue('a');
	await expect(displayFormulas(page)).toHaveCount(3);
});

test('$$ x $$ typed becomes that formula, open; Enter goes on in a new paragraph under it; Backspace right after gives the line back', async ({ page }) => {
	await newParagraph(page);
	await page.keyboard.type('$$ x^2 $$');
	await expect(displayFormulas(page)).toHaveCount(3);
	await expect(popupInput(page)).toBeFocused();
	await expect(popupInput(page)).toHaveValue('x^2');
	await page.screenshot({ path: test.info().outputPath('display-card.png') });
	await page.keyboard.press('Enter');
	await expect(popup(page)).toBeHidden();
	await page.keyboard.type('后');
	expect(await saved(page)).toMatch(/\$\$\nx\^2\n\$\$\n\n后/u);

	await page.keyboard.press('Enter');
	await page.keyboard.type('$$ y $$');
	await expect(popupInput(page)).toHaveValue('y');
	await page.keyboard.press('Backspace');
	await expect(popup(page)).toBeHidden();
	await expect(displayFormulas(page)).toHaveCount(3);
	await expect(editor(page).locator('p', { hasText: '$$ y $$' })).toHaveText('$$ y $$');
	// Enter at the end of the line: the formula, and a new paragraph under it for the caret.
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await expect(displayFormulas(page)).toHaveCount(4);
	await expect(popup(page)).toBeHidden();
	await page.keyboard.type('再后');
	expect(await saved(page)).toMatch(/\$\$\ny\n\$\$\n\n再后/u);
});

test('a formula block being written is one card, and is left by double Enter at the end, by Tab, or by typing $$', async ({ page }) => {
	const formula = displayFormulas(page).first();
	const drawn = formula.locator('.pm-display-math-formula');
	await drawn.click();
	await expect(popupInput(page)).toBeFocused();
	// One card: the source joined under the drawing, as wide.
	const [top, under] = await Promise.all([drawn.boundingBox(), popup(page).boundingBox()]);
	expect(Math.round(under!.y)).toBe(Math.round(top!.y + top!.height));
	expect(Math.round(under!.width)).toBe(Math.round(top!.width));
	await expect(popup(page).locator('.pm-source-popup-hint')).toHaveText('↵↵ · ⇥');
	await page.screenshot({ path: test.info().outputPath('display-open.png') });

	// Double Enter at the end: out, under it, the empty line gone.
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('+ y');
	await page.keyboard.press('Enter');
	await expect(popup(page)).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(popup(page)).toBeHidden();
	await page.keyboard.type('双回车后');
	let markdown = await saved(page);
	expect(markdown).toContain('$$\n\\sum_i x_i\n+ y\n$$\n\n双回车后');

	// Typing the closing $$ at the end: out, the $$ not in the source.
	await drawn.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' + z $$');
	await expect(popup(page)).toBeHidden();
	await page.keyboard.type('收尾');
	markdown = await saved(page);
	expect(markdown).toContain('\\sum_i x_i\n+ y + z\n$$\n\n收尾');

	// Tab with no {} ahead: out, into the block after it.
	await drawn.click();
	await page.keyboard.press('Tab');
	await expect(popup(page)).toBeHidden();
	await page.keyboard.type('Tab后');
	markdown = await saved(page);
	expect(markdown).toContain('+ y + z\n$$\n\nTab后收尾');
});
