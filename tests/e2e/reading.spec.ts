import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, slug } from './retainnote.ts';

// Reading (src/retainnote/reading/): 书签 in the margin, kept out of the article and found again after edits; 专注模式;
// 手绘标注 written as spans and drawn over the text.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');

/** The bookmarks kept (in the RetainNote's settings, not the article). */
function keptBookmarks(): Array<{ slug: string; block: number; excerpt: string; label: string; created: string }> {
	if (!existsSync(settingsFile())) return [];
	return JSON.parse(readFileSync(settingsFile(), 'utf8')).readingBookmarks ?? [];
}

function forgetBookmarks(): void {
	if (!existsSync(settingsFile())) return;
	const settings = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete settings.readingBookmarks;
	writeFileSync(settingsFile(), JSON.stringify(settings));
}

test.beforeEach(() => {
	resetFixture();
	forgetBookmarks();
});

const paragraph = (page: Page, words: string) => editor(page).locator('p', { hasText: words });

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

/** The outline's 书签 list, opened as hovering the rail opens it. */
async function bookmarkList(page: Page) {
	await page.locator('#editor-outline .outline-bookmark-ticks').hover();
	return page.locator('#editor-outline .outline-bookmarks');
}

test('a block is marked from its margin and by ⇧⌘D, listed in the outline, kept out of the article; a click there glides back and flashes it', async ({ page }) => {
	appendToFixture(`\n${Array.from({ length: 30 }, (_, index) => `填充段落 ${index + 1}。`).join('\n\n')}\n\n要回来看的段落。\n`);
	await openRetainNote(page);
	const source = savedMarkdown();
	// The hollow mark beside the block under the pointer; a click marks it.
	await paragraph(page, '结尾段落').hover();
	const ghost = page.locator('.bookmark-ghost');
	await expect(ghost).toBeVisible();
	await expect(ghost).toHaveAttribute('aria-label', '添加书签');
	await ghost.click();
	await expect(paragraph(page, '结尾段落')).toHaveClass(/has-bookmark/u);
	await expect(ghost).toHaveAttribute('aria-label', '移除书签');
	// ⇧⌘D at the caret.
	await paragraph(page, '要回来看的段落').click();
	await page.keyboard.press('ControlOrMeta+Shift+d');
	await expect(paragraph(page, '要回来看的段落')).toHaveClass(/has-bookmark/u);
	await expect.poll(() => keptBookmarks().map((bookmark) => bookmark.excerpt)).toEqual(['结尾段落。', '要回来看的段落。']);
	expect(keptBookmarks()[0]).toMatchObject({ slug, label: '' });
	// Not an edit of the article.
	await expect(saveStatus(page)).toHaveText('已载入');
	expect(savedMarkdown()).toBe(source);

	const list = await bookmarkList(page);
	await expect(list.locator('.outline-bookmarks-title')).toHaveText('书签 · 2');
	await expect(list.locator('.outline-bookmark-text')).toHaveText(['结尾段落。', '要回来看的段落。']);
	await page.locator('.editor-scroll').evaluate((element) => element.scrollTo(0, 0));
	await list.locator('.outline-bookmark', { hasText: '要回来看的段落' }).click();
	await expect(paragraph(page, '要回来看的段落')).toHaveClass(/is-bookmark-flash/u);
	await expect(paragraph(page, '要回来看的段落')).toBeInViewport();
	// Held, then faded: gone after 1.2 s.
	await expect(paragraph(page, '要回来看的段落')).not.toHaveClass(/is-bookmark-flash/u, { timeout: 3000 });

	// ⌃⌘↑ ⌃⌘↓ go round them.
	await page.keyboard.press('Control+Meta+ArrowUp');
	await expect(paragraph(page, '结尾段落')).toHaveClass(/is-bookmark-flash/u);
	await page.keyboard.press('Control+Meta+ArrowDown');
	await expect(paragraph(page, '要回来看的段落')).toHaveClass(/is-bookmark-flash/u);

	// Named from its menu; × takes it away.
	const scroll = page.locator('.editor-scroll');
	await scroll.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
	await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);
	await (await bookmarkList(page)).locator('.outline-bookmark', { hasText: '结尾段落' }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '重命名…' }).click();
	await page.locator('.outline-bookmark-name').fill('结尾');
	await page.keyboard.press('Enter');
	await expect((await bookmarkList(page)).locator('.outline-bookmark-text').first()).toHaveText('结尾');
	await expect.poll(() => keptBookmarks().find((bookmark) => bookmark.excerpt === '结尾段落。')?.label).toBe('结尾');
	await (await bookmarkList(page)).locator('li', { hasText: '结尾' }).hover();
	await (await bookmarkList(page)).locator('li', { hasText: '结尾' }).locator('.outline-bookmark-remove').click();
	await expect(paragraph(page, '结尾段落')).not.toHaveClass(/has-bookmark/u);
	await expect.poll(() => keptBookmarks().map((bookmark) => bookmark.excerpt)).toEqual(['要回来看的段落。']);
});

