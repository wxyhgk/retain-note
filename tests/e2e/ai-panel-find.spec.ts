import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * After t3code (MIT; THIRD_PARTY_NOTICES.md): ⌘F in the conversation (the places marked, the current one gone to, a
 * folded turn, its work and thought opened for it), a part of an answer copied as Markdown (a table as a table, its
 * formulas as TeX; MathML in the HTML), its pictures shown large one after the other.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const bar = (page: Page) => pane(page).locator('.ai-find-bar');
const count = (page: Page) => bar(page).locator('.ai-find-count');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** The current place marked: its words, and whether it is on the conversation's screen. */
const currentMark = (page: Page) =>
	page.evaluate(() => {
		const range = [...(CSS.highlights.get('ai-find-current') ?? [])][0] as Range | undefined;
		if (!range) return '';
		const box = range.getBoundingClientRect();
		const screen = document.querySelector('#side-ai .ai-transcript')!.getBoundingClientRect();
		return `${range.toString()}|${box.height > 0 && box.top >= screen.top && box.bottom <= screen.bottom}`;
	});
const marked = (page: Page) => page.evaluate(() => CSS.highlights.get('ai-find')?.size ?? 0);

test.beforeEach(() => resetFixture());

test('⌘F in the conversation: how many places, the current one gone to and marked, ↩ ⇧↩ ↑↓ from one to the next; Esc shuts it', async ({ page }) => {
	await openAi(page);
	await tell(page, '长回答');
	await expect(pane(page).locator('.ai-message').last()).toContainText('要点二', { timeout: 30_000 });
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
	await input(page).click();
	await page.keyboard.press('ControlOrMeta+f');
	await expect(bar(page)).toBeVisible();
	await expect(bar(page).locator('input')).toBeFocused();
	// The panel's: the article's own find bar not opened.
	await expect(page.locator('.find-bar')).toBeHidden();
	await page.keyboard.type('第 7 段');
	await expect(count(page)).toHaveText('1/1');
	// Far up in the long answer: scrolled to, marked.
	await expect.poll(() => currentMark(page)).toBe('第 7 段|true');
	await bar(page).locator('input').fill('再看');
	await expect(count(page)).toHaveText(/^\d+\/60$/u);
	await expect.poll(() => marked(page)).toBeGreaterThan(0);
	const at = async () => Number((await count(page).innerText()).split('/')[0]);
	const before = await at();
	await page.keyboard.press('Enter');
	await expect.poll(at).toBe((before % 60) + 1);
	await page.keyboard.press('Shift+Enter');
	await expect.poll(at).toBe(before);
	await page.keyboard.press('ArrowUp');
	await expect.poll(at).toBe(((before + 58) % 60) + 1);
	await expect.poll(() => currentMark(page)).toBe('再看|true');
	// The first of them, far up: gone to.
	for (let step = (await at()) - 1; step > 0; step -= 1) await page.keyboard.press('ArrowUp');
	await expect(count(page)).toHaveText('1/60');
	await expect.poll(() => currentMark(page)).toBe('再看|true');
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 1 段');
	// Nothing found: said, the field marked.
	await bar(page).locator('input').fill('没有这个词');
	await expect(count(page)).toHaveText('无结果');
	await expect(bar(page).locator('input')).toHaveClass(/is-none/u);
	await page.keyboard.press('Escape');
	await expect(bar(page)).toHaveCount(0);
	expect(await marked(page)).toBe(0);
});

test('find keeps the selected hit as an answer streams in and cancels a changed or cleared query', async ({ page }) => {
	await openAi(page);
	await tell(page, '长回答');
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 8 段', { timeout: 15_000 });
	await input(page).click();
	await page.keyboard.press('ControlOrMeta+f');
	const field = bar(page).locator('input');
	await field.fill('不存在的词');
	await field.fill('再看');
	await expect(count(page)).toHaveText(/^1\/\d+$/u);
	await field.press('Enter');
	await expect(count(page)).toHaveText(/^2\/\d+$/u);
	await expect(pane(page).locator('.ai-message').last()).toContainText('要点二', { timeout: 30_000 });
	await expect(count(page)).toHaveText('2/60');
	await expect.poll(() => currentMark(page)).toBe('再看|true');
	await field.fill('');
	await expect(count(page)).toBeEmpty();
	await expect.poll(() => marked(page)).toBe(0);
	await field.fill('再看');
	await field.press('Escape');
	await expect(bar(page)).toHaveCount(0);
	await expect.poll(() => marked(page)).toBe(0);
});

test('⌘F finds in a turn folded since: the turn, its stretch of work and the thought opened for it', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢想');
	await expect(pane(page).locator('.ai-message').last()).toContainText('一次来了很多字', { timeout: 20_000 });
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
	// The turn before folded: its thought not on the page.
	await expect(pane(page).locator('.ai-thought')).toHaveCount(0);
	await input(page).click();
	await page.keyboard.press('ControlOrMeta+f');
	await page.keyboard.type('settings');
	await expect(count(page)).toHaveText('1/1');
	await expect(pane(page).locator('.ai-thought.is-open')).toHaveCount(1);
	await expect.poll(() => currentMark(page)).toBe('settings|true');
});

