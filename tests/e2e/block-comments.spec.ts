import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// What a block has that Markdown has no words for is in a comment by it (callout, toggle, tablehead, tableshades,
// colwidths): several next to each other are each read, and written back.

test.beforeEach(() => resetFixture());

test('a callout’s look and a toggle heading in it, a toggle heading’s table with all its comments: read, saved as they were', async ({ page }) => {
	const callout = '> [!TIP] 自选\n> <!-- callout: icon 🧪, color blue -->\n> <!-- toggle -->\n> ### 里面的折叠标题\n>\n> 里面的正文。\n';
	const comments = '<!-- tablehead: column -->\n<!-- tableshades: row 2 dark -->\n<!-- colwidths: 200 120 -->\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n';
	appendToFixture(`\n${callout}\n<!-- toggle -->\n## 外面的折叠标题\n\n${comments}\n尾巴。\n`);
	await openRetainNote(page);
	await expect(editor(page)).toContainText('外面的折叠标题');
	await expect(editor(page)).not.toContainText('<!--');
	await expect(editor(page).locator('.article-callout, .callout, [data-callout]').first()).toContainText('🧪');

	// The fixture's own first words changed: the rest is written back.
	await editor(page).locator('> p').first().click();
	await page.keyboard.type('改');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const saved = savedMarkdown();
	expect(saved).toContain(callout);
	expect(saved).toMatch(/<!-- toggle -->\n## 外面的折叠标题\n\n<!-- tablehead: column -->\n+<!-- tableshades: row 2 dark -->\n+<!-- colwidths: 200 120 -->\n+\| 甲/u);
});