test('a bookmark stays on its block through an edit above it, and is found again by its words after the file was changed elsewhere', async ({ page }) => {
	await openRetainNote(page);
	await paragraph(page, '结尾段落').click();
	await page.keyboard.press('ControlOrMeta+Shift+d');
	await expect.poll(() => keptBookmarks().map(({ block, excerpt }) => [block, excerpt])).toEqual([[6, "结尾段落。"]]);
	// A paragraph typed above it: the bookmark follows its block.
	await paragraph(page, '开头段落').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('新加的一段。');
	await expect(paragraph(page, '结尾段落')).toHaveClass(/has-bookmark/u);
	await expect(paragraph(page, '新加的一段')).not.toHaveClass(/has-bookmark/u);
	await save(page);
	await expect.poll(() => keptBookmarks().map(({ block, excerpt }) => [block, excerpt])).toEqual([[7, "结尾段落。"]]);

	// Changed on disk while the RetainNote was away: two paragraphs above it, its own words a little different.
	await page.goto('about:blank');
	editFixture((markdown) => markdown.replace('开头段落', '外面加的第一段。\n\n外面加的第二段。\n\n开头段落').replace('结尾段落。', '结尾段落。补了一句。'));
	await openRetainNote(page);
	await expect(paragraph(page, '结尾段落')).toHaveClass(/has-bookmark/u);
	await expect(editor(page).locator('.has-bookmark')).toHaveCount(1);
	await expect.poll(() => keptBookmarks().map(({ block, excerpt }) => [block, excerpt])).toEqual([[9, "结尾段落。补了一句。"]]);
});

test('⌘K 搜索书签 lists the bookmarks of every page and opens the one chosen there', async ({ page }) => {
	await openRetainNote(page);
	await paragraph(page, '结尾段落').click();
	await page.keyboard.press('ControlOrMeta+Shift+d');
	await expect.poll(() => keptBookmarks().length).toBe(1);
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>书签');
	await page.locator('#quick-find-dialog [cmdk-item]', { hasText: '搜索书签' }).click();
	const dialog = page.locator('#bookmarks-dialog');
	await expect(dialog.locator('[cmdk-item]')).toHaveCount(1);
	await expect(dialog.locator('[cmdk-item]')).toContainText('结尾段落');
	await page.locator('.editor-scroll').evaluate((element) => element.scrollTo(0, 0));
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	await expect(paragraph(page, '结尾段落')).toHaveClass(/is-bookmark-flash/u);
});

test('focus mode fades every block but the caret’s, follows the caret, and Esc leaves it', async ({ page }) => {
	await openRetainNote(page);
	await paragraph(page, '开头段落').click();
	await page.keyboard.press('ControlOrMeta+Alt+f');
	const panel = page.locator('.editor-panel');
	await expect(panel).toHaveClass(/is-focus-mode/u);
	const opacity = (words: string) => paragraph(page, words).evaluate((element) => Number(getComputedStyle(element).opacity));
	await expect.poll(() => opacity('开头段落')).toBe(1);
	await expect.poll(() => opacity('结尾段落')).toBeCloseTo(0.38, 2);
	// The caret moves: the block it left fades out, the one it came to is there at once.
	await paragraph(page, '结尾段落').click();
	await expect.poll(() => opacity('结尾段落')).toBe(1);
	await expect(paragraph(page, '开头段落')).toHaveClass(/is-focus-left/u);
	await expect.poll(() => opacity('开头段落')).toBeCloseTo(0.38, 2);
	// No style written on the blocks themselves: a class on the panel, one on the caret's block.
	expect(await editor(page).locator('> [style*="opacity"]').count()).toBe(0);
	await page.keyboard.press('Escape');
	await expect(panel).not.toHaveClass(/is-focus-mode/u);
	await expect.poll(() => opacity('开头段落')).toBe(1);
});

/**
 * 一闪而过的灵感 in 留住一闪而过的灵感。 selected by keys: the caret at the line's end by a click past its words, then back
 * over 。 and the seven. Not End or Shift+End, which on a Mac go to the end of the article (and the empty line the
 * editor may keep there).
 */
async function selectInspiration(page: Page): Promise<void> {
	const line = paragraph(page, '留住');
	const box = (await line.boundingBox())!;
	await line.click({ position: { x: box.width - 4, y: box.height / 2 } });
	await page.keyboard.press('ArrowLeft');
	for (let index = 0; index < 7; index++) await page.keyboard.press('Shift+ArrowLeft');
}

