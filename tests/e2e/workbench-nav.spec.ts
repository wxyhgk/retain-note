import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';
import { chatFilter, openRetainNote, resetFixture, workspaceMenu, openFunction } from './retainnote.ts';

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const library = () => join(chats(), 'library.json');
const seeded: string[] = [];
let previous: Buffer | null;
test.beforeEach(() => {
	resetFixture();
	previous = existsSync(library()) ? readFileSync(library()) : null;
});
test.afterEach(async ({ request }) => {
	for (const id of seeded.splice(0)) {
		await request.post(`/api/retainnote/conversations/${id}/delete`, { data: {} });
		rmSync(join(chats(), id), { recursive: true, force: true });
	}
	if (previous) writeFileSync(library(), previous);
	else rmSync(library(), { force: true });
});

function seed(title: string): string {
	const id = `chat-19990105-00000${seeded.length}-${Date.now()}`;
	seeded.push(id);
	const endedAt = Date.now() - seeded.length * 1000;
	const when = new Date(endedAt).toISOString();
	const items = [
		{ kind: 'user', id: 'u', text: title, turn: { startedAt: endedAt - 10, endedAt, ended: 'done' }, context: { article: null, selection: null, mentions: [] } },
		{ kind: 'message', id: 'm', text: '好的。' },
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, title, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: join(chats(), id), slug: null, named: true, created: when, updated: when, service: null, configOptions: [], items }));
	return id;
}

const enterChats = async (page: Page) => {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page.locator('#chat-list')).toBeVisible();
};

test('workspace navigation shares one column with the page list and follows sidebar collapse', async ({ page }) => {
	await openRetainNote(page);
	const nav = page.locator('#workspace-menu');
	const heading = await page.locator('.workspace-heading').boundingBox();
	const pages = await page.locator('#article-list').boundingBox();
	expect(pages!.y - heading!.y - heading!.height).toBeLessThan(160);
	await expect(page.locator('.article-sidebar').locator('#workspace-nav, #sidebar-pages, #sidebar-chats, #sidebar-drive, #sidebar-apps, #sidebar-automations, #open-assistant')).toHaveCount(0);
	await expect(page.locator('.retainnote-bar .page-path-current')).toContainText('RetainNote 测试夹具');
	await workspaceMenu(page, 'sidebar-automations');
	await expect(page.locator('#automations-dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#automations-dialog')).toBeHidden();
	await page.locator('#sidebar-settings').click();
	await expect(page.locator('#settings-dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await openFunction(page, '#open-drive');
	await expect(page.locator('#drive-view')).toBeVisible();
	await openFunction(page, '#open-apps');
	await expect(page.locator('#apps-view')).toBeVisible();
	await workspaceMenu(page, 'sidebar-pages');
	await expect(page.locator('#crepe-editor')).toBeVisible();
	await workspaceMenu(page, 'sidebar-chats');
	await expect(page.locator('#chat-list')).toBeVisible();
	await page.keyboard.press('ControlOrMeta+Backslash');
	await expect(page.locator('.article-sidebar')).toHaveJSProperty('inert', true);
	await page.locator('#toggle-sidebar').click();
	await expect(page.locator('.article-sidebar')).toHaveJSProperty('inert', false);
	await page.setViewportSize({ width: 390, height: 720 });
	if (await page.locator('.article-sidebar').evaluate((node) => node.hasAttribute('inert'))) await page.locator('#toggle-sidebar').click();
	await expect(nav).toBeInViewport();
	await expect(page.locator('#chat-search-toggle')).toBeInViewport();
	await workspaceMenu(page, 'sidebar-pages');
	await expect(page.locator('#article-list')).toBeVisible();
});

test('topics expand in place, sort, remember folds and create nested folders', async ({ page }) => {
	const id = seed('密度矩阵');
	writeFileSync(library(), JSON.stringify({
		folders: [
			{ id: 'f-top', name: '课题 2', parent: null, created: 1 },
			{ id: 'f-inner', name: '文献', parent: 'f-top', created: 2 },
			{ id: 'f-other', name: '课题 10', parent: null, created: Date.now() },
		],
		chats: { [id]: { folder: 'f-inner' } },
	}));
	await enterChats(page);
	const folders = page.locator('#chat-list .chat-folder-row[data-section="topics"]');
	await expect(folders.locator('.chat-folder-title')).toHaveText(['课题 10', '课题 2']);
	await page.locator('#chat-list-display').click();
	await page.getByRole('menuitemcheckbox', { name: '课题按名称排序' }).click();
	await expect(folders.locator('.chat-folder-title')).toHaveText(['课题 2', '课题 10']);
	await folders.first().locator('.chat-folder-toggle').click();
	const inner = folders.filter({ hasText: '文献' });
	await expect(inner.locator('.chat-folder-count')).toHaveText('• 1');
	await inner.locator('.chat-folder-main').press('ArrowRight');
	const row = page.locator(`#chat-list [data-chat="${id}"]`);
	await expect(row).toHaveAttribute('data-depth', '2');
	await expect(row).toHaveCount(1);
	await page.reload();
	await expect(row).toHaveAttribute('data-depth', '2');
	await expect(folders.first()).toHaveAttribute('data-folder', 'f-top');
	await row.locator('.chat-row-box').press('ArrowLeft');
	await expect(inner.locator('.chat-folder-main')).toBeFocused();
	await inner.locator('.chat-folder-main').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '新建子文件夹' }).click();
	const name = page.locator('.chat-new-folder-name');
	await name.fill('方法');
	await name.press('Enter');
	await expect(folders.filter({ hasText: '方法' })).toHaveAttribute('data-depth', '2');
	await page.locator('#chat-new-topic').click();
	await name.fill('会议记录');
	await name.press('Enter');
	await expect(folders.filter({ hasText: '会议记录' })).toHaveAttribute('data-depth', '0');
	if (process.env.E2E_SHOTS) await page.locator('.article-sidebar').screenshot({ path: '.retainnote-cache/wb-nav.png' });
});

