import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { removeArticle, resetFixture, savedMarkdown, slug, writeArticle, writeFixtureFile } from './retainnote.ts';

const made: string[] = [];
const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const other = 'tools-other-note';

function seed(title: string, more: object[] = []): string {
	const id = `chat-19990909-00000${made.length}-${Date.now()}`;
	const at = Date.now() - 10_000;
	const items = [
		{ kind: 'user', id: 'u1', text: title, context: { article: null, selection: null, mentions: [] }, turn: { startedAt: at, endedAt: at + 5000, ended: 'done' } },
		{ kind: 'message', id: 'm1', text: '见《RetainNote 测试夹具》和《辅助面板第二篇》。\n\n`retainnote-fixture/assets/demo.csv`、`retainnote-fixture/assets/demo.ts:14`、`retainnote-fixture/`。' },
		...more,
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	made.push(id);
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({
		id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null,
		title, named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items,
	}));
	return id;
}

const tools = (page: Page) => page.locator('.note-beside-bar');
const tabs = (page: Page) => tools(page).getByRole('tab');
const start = (page: Page) => page.locator('.tools-start');
const answer = (page: Page) => page.locator('#side-ai .ai-message').first();
const select = (page: Page, id: string) => page.locator(`#chat-list [data-chat="${id}"] .chat-row-title`).click();
const article = (page: Page) => page.locator('#article-title-input');

test.beforeEach(async ({ page }) => {
	resetFixture();
	writeArticle(other, '---\ntitle: 辅助面板第二篇\ndescription: 切换会话和笔记后，回到原来的阅读位置。\npubDate: "2026-12-20"\ntags: []\ndraft: true\n---\n\n第二篇正文。');
	writeFixtureFile('assets/demo.csv', 'x,y\n1,2\n3,4\n');
	writeFixtureFile('assets/demo.ts', Array.from({ length: 300 }, (_, index) => `const row${index} = ${index};`).join('\n'));
	await page.setViewportSize({ width: 1660, height: 900 });
});

test.afterEach(() => {
	removeArticle(other);
	for (const id of made.splice(0)) rmSync(join(chats(), id), { recursive: true, force: true });
});

test('note tabs save edits and remember the selected note and width per chat', async ({ page }) => {
	const one = seed('工作区甲');
	const two = seed('工作区乙');
	// This fixture was created on disk. Wait for the running server to index both titles before rendering links.
	await expect.poll(async () => {
		const response = await page.request.get('/api/retainnote/articles');
		const { articles } = await response.json() as { articles: { slug: string; title: string }[] };
		return articles.find(article => article.slug === other)?.title;
	}).toBe('辅助面板第二篇');
	await page.goto(`/retainnote?chat=${one}`);
	await answer(page).locator(`[data-page="${slug}"]`).click();
	await expect(article(page)).toHaveValue('RetainNote 测试夹具');
	const editor = page.locator('#crepe-editor .ProseMirror');
	await editor.locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
	await page.keyboard.type('切换前的改动');
	await answer(page).locator(`[data-page="${other}"]`).click();
	await expect(article(page)).toHaveValue('辅助面板第二篇');
	await expect.poll(savedMarkdown).toContain('切换前的改动');
	await expect(tabs(page)).toHaveCount(2);
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-tools-notes.png' });
	await tabs(page).first().click();
	await expect(editor).toContainText('切换前的改动');
	const edge = page.locator('.note-beside-edge');
	await edge.press('ArrowLeft');
	const width = await edge.getAttribute('aria-valuenow');
	await tools(page).getByRole('button', { name: '最大化辅助面板' }).click();
	await expect(answer(page)).toBeHidden();
	await tools(page).getByRole('button', { name: '还原辅助面板' }).click();
	await expect(answer(page)).toBeVisible();
	await select(page, two);
	await expect(tools(page)).toBeHidden();
	await expect(page).not.toHaveURL(/note=/u);
	await select(page, one);
	await expect(tabs(page)).toHaveCount(2);
	await expect(edge).toHaveAttribute('aria-valuenow', width!);
	await expect(page).toHaveURL(new RegExp(`note=${slug}`, 'u'));
	await page.reload();
	await expect(tabs(page)).toHaveCount(2);
	await expect(edge).toHaveAttribute('aria-valuenow', width!);
	await expect(article(page)).toHaveValue('RetainNote 测试夹具');
	await tools(page).getByRole('button', { name: '关闭', exact: true }).click();
	await expect(article(page)).toHaveValue('辅助面板第二篇');
	await page.locator('#toggle-side-panel').click();
	await expect(tools(page)).toBeHidden();
	await page.locator('#toggle-side-panel').click();
	await expect(tabs(page)).toHaveCount(1);
	await page.locator('#toggle-sidebar').click();
	await page.setViewportSize({ width: 390, height: 800 });
	await expect(answer(page)).toBeHidden();
	await expect(article(page)).toBeInViewport();
	await tools(page).getByRole('button', { name: '关闭', exact: true }).click({ trial: true });
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-tools-phone.png', animations: 'disabled' });
	await tools(page).getByRole('button', { name: '关闭', exact: true }).click();
	await expect(answer(page)).toBeVisible();
	await page.locator('#toggle-side-panel').click();
	await expect(start(page)).toBeInViewport();
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-tools-start-phone.png', animations: 'disabled' });
	await start(page).getByRole('button', { name: /^笔记/u }).click();
	const picker = page.locator('#quick-find-input');
	await picker.fill('辅助面板第二篇');
	await picker.press('Enter');
	await expect(article(page)).toBeVisible();
	await expect(article(page)).toHaveValue('辅助面板第二篇');
});

