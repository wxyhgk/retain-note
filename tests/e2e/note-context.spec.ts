import { expect, test, type Page } from '@playwright/test';
import { appendToFixture, caretAfter, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, slug, writeArticle } from './retainnote.ts';

const side = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => side(page).locator('.ai-input .ProseMirror');
const picker = (page: Page) => side(page).getByRole('button', { name: '引用内容', exact: true });
const preview = (page: Page) => page.locator('.ai-excerpt-preview');
const confirm = (page: Page) => page.getByRole('button', { name: '仅附在下一条提问' });

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	for (const folder of ['context-a', 'context-b', 'context-db']) removeArticle(folder);
});

test('only the confirmed excerpt is attached, removable and inspectable in the narrow sidebar', async ({ page }) => {
	writeArticle('context-a', '---\ntitle: 单独的一篇\npubDate: 2026-10-01\ndraft: true\nparent: retainnote-fixture\n---\n\n需要引用的文字。\n');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await page.locator('.retainnote-shell').evaluate(shell => (shell as HTMLElement).style.setProperty('--panel-width', '300px'));
	const sidePanel = side(page);
	await input(page).fill('这是原稿');
	await picker(page).click();
	await expect(page.locator('.ai-excerpt-list')).toBeVisible();
	await page.locator('.ai-excerpt-list input').fill('单独的一篇');
	await page.locator('.ai-excerpt-list').getByRole('button', { name: /单独的一篇/u }).click();
	await expect(preview(page)).toContainText('需要引用的文字。');
	await expect(preview(page)).not.toContainText('pubDate');
	await expect(sidePanel.locator('[data-snapshot]')).toHaveCount(0);
	await confirm(page).click();
	await expect(sidePanel.locator('[data-snapshot]')).toContainText('单独的一篇');
	await expect(input(page)).toHaveText('这是原稿');
	await sidePanel.locator('[data-snapshot] .ai-chip-remove').click();
	await expect(sidePanel.locator('[data-snapshot]')).toHaveCount(0);
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await expect(sidePanel.locator('.ai-selection-chip')).toBeVisible();
	await picker(page).click();
	await page.getByRole('button', { name: /仅引用选区/u }).click();
	await expect(preview(page)).toContainText('选区摘录');
	await expect(preview(page)).toContainText(/第 \d+.*行/u);
	await expect(preview(page)).toContainText('结尾段落。');
	await confirm(page).click();
	await expect(sidePanel.locator('[data-snapshot]')).toHaveCount(1);
	expect(await sidePanel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
	await expect(input(page)).toHaveText('这是原稿');
});

test('the current page is saved before reading, a failed read never attaches stale text and can be retried', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await input(page).fill('保留问题');
	await caretAfter(page, '结尾段落。');
	await page.keyboard.insertText('刚刚输入的新句子。');
	expect(savedMarkdown()).not.toContain('刚刚输入的新句子。');
	let fail = true;
	await page.route('**/api/retainnote/articles/' + slug, async route => {
		if (fail && route.request().method() === 'GET') {
			fail = false;
			return route.abort();
		}
		return route.continue();
	});
	await picker(page).click();
	const current = page.locator('.ai-excerpt-list').getByRole('button', { name: /当前页 · retainnote-fixture/u });
	await current.click();
	await expect(page.locator('.ai-excerpt-list [role=status]')).not.toHaveText('正在读…');
	await expect(confirm(page)).toBeDisabled();
	await expect(side(page).locator('[data-snapshot]')).toHaveCount(0);
	expect(savedMarkdown()).toContain('刚刚输入的新句子。');
	await page.getByRole('button', { name: '重新选择' }).click();
	await current.click();
	await expect(preview(page)).toContainText('刚刚输入的新句子。');
	await confirm(page).click();
	await expect(input(page)).toHaveText('保留问题');
	await expect(side(page).locator('[data-snapshot]')).toContainText('RetainNote 测试夹具');
});

test('the prompt carries just the previewed database view, without hidden columns or other rows', async ({ page }) => {
	const schema = { columns: [{ name: '状态', type: 'text' }, { name: '内部', type: 'text', hidden: true }], view: 'table' };
	writeArticle('context-db', `---\ntitle: 读书记录\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify(schema)}\n\`\`\`\n`);
	appendToFixture('\n```database\n{"source":"context-db"}\n```\n');
	for (const [slug, title] of [['context-a', '样本甲'], ['context-b', '样本乙']] as const) {
		writeArticle(slug, `---\ntitle: ${title}\npubDate: 2026-10-01\ndraft: true\nparent: context-db\nprops: {"状态":"可见资料","内部":"隐藏信息"}\n---\n\n未提供正文。\n`);
	}
	await openRetainNote(page);
	const block = editor(page).locator('.database-block');
	await block.locator('[data-database-search]').click();
	await block.locator('[data-database-search-input]').fill('样本甲');
	await expect(block.locator('.database-row')).toHaveCount(1);
	await block.locator('[data-database-choose-row="context-a"]').click();
	await block.locator('[data-database-ask]').click();
	await side(page).locator('[data-snapshot] .ai-chip-open').click();
	await expect(preview(page).getByRole('cell', { name: '样本甲', exact: true })).toBeVisible();
	await expect(preview(page)).not.toContainText('以下仅为参考资料');
	await preview(page).getByRole('button', { name: '查看发送原文' }).click();
	const text = await preview(page).locator('pre').innerText();
	expect(text).toContain('以下仅为参考资料');
	await preview(page).getByRole('button', { name: '阅读预览' }).click();
	await expect(preview(page).locator('pre')).toHaveCount(0);
	expect(text).toContain('读书记录');
	expect(text).toContain('已筛选');
	expect(text).toContain('已选 1 行');
	expect(text).toContain('样本甲');
	expect(text).toContain('可见资料');
	expect(text).not.toMatch(/样本乙|隐藏信息|内部|未提供正文/u);
	await page.keyboard.press('Escape');
	await input(page).fill('查看表格');
	const request = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/prompt') && req.postData()?.includes('查看表格') === true);
	await input(page).press('Enter');
	expect((await request).postDataJSON()).toMatchObject({ text: '查看表格', pastes: [text] });
	await expect(side(page).locator('.ai-user .ai-paste').last()).toContainText('读书记录');
	await expect(side(page).locator('[data-snapshot]')).toHaveCount(0);
});