test('unread narrows title search, a single drag keeps both formats and the menu starts a split', async ({ page }) => {
	const first = seed('第一份周报');
	const second = seed('第二份周报');
	await enterChats(page);
	const one = page.locator(`#chat-list [data-chat="${first}"]`);
	const two = page.locator(`#chat-list [data-chat="${second}"]`);
	await one.locator('.chat-row-box').click();
	await expect(one).toHaveClass(/\bactive\b/u);
	await two.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '标为未读' }).click();
	await page.locator('#chat-status-filter').click();
	await page.getByRole('menuitemcheckbox', { name: '未读' }).click();
	await expect(two).toBeVisible();
	await expect(one).toHaveCount(0);
	await (await chatFilter(page)).fill('第一份');
	await expect(page.locator('.chat-list-none')).toBeVisible();
	await page.locator('#chat-clear-status').click();
	await expect(one).toBeVisible();
	// Emptied by Esc, away by another, the focus back on its icon.
	await page.locator('#chat-filter').press('Escape');
	await page.locator('#chat-filter').press('Escape');
	await expect(page.locator('#chat-filter')).toHaveCount(0);
	await expect(page.locator('#chat-search-toggle')).toBeFocused();
	// Its icon opens and shuts it; left empty, it goes.
	await page.locator('#chat-search-toggle').click();
	await expect(page.locator('#chat-filter')).toBeFocused();
	await page.locator('#chat-search-toggle').click();
	await expect(page.locator('#chat-filter')).toHaveCount(0);
	await expect(two).toBeVisible();
	const payload = await two.evaluate((row) => {
		const dataTransfer = new DataTransfer();
		row.dispatchEvent(new DragEvent('dragstart', { dataTransfer, bubbles: true }));
		row.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
		return [dataTransfer.getData('application/x-retainnote-chat'), JSON.parse(dataTransfer.getData('application/x-retainnote-chats'))[0].id];
	});
	expect(payload).toEqual([second, second]);
	await two.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '在右侧分屏打开' }).click();
	await expect(page.locator('.chat-split-frame')).toBeVisible();
	await expect(two).toHaveAttribute('data-split', 'true');
	await expect(two.locator('[data-status="unseen"]')).toHaveCount(0);
	await expect(one).toHaveClass(/\bactive\b/u);
});