test('the same file viewer opens sheets, numbered source and editable note links in separate tabs', async ({ page }) => {
	const id = seed('文件标签');
	await page.goto(`/retainnote?chat=${id}`);
	const view = page.locator('.workbench-file .ai-file-view');
	await answer(page).locator('code.ai-file-ref').filter({ hasText: 'demo.ts' }).click();
	await expect(view.locator('.ai-file-line.is-marked')).toHaveAttribute('data-line', '14');
	const body = view.locator('.ai-file-body');
	await body.evaluate(element => { element.scrollTop = 930; });
	await expect.poll(() => body.evaluate(element => element.scrollTop)).toBe(930);
	await answer(page).locator('code.ai-file-ref').filter({ hasText: 'demo.csv' }).click();
	await expect(view.getByRole('tab', { name: '表格' })).toHaveAttribute('aria-selected', 'true');
	await expect(view.locator('.ai-book-scroll')).toBeVisible();
	if (process.env.E2E_SHOTS) await page.screenshot({ path: '.retainnote-cache/wb-tools-files.png' });
	await view.getByRole('tab', { name: '源码' }).click();
	await expect(view.locator('.ai-file-code')).toContainText('x,y');
	await tabs(page).first().click();
	await expect(view.locator('.ai-file-name')).toHaveText('demo.ts');
	await expect.poll(() => body.evaluate(element => element.scrollTop)).toBe(930);
	await tabs(page).last().click();
	await expect(view.locator('.ai-file-code')).toContainText('x,y');
	await page.reload();
	await expect(tabs(page)).toHaveCount(2);
	await expect(view.locator('.ai-file-code')).toContainText('x,y');
	await answer(page).locator('code.ai-file-ref').filter({ hasText: /^retainnote-fixture\/$/u }).click();
	await view.locator('.ai-file-entry').filter({ hasText: 'index.md' }).click();
	await view.getByRole('button', { name: '在编辑器打开' }).click();
	await expect(article(page)).toHaveValue('RetainNote 测试夹具');
	await expect(tabs(page)).toHaveCount(4);
	await expect(view).toBeHidden();
});

test('the terminal is lent once and never starts on restore or sends commands on chat changes', async ({ page }) => {
	let opened = 0;
	const typed: string[] = [];
	await page.route('**/api/retainnote/terminal', route => {
		opened++;
		return route.fulfill({ json: { url: new URL(route.request().url()).origin.replace(/^http/u, 'ws') + '/mock-terminal', cwd: '/fixtures' } });
	});
	await page.routeWebSocket('**/mock-terminal', socket => {
		socket.onMessage(data => { if (typeof data !== 'string') typed.push(data.toString()); });
	});
	const one = seed('终端甲');
	const two = seed('终端乙');
	await page.goto(`/retainnote?chat=${one}`);
	await expect(answer(page)).toBeVisible();
	await page.locator('#toggle-side-panel').click();
	await start(page).getByRole('button', { name: /^终端/u }).click();
	const screen = page.locator('.article-columns #terminal-screen');
	await expect(screen).toHaveAttribute('data-state', 'running');
	await select(page, two);
	await expect(screen).toBeHidden();
	await select(page, one);
	await expect(screen).toHaveAttribute('data-state', 'running');
	await page.reload();
	await expect(page.getByRole('button', { name: '启动终端' })).toBeVisible();
	expect(opened).toBe(1);
	expect(typed).toEqual([]);
});