test('a part of an answer copied: Markdown as it was written (a numbered list numbered, a table, formulas as TeX), the HTML with MathML; cells of a table, a table', async ({ page }) => {
	await openAi(page);
	await tell(page, '图表');
	await expect(pane(page).locator('.ai-message').last()).toContainText('完了。', { timeout: 20_000 });
	await page.evaluate(() => {
		document.addEventListener('copy', (event) => {
			(window as unknown as { taken: { html: string; text: string } }).taken = { html: event.clipboardData?.getData('text/html') ?? '', text: event.clipboardData?.getData('text/plain') ?? '' };
		});
	});
	const copy = async (select: () => void) => {
		await page.evaluate(() => ((window as unknown as { taken: unknown }).taken = null));
		await page.evaluate(select);
		await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed === false)).toBe(true);
		// Copied once the selection is there (WebKit takes a moment), what went onto the clipboard read.
		await expect(async () => {
			await page.keyboard.press('ControlOrMeta+c');
			expect(await page.evaluate(() => (window as unknown as { taken: { text: string } | null }).taken?.text)).toBeTruthy();
		}).toPass({ timeout: 5000 });
		return page.evaluate(() => (window as unknown as { taken: { html: string; text: string } }).taken);
	};
	// From the second item of the list to the end of the table.
	const across = await copy(() => {
		const answer = [...document.querySelectorAll('#side-ai .ai-message')].at(-1)!;
		const item = [...answer.querySelectorAll('li')].find((li) => li.textContent?.includes('算频率'))!;
		const table = answer.querySelector('table')!;
		const range = document.createRange();
		range.setStart(item, 0);
		range.setEnd(table.parentElement!, table.parentElement!.childNodes.length);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
	});
	expect(across.text).toBe('2. 算频率\n\n3. 算单点\n\n| 方法 | 能量 $E$ |\n| --- | --- |\n| B3LYP | $-76.4$ |\n| PBE0 | $-76.3$ |');
	expect(across.html).toContain('<math');
	expect(across.html).toContain('<table');
	expect(across.html).not.toContain('class=');
	// Cells of the table, from one to another: those rows, its head with them; a sheet's table in the HTML.
	const cells = await copy(() => {
		const answer = [...document.querySelectorAll('#side-ai .ai-message')].at(-1)!;
		const tds = [...answer.querySelectorAll('td')];
		const from = tds.find((td) => td.textContent === 'B3LYP')!;
		const to = tds.find((td) => td.textContent === 'PBE0')!;
		const range = document.createRange();
		range.setStart(from.firstChild!, 1);
		range.setEnd(to.firstChild!, 2);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
	});
	expect(cells.text).toBe('| 方法 | 能量 $E$ |\n| --- | --- |\n| B3LYP | $-76.4$ |\n| PBE0 | $-76.3$ |');
	// (In an attribute round it: the RetainNote's own kind of it, clipboard/copied.ts.)
	expect(cells.html).toContain('<meta charset="utf-8"><table><tr><th>方法</th><th>能量 $E$</th></tr><tr><td>B3LYP</td><td>$-76.4$</td></tr><tr><td>PBE0</td><td>$-76.3$</td></tr></table>');
	// Words in a paragraph: those words.
	const words = await copy(() => {
		const answer = [...document.querySelectorAll('#side-ai .ai-message')].at(-1)!;
		const paragraph = [...answer.querySelectorAll('p')].find((p) => p.textContent === '完了。')!;
		const range = document.createRange();
		range.setStart(paragraph.firstChild!, 0);
		range.setEnd(paragraph.firstChild!, 2);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
	});
	expect(words.text).toBe('完了');
});

test('a picture of an answer clicked: large, the others of the answer by ← →, zoomed by keys (+, ⌘=, ⌘0), a pinch and a double-click; Esc closes', async ({ page }) => {
	await openAi(page);
	await tell(page, '图表');
	await expect(pane(page).locator('.ai-message').last()).toContainText('完了。', { timeout: 20_000 });
	const pictures = pane(page).locator('.ai-message').last().locator('img');
	await expect(pictures).toHaveCount(2);
	await pictures.first().click();
	const viewer = page.locator('.ai-picture-viewer');
	await expect(viewer).toBeVisible();
	const count = viewer.locator('.yarl__counter');
	const shown = viewer.locator('.yarl__slide_current img');
	await expect(count).toHaveText('1 / 2');
	await expect(shown).toHaveAttribute('alt', '势能曲线');
	await page.keyboard.press('ArrowRight');
	await expect(count).toHaveText('2 / 2');
	await expect(shown).toHaveAttribute('alt', '方块');
	await page.keyboard.press('ArrowRight');
	await expect(count).toHaveText('1 / 2');
	const zoom = viewer.locator('.ai-picture-zoom');
	await expect(zoom).toHaveText('100%');
	// Once it has come to the picture (keys are not taken while it moves to another).
	await expect(async () => {
		await page.keyboard.press('Control+0');
		await page.keyboard.press('+');
		await expect(zoom).toHaveText('150%', { timeout: 400 });
	}).toPass();
	await page.keyboard.press('Control+=');
	await expect(zoom).toHaveText('225%');
	await page.keyboard.press('Control+0');
	await expect(zoom).toHaveText('100%');
	// A pinch: a wheel with Ctrl, as a trackpad sends it.
	const box = (await shown.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.down('Control');
	await page.mouse.wheel(0, -120);
	await page.keyboard.up('Control');
	await expect.poll(async () => Number((await zoom.innerText()).replace('%', ''))).toBeGreaterThan(100);
	await page.keyboard.press('Control+0');
	await expect(zoom).toHaveText('100%');
	// A double-click zooms in there.
	await shown.dblclick();
	await expect.poll(async () => Number((await zoom.innerText()).replace('%', ''))).toBeGreaterThan(100);
	await page.keyboard.press('Escape');
	await expect(viewer).toHaveCount(0);
});
