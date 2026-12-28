import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, slug } from './retainnote.ts';

// A toggle heading (Notion's 折叠标题): a heading the file says opens and shuts, by `<!-- toggle -->` on the line over it;
// whether it is open now is kept on this screen, never written.

const menu = (page: Page) => page.locator('.milkdown-block-menu');
const heading = (page: Page, text: string) => editor(page).locator('h1, h2, h3, h4').filter({ hasText: text });
const SECTION = '\n<!-- toggle -->\n## 推导\n\n推导的正文。\n\n### 小节\n\n小节正文。\n\n## 结论\n\n结论正文。\n';

test.beforeEach(() => resetFixture());

/** The file, once saved. */
async function saved(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	return savedMarkdown();
}

/** Its triangle pressed. */
async function press(page: Page, text: string): Promise<void> {
	const shown = heading(page, text);
	await shown.scrollIntoViewIfNeeded();
	const box = (await shown.boundingBox())!;
	await page.mouse.click(box.x + 12, box.y + box.height / 2);
}

async function openMenuOf(page: Page, text: string): Promise<void> {
	await heading(page, text).hover();
	const handle = page.locator('.milkdown-block-handle .operation-item').last();
	await expect(handle).toBeVisible();
	await handle.click();
	await expect(menu(page)).toBeVisible();
}

async function turnInto(page: Page, text: string, kind: string): Promise<void> {
	await openMenuOf(page, text);
	await menu(page).locator('[data-key="turn-into"]').hover();
	await page.locator(`.block-submenu [data-key="turn-${kind}"]`).click();
}

test('its triangle opens and shuts the section, kept on this screen, the file as it was', async ({ page }) => {
	appendToFixture(SECTION);
	const before = savedMarkdown();
	await openRetainNote(page);
	await press(page, '推导');
	await expect(heading(page, '推导')).toHaveClass(/is-folded/);
	await expect(editor(page).getByText('推导的正文。')).toBeHidden();
	await expect(editor(page).getByText('小节正文。')).toBeHidden();
	await expect(editor(page).getByText('结论正文。')).toBeVisible();
	await expect(saveStatus(page)).not.toHaveText('未保存');
	await page.reload();
	await expect(heading(page, '推导')).toHaveClass(/is-folded/);
	await heading(page, '推导').click();
	await page.keyboard.press('ControlOrMeta+Enter');
	await expect(editor(page).getByText('推导的正文。')).toBeVisible();
	expect(savedMarkdown()).toBe(before);
	// ↩ at its end, folded: a line under it, seen.
	await page.keyboard.press('ControlOrMeta+Enter');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('新的一行');
	await expect(editor(page).getByText('新的一行')).toBeVisible();
	await expect(editor(page).getByText('推导的正文。')).toBeVisible();
});

test('转换成 折叠标题 2 writes the mark over the heading, 标题 2 takes it off; ⌘Z takes each back in one step', async ({ page }) => {
	appendToFixture(SECTION.replace('<!-- toggle -->\n', ''));
	const before = savedMarkdown();
	await openRetainNote(page);
	await turnInto(page, '推导', 'toggle-h2');
	await expect(heading(page, '推导')).toHaveAttribute('data-toggle-heading', '');
	await expect.poll(() => saved(page)).toBe(before.replace('## 推导', '<!-- toggle -->\n## 推导'));
	await turnInto(page, '推导', 'h2');
	await expect.poll(() => saved(page)).toBe(before);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(heading(page, '推导')).toHaveAttribute('data-toggle-heading', '');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(heading(page, '推导')).not.toHaveAttribute('data-toggle-heading', '');
	await expect.poll(() => saved(page)).toBe(before);
});

test('made from the / menu, its empty line says what it is; `# ` in it changes its level', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/折叠标题 3');
	await expect(page.locator('.milkdown-slash-menu')).toBeVisible();
	await expect(page.locator('.milkdown-slash-menu .menu-groups li.hover .menu-item-label')).toHaveText('折叠标题 3');
	await page.keyboard.press('Enter');
	await expect(editor(page).locator('h3[data-toggle-heading]')).toHaveAttribute('data-word', '折叠标题 3');
	await page.keyboard.type('新的');
	await expect.poll(() => saved(page)).toContain('<!-- toggle -->\n### 新的\n');
	await page.keyboard.press('Home');
	await page.keyboard.type('## ');
	await expect(editor(page).locator('h2[data-toggle-heading]')).toHaveText('新的');
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('里面的字');
	await expect.poll(() => saved(page)).toContain('<!-- toggle -->\n## 新的\n\n里面的字');
});

