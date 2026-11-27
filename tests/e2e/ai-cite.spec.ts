import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// What the AI says, with where in the notes it comes from: `[slug#L12-L18]` after a claim (the fake agent's answer to
// 出处, tests/e2e/fake-agents/fake-acp.mjs), each a chip of the article's title and the lines; rested on, a card of the
// lines; clicked, the article open at them, marked. One of an article not there, or of lines it has not, words.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** The cited article: its lines where the fake agent's answer says they are (9, 13–15 a formula, 80 far down). */
function citedArticle(): string {
	const head = ['---', 'title: 引用测试笔记', 'pubDate: 2026-10-01', 'draft: true', '---', '', '## 方法', '', 'Hartree–Fock 用平均场近似。', '', '## 收敛', '', '$$', '\\Delta E < 10^{-8}', '$$', ''];
	const lines = [...head];
	for (let at = 1; lines.length < 79; at += 1) lines.push(`填充的第 ${at} 段，让文章长到要滚动才能看到后面。`, '');
	lines.length = 79;
	lines[78] = '';
	lines.push('最后一段：迭代到自洽。', '');
	return lines.join('\n');
}

/** Whether a mark of a citation gone to covers `block` (top to bottom), and the block is in the window. */
async function covers(block: Locator): Promise<void> {
	await expect(block).toBeInViewport();
	await expect
		.poll(() =>
			block.evaluate((element) => {
				const inner = element.getBoundingClientRect();
				return [...document.querySelectorAll('.search-flash.cite-flash')].some((mark) => {
					const outer = mark.getBoundingClientRect();
					return outer.top <= inner.top + 1 && outer.bottom >= inner.bottom - 1;
				});
			}),
		)
		.toBe(true);
}

test.beforeEach(() => resetFixture());

test('the notes’ lines an answer cites are chips: a card of the lines as the pointer rests; clicked, the article at them, marked; one not there, words', async ({ page }) => {
	const article = citedArticle();
	expect(article.split('\n')[79]).toBe('最后一段：迭代到自洽。');
	writeArticle('cite-note', article);
	try {
		await openAi(page);
		await tell(page, '出处');
		const answer = pane(page).locator('.ai-message').last();
		const chips = answer.locator('a.ai-cite');
		// Its title and the lines; one of lines it has not, and one of an article not there, the words as written, muted.
		await expect(chips).toHaveText(['引用测试笔记L9', '引用测试笔记L13–15', '引用测试笔记L80']);
		await expect(answer.locator('.ai-cite-unknown')).toHaveText(['[no-such-note#L3]', '[cite-note#L999]']);
		await expect(answer.locator('code')).toHaveText('[cite-note#L9]');
		await expect(answer).toContainText('HF 用平均场近似 引用测试笔记L9。');

		// Rested on: the title, the heading the lines are under, the formula drawn.
		await chips.nth(1).hover();
		const card = page.locator('.cite-peek');
		await expect(card.locator('.cite-peek-title')).toHaveText('引用测试笔记');
		await expect(card.locator('.cite-peek-section')).toHaveText('§ 收敛');
		await expect(card.locator('.cite-peek-lines .katex')).toHaveCount(1);
		await expect(card.locator('.cite-peek-foot')).toContainText('L13–15');
		await page.mouse.move(0, 0);
		await expect(card).toBeHidden();

		// Clicked: the article open, the block of line 80 (far down) in view and marked.
		await chips.nth(2).click();
		await expect(page.locator('#article-title-input')).toHaveValue('引用测试笔记');
		const editor = page.locator('#crepe-editor .ProseMirror');
		await covers(editor.locator('p', { hasText: '最后一段：迭代到自洽。' }));

		// The formula's lines: the formula's block.
		await chips.nth(1).click();
		await covers(editor.locator('.katex-display').first());

		// Quoted, the citation goes as it was written.
		await answer.evaluate((node) => {
			const chip = node.querySelector('.ai-cites')!;
			const before = chip.previousSibling!;
			const after = chip.nextSibling!;
			const range = document.createRange();
			range.setStart(before, 0);
			range.setEnd(after, 1);
			document.getSelection()!.removeAllRanges();
			document.getSelection()!.addRange(range);
			node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
		});
		await page.locator('.ai-quote-button').click();
		await expect(pane(page).locator('.ai-quote-row .ai-quote a.ai-cite')).toHaveText(['引用测试笔记L9']);
		await tell(page, '上下文');
		await expect(pane(page).locator('.ai-message').last()).toContainText('> HF 用平均场近似 [cite-note#L9]。');
	} finally {
		removeArticle('cite-note');
	}
});

test('each answer is asked where in the notes it comes from, after what was said', async ({ page }) => {
	await openAi(page);
	await tell(page, '上下文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('[文件夹名#L12-L18]');
});