test('the corner button opens what can be opened beside a conversation: its changes, its folder, the page’s side panel; shut by the same button', async ({ page }) => {
	const change = (id: string, files: object[], undone: string[] = []) => ({ kind: 'changes', id, from: 'a', to: 'b', files, undone });
	const id = seed('工具面板', [
		change('c1', [{ path: 'retainnote-fixture/assets/demo.csv', status: 'changed', copied: true, added: 1, removed: 1 }, { path: 'retainnote-fixture/gone.md', status: 'added', copied: false }], ['retainnote-fixture/gone.md']),
		change('c2', [{ path: 'retainnote-fixture/assets/demo.ts', status: 'added', copied: false, added: 300, removed: 0 }]),
	]);
	const bare = seed('没改过');
	await page.goto(`/retainnote?chat=${id}`);
	await expect(answer(page)).toBeVisible();
	const button = page.locator('#toggle-side-panel');
	const at = await button.boundingBox();
	await expect(button).toHaveAttribute('aria-pressed', 'false');
	await button.focus();
	await page.keyboard.press('Enter');
	await expect(start(page)).toBeVisible();
	await expect(button).toHaveAttribute('aria-pressed', 'true');
	expect(await button.boundingBox()).toEqual(at);
	await expect(start(page).getByRole('button', { name: /^文件/u })).toBeFocused();
	// What it changed, the latest first; one put back is not listed.
	const changed = start(page).locator('[data-file-changes]');
	await expect(changed).toHaveText([/demo\.ts\+300 −0/u, /demo\.csv\+1 −1/u]);
	if (process.env.E2E_SHOTS) {
		await page.screenshot({ path: '.retainnote-cache/wb-tools-start.png' });
		await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.classList.add('dark'); });
		await page.screenshot({ path: '.retainnote-cache/wb-tools-start-dark.png' });
	}
	await changed.first().click();
	await expect(tabs(page)).toHaveText(['demo.ts']);
	await expect(page.locator('.workbench-file .ai-file-view')).toBeVisible();
	await expect(start(page)).toHaveCount(0);
	// Over a tab: ＋ shows them again, the tab brings its file back.
	await tools(page).getByRole('button', { name: '打开别的工具' }).click();
	await expect(start(page)).toBeVisible();
	await tabs(page).first().click();
	await expect(start(page)).toHaveCount(0);
	await tools(page).getByRole('button', { name: '打开别的工具' }).click();
	await start(page).getByRole('button', { name: /^文件/u }).click();
	await expect(page.locator('.workbench-file .ai-file-entry').first()).toBeVisible();
	await expect(tabs(page)).toHaveCount(2);
	// Shut and open: the tabs as they were.
	await button.click();
	await expect(tools(page)).toBeHidden();
	await expect(button).toHaveAttribute('aria-pressed', 'false');
	await button.click();
	await expect(tabs(page)).toHaveCount(2);
	// The page's own side panel, from here; the same button shuts it.
	await tools(page).getByRole('button', { name: '打开别的工具' }).click();
	await start(page).getByRole('button', { name: /^侧面板/u }).click();
	await expect(tools(page)).toBeHidden();
	await expect(page.locator('#side-panel')).not.toHaveAttribute('inert');
	await expect(button).toHaveAttribute('aria-pressed', 'true');
	await button.click();
	await expect(page.locator('#side-panel')).toHaveAttribute('inert');
	await expect(tools(page)).toBeHidden();
	// A conversation that changed nothing says so.
	await select(page, bare);
	await button.click();
	await expect(start(page)).toContainText('这个对话还没有改过文件');
	await button.click();
	await expect(start(page)).toHaveCount(0);
});