test('a hand-drawn mark from the toolbar is saved as its span, drawn over the words, and drawn again when the page is opened again', async ({ page }) => {
	appendToFixture('\n留住一闪而过的灵感。\n');
	await openRetainNote(page);
	const line = paragraph(page, '留住');
	await selectInspiration(page);
	await page.locator('.milkdown-toolbar [aria-label="手绘标注"]').click();
	const panel = page.locator('.annotation-panel');
	await expect(panel.locator('.annotation-tile')).toHaveCount(12);
	await panel.locator('.annotation-tone[data-tone="black"]').click();
	await panel.locator('.annotation-tile[data-look="wavy"]').click();
	await expect(line.locator('span[data-mark="wavy"]')).toHaveText('一闪而过的灵感');
	const drawn = page.locator('.annotation-layer .annotation-mark[data-mark="wavy"]');
	await expect(drawn).toHaveCount(1);
	await expect(drawn).toHaveAttribute('data-tone', 'black');
	await page.keyboard.press('Escape');
	expect(await save(page)).toContain('\n留住<span style="text-decoration:underline wavy #37352F" data-mark="wavy" data-mark-color="black">一闪而过的灵感</span>。\n');

	// Opened again: read from the span, drawn under the words.
	await page.reload();
	await expect(paragraph(page, '留住').locator('span[data-mark="wavy"]')).toHaveText('一闪而过的灵感');
	await paragraph(page, '留住').scrollIntoViewIfNeeded();
	await expect(drawn).toHaveCount(1);
	// Under the words, as long as they are.
	const where = () =>
		page.evaluate(() => {
			const words = document.querySelector('#crepe-editor span[data-mark="wavy"]')!.getBoundingClientRect();
			const mark = document.querySelector('.annotation-layer .annotation-mark[data-mark="wavy"]')!.getBoundingClientRect();
			return mark.left < words.left + 4 && mark.right > words.right - 4 && mark.top > words.top && mark.top < words.bottom;
		});
	await expect.poll(where).toBe(true);

	// Another look over it, then taken off: its words selected (as a drag over them does; by keys, a step may go to
	// crossing into the mark's span).
	await paragraph(page, '留住').click();
	await paragraph(page, '留住').locator('span[data-mark]').evaluate((span) => {
		const text = span.firstChild!;
		getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length);
	});
	await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('一闪而过的灵感');
	await page.locator('.milkdown-toolbar [aria-label="手绘标注"]').click();
	await page.locator('.annotation-panel .annotation-remove').click();
	await expect(paragraph(page, '留住').locator('span[data-mark]')).toHaveCount(0);
	await expect(drawn).toHaveCount(0);
});

test('marks spanning bold and plain words are one mark; with reduced motion they are drawn at once', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	appendToFixture('\n圈出<span style="border-bottom:1.5px solid #8F959E" data-mark="circle" data-mark-color="gray">真正**重要**的事</span>。\n');
	await openRetainNote(page);
	const drawn = page.locator('.annotation-layer .annotation-mark[data-mark="circle"]');
	await expect(drawn).toHaveCount(1);
	await expect(drawn).not.toHaveClass(/is-drawing/u);
	expect(await drawn.locator('g').count()).toBe(1);
	// Not changed by being read and written.
	await paragraph(page, '圈出').click();
	await page.keyboard.press('End');
	await page.keyboard.type('好');
	expect(await save(page)).toContain('\n圈出<span style="border-bottom:1.5px solid #8F959E" data-mark="circle" data-mark-color="gray">真正**重要**的事</span>。好\n');
});

test('typewriter mode keeps the caret’s line in the middle; the gliding caret (off by default) stands in for the system’s and steps aside for the input method', async ({ page }) => {
	appendToFixture(`\n${Array.from({ length: 40 }, (_, index) => `第 ${index + 1} 行。`).join('\n\n')}\n`);
	await page.addInitScript(() => {
		localStorage.setItem('retainnote.typewriter', 'true');
		localStorage.setItem('retainnote.glidingCaret', 'true');
	});
	await openRetainNote(page);
	await expect(page.locator('.editor-panel')).toHaveClass(/is-typewriter/u);
	// The caret at the line's end by a click past its words: not End, which on a Mac scrolls to the end of the article
	// (and leaves the caret where it was), the author's scroll, not the typewriter's.
	const line = paragraph(page, '第 30 行');
	const box = (await line.boundingBox())!;
	await line.click({ position: { x: box.width - 4, y: box.height / 2 } });
	const middle = () =>
		page.evaluate(() => {
			const port = document.querySelector('.editor-scroll')!.getBoundingClientRect();
			const line = [...document.querySelectorAll('#crepe-editor p')].find((p) => p.textContent === '第 30 行。')!.getBoundingClientRect();
			return Math.abs((line.top + line.bottom) / 2 - (port.top + port.height / 2));
		});
	await expect.poll(middle).toBeLessThan(12);
	// The caret drawn where the system's would be.
	const caret = page.locator('.gliding-caret');
	await expect(caret).toBeVisible();
	await expect(editor(page)).toHaveClass(/has-gliding-caret/u);
	await page.keyboard.type('好');
	await expect(paragraph(page, '第 30 行。好')).toBeVisible();
	// The input method putting a word together: the system's caret.
	await editor(page).evaluate((element) => element.dispatchEvent(new CompositionEvent('compositionstart', { data: '' })));
	await expect(caret).toBeHidden();
	await expect(editor(page)).not.toHaveClass(/has-gliding-caret/u);
});
