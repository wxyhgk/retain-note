import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, caretAfter, displayFormulas, editor, inlineFormulas, openRetainNote, paste, resetFixture, savedMarkdown } from './retainnote.ts';

// Copied from the editor, formulas go into the HTML as MathML (formula-copy.ts): Word makes equations of them. The plain
// text stays the Markdown, and the HTML pasted back into the editor is the same formulas again.

test.beforeEach(() => resetFixture());

/** Selects from the start of the paragraph holding `from` to the end of the one holding `to`, and copies it: what went onto the clipboard. */
async function copyBetween(page: Page, from: string, to: string): Promise<{ html: string; text: string }> {
	await page.evaluate(() => {
		window.addEventListener('copy', (event) => {
			(window as unknown as { taken: { html: string; text: string } }).taken = { html: event.clipboardData?.getData('text/html') ?? '', text: event.clipboardData?.getData('text/plain') ?? '' };
		});
	});
	await editor(page).getByText(from).first().click();
	await page.evaluate(
		([from, to]) => {
			const paragraphs = [...document.querySelectorAll('#crepe-editor .ProseMirror > p')];
			const first = paragraphs.find((p) => p.textContent?.includes(from))!;
			const last = paragraphs.find((p) => p.textContent?.includes(to))!;
			const range = document.createRange();
			range.setStart(first, 0);
			range.setEnd(last, last.childNodes.length);
			getSelection()!.removeAllRanges();
			getSelection()!.addRange(range);
		},
		[from, to],
	);
	await page.waitForTimeout(100);
	await page.keyboard.press('ControlOrMeta+c');
	return page.evaluate(() => (window as unknown as { taken: { html: string; text: string } }).taken);
}

test('copied formulas are MathML in the HTML, Markdown in the text, and the same formulas pasted back', async ({ page }) => {
	appendToFixture('\n复制开始 $a^2$ 这里。\n\n$$\n\\frac{1}{2}\n$$\n\n复制结束。\n');
	await openRetainNote(page);
	const inline = await inlineFormulas(page).count();
	const display = await displayFormulas(page).count();
	const copied = await copyBetween(page, '复制开始', '复制结束');
	// For Word: each formula a <math> (the block's display="block"), no KaTeX drawing, the TeX only as alttext.
	expect(copied.html).toMatch(/<span data-type="math_inline" data-value="a\^2"><math alttext="a\^2" xmlns="http:\/\/www.w3.org\/1998\/Math\/MathML"><mrow><msup><mi>a<\/mi><mn>2<\/mn><\/msup><\/mrow><\/math><\/span>/u);
	expect(copied.html).toMatch(/<div [^>]*data-formula-block=""><math alttext="\\frac\{1\}\{2\}" [^>]*display="block"><mrow><mfrac>/u);
	expect(copied.html).not.toMatch(/katex|annotation/u);
	// The plain text is the Markdown, as before.
	expect(copied.text).toContain('$a^2$');
	expect(copied.text).toMatch(/\$\$\n\\frac\{1\}\{2\}\n\$\$/u);

	// Pasted back into the editor: the same formulas, not their letters.
	await caretAfter(page, '复制结束。');
	await page.keyboard.press('Enter');
	await paste(page, copied);
	await expect(inlineFormulas(page)).toHaveCount(inline + 1);
	await expect(displayFormulas(page)).toHaveCount(display + 1);
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => (savedMarkdown().match(/\$\$\n\\frac\{1\}\{2\}\n\$\$/gu) ?? []).length).toBe(2);
	expect(savedMarkdown().match(/\$a\^2\$/gu)).toHaveLength(2);
});