test('folded, its handle takes the whole section: copied, deleted, put back', async ({ page }) => {
	appendToFixture(SECTION);
	const before = savedMarkdown();
	await openRetainNote(page);
	await press(page, '推导');
	await openMenuOf(page, '推导');
	await menu(page).locator('[data-key="duplicate"]').click();
	const section = SECTION.slice(1, SECTION.indexOf('## 结论'));
	await expect.poll(() => saved(page)).toBe(before.replace(section, section + section));
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => saved(page)).toBe(before);
	await openMenuOf(page, '推导');
	await menu(page).locator('[data-key="delete"]').click();
	await expect.poll(() => saved(page)).toBe(before.replace(section, ''));
	await page.keyboard.press('ControlOrMeta+z');
	await expect(heading(page, '推导')).toHaveAttribute('data-toggle-heading', '');
	await expect.poll(() => saved(page)).toBe(before);
});

test('cut and pasted, the section comes back as it was', async ({ page }) => {
	appendToFixture(SECTION);
	const before = savedMarkdown();
	await openRetainNote(page);
	await heading(page, '推导').click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+x');
	await expect(heading(page, '推导')).toHaveCount(0);
	await editor(page).getByText('结论正文。').click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	const section = SECTION.slice(1, SECTION.indexOf('## 结论'));
	await expect.poll(async () => (await saved(page)).trim()).toBe(`${before.replace(section, '').trim()}\n\n${section.trim()}`);
});

test('⌘⇧↓ moves the section over the next one whole, folded as it was', async ({ page }) => {
	appendToFixture(SECTION);
	await openRetainNote(page);
	await press(page, '推导');
	await heading(page, '推导').click();
	await page.keyboard.press('ControlOrMeta+Shift+ArrowDown');
	await expect.poll(() => saved(page)).toContain('## 结论\n\n结论正文。\n\n<!-- toggle -->\n## 推导\n\n推导的正文。\n\n### 小节\n\n小节正文。');
	await expect(heading(page, '推导')).toHaveClass(/is-folded/);
});

test('the outline and ⌘F open what is folded', async ({ page }) => {
	appendToFixture(SECTION);
	await openRetainNote(page);
	await press(page, '推导');
	await page.locator('#editor-outline .outline-marks').hover();
	await page.locator('#editor-outline a.outline-item', { hasText: '小节' }).click();
	await expect(heading(page, '小节')).toBeVisible();
	await press(page, '推导');
	await expect(heading(page, '小节')).toBeHidden();
	await page.keyboard.press('ControlOrMeta+f');
	await page.locator('#find-query').fill('小节正文');
	await expect(editor(page).getByText('小节正文。')).toBeVisible();
});

test('one in a callout folds what is under it there', async ({ page }) => {
	appendToFixture('\n> [!NOTE]\n> <!-- toggle -->\n> ### 块里\n>\n> 块里的正文。\n\n块外。\n');
	const before = savedMarkdown();
	await openRetainNote(page);
	await press(page, '块里');
	await expect(editor(page).getByText('块里的正文。')).toBeHidden();
	await expect(editor(page).getByText('块外。')).toBeVisible();
	expect(savedMarkdown()).toBe(before);
	await editor(page).getByText('块外。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('加');
	await expect.poll(() => saved(page)).toBe(before.replace('块外。', '块外。加'));
});

test('two windows on one page: made one here, it is one there; what the other writes leaves it folded here', async ({ browser }) => {
	test.setTimeout(120_000);
	appendToFixture(SECTION.replace('<!-- toggle -->\n', ''));
	const contexts = [await browser.newContext(), await browser.newContext()];
	try {
		const [here, there] = await Promise.all(contexts.map(async (context) => {
			const page = await context.newPage();
			await page.addInitScript(() => localStorage.setItem('retainnote.live-collab', 'true'));
			await page.goto(`/retainnote?article=${slug}`);
			await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
			return page;
		}));
		await turnInto(here!, '推导', 'toggle-h2');
		await expect(heading(there!, '推导')).toHaveAttribute('data-toggle-heading', '');
		await press(here!, '推导');
		await expect(editor(here!).getByText('推导的正文。')).toBeHidden();
		await expect(editor(there!).getByText('推导的正文。')).toBeVisible();
		await editor(there!).getByText('结尾段落。').click();
		await there!.keyboard.press('Home');
		await there!.keyboard.type('那边写的');
		await expect(editor(here!)).toContainText('那边写的');
		await editor(there!).getByText('推导的正文。').click();
		await there!.keyboard.press('End');
		await there!.keyboard.type('又一句');
		await expect(editor(there!).getByText('推导的正文。又一句')).toBeVisible();
		await expect(heading(here!, '推导')).toHaveClass(/is-folded/);
		await expect(editor(here!).getByText('推导的正文。')).toBeHidden();
		await expect.poll(savedMarkdown, { timeout: 30_000 }).toContain('<!-- toggle -->\n## 推导\n\n推导的正文。又一句');
	} finally {
		for (const context of contexts) await context.close();
	}
});
