import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page } from '@playwright/test';

export const slug = 'retainnote-fixture';
const fixture = fileURLToPath(new URL(`./fixtures/blog/${slug}`, import.meta.url));
const articles = (): string => {
	const dir = process.env.RETAINNOTE_BLOG_DIR;
	if (!dir) throw new Error('RETAINNOTE_BLOG_DIR is not set: run through tests/e2e/playwright.config.ts');
	return dir;
};

/** The drive (资料库) the RetainNote shows in the tests: its own folder, emptied and filled by each test. */
const driveRoot = (): string => {
	const dir = process.env.RETAINNOTE_DRIVE_DIR;
	if (!dir) throw new Error('RETAINNOTE_DRIVE_DIR is not set: run through tests/e2e/playwright.config.ts');
	return dir;
};

/** Empties the drive and puts these files in it (`组会/a.pptx`), making their folders. */
export function resetDrive(files: Record<string, string | Buffer>): void {
	rmSync(driveRoot(), { recursive: true, force: true });
	mkdirSync(driveRoot(), { recursive: true });
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(driveRoot(), path)), { recursive: true });
		writeFileSync(join(driveRoot(), path), content);
	}
}

/** Whether the drive has this file or folder. */
export function driveHas(path: string): boolean {
	return existsSync(join(driveRoot(), path));
}

/** Put the fixture article back as it was, whatever the last test saved. */
export function resetFixture(): void {
	const target = join(articles(), slug);
	// The folder itself is kept, only what is in it taken away: on Linux Node's watching of a folder deleted and made again
	// misses some of what is written in it after (docs/dev/2026-12-27-测试在GitHub上跑得慢.md).
	// The server may still be writing in it (a version kept as the last test saved, in ai/history): tried again a moment later.
	for (const name of existsSync(target) ? readdirSync(target) : []) rmSync(join(target, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
	cpSync(fixture, target, { recursive: true });
	resetAuthorPrefs();
}

/**
 * The article put back in a new folder, which ends its sharing: a shared page is known by its folder itself
 * (server/sharing/room.mjs `pageIdentity`), and one shared by a test stays shared for the next. The old one gone for a
 * moment before the new one is made, for Node's watching on Linux to see both (as resetFixture says).
 */
export async function resetFixtureFolder(): Promise<void> {
	rmSync(join(articles(), slug), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
	await new Promise((resolve) => setTimeout(resolve, 200));
	resetFixture();
}

/**
 * What follows the author from device to device (server/author-prefs.mjs: the starred models, the left column, the
 * unsent words) let go, as a test before may have left them: kept by the server, not in the test's own browser.
 */
export function resetAuthorPrefs(): void {
	rmSync(`${articles()}-chats/drafts.json`, { force: true });
	if (!existsSync(settingsPath())) return;
	const saved = JSON.parse(readFileSync(settingsPath(), 'utf8'));
	if (!saved.authorPrefs) return;
	delete saved.authorPrefs;
	writeFileSync(settingsPath(), JSON.stringify(saved));
}

/** What the block menu, open, has beside one of its entries (`turn-into`, `color`), opened by pointing at it. */
export async function submenuItem(page: Page, owner: 'turn-into' | 'color', key: string): Promise<Locator> {
	await page.locator(`.milkdown-block-menu [data-key="${owner}"]`).hover();
	const item = page.locator(`.block-submenu [data-key="${key}"]`);
	await expect(item).toBeVisible();
	return item;
}

/** Whether the copy of blog/ has an article in this folder. */
export function blogHasArticle(folder: string): boolean {
	return existsSync(join(articles(), folder, 'index.md'));
}

/** Puts another article into the copy of blog/: `blog/<folder>/index.md`. */
export function writeArticle(folder: string, markdown: string): void {
	mkdirSync(join(articles(), folder), { recursive: true });
	writeFileSync(join(articles(), folder, 'index.md'), markdown);
}

/** Removes an article a test made (a copy, a renamed fixture) from the copy of blog/. */
export function removeArticle(folder: string): void {
	// The server may be writing in it still (a history, its index): tried again.
	rmSync(join(articles(), folder), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** Add Markdown to the end of the fixture copy before the RetainNote opens it. */
export function appendToFixture(markdown: string): void {
	appendFileSync(join(articles(), slug, 'index.md'), markdown);
}

/** Change the fixture copy's Markdown before the RetainNote opens it. */
export function editFixture(change: (markdown: string) => string): void {
	const index = join(articles(), slug, 'index.md');
	writeFileSync(index, change(readFileSync(index, 'utf8')));
}

/** Put a file into the fixture copy (`img/plot.png`), making its folders. */
export function writeFixtureFile(path: string, content: string | Buffer): void {
	const target = join(articles(), slug, path);
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, content);
}

/** Whether the fixture copy has this file or folder. */
export function fixtureHas(path: string): boolean {
	return existsSync(join(articles(), slug, path));
}

/** The article's Markdown as the RetainNote saved it. */
export function savedMarkdown(): string {
	return readFileSync(join(articles(), slug, 'index.md'), 'utf8');
}

/**
 * Open the fixture in the RetainNote and wait until the editor and its molecules
 * are drawn. Edits stay unsaved until ⌘S, unless `autosaveDelay` says when
 * the RetainNote saves them by itself.
 */
/** `settled` false: the article may change as it is shown (a database block from before made a database of its own), not 已载入 then. */
export async function openRetainNote(page: Page, { autosaveDelay = 600_000, settled = true }: { autosaveDelay?: number; settled?: boolean } = {}): Promise<void> {
	await page.addInitScript((delay) => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = delay;
	}, autosaveDelay);
	await page.goto(`/retainnote?article=${slug}`);
	await expect(page.locator('#crepe-editor .milkdown .ProseMirror')).toBeVisible();
	if (settled) await expect(page.locator('#save-status')).toHaveText('已载入');
	await expect(scienceBlock(page, 'SMILES').locator('.science-block-preview svg').first()).toBeVisible();
	await expect(scienceBlock(page, 'SDF').locator('.science-block-preview svg').first()).toBeVisible();
	await expect(scienceBlock(page, 'XYZ').locator('.science-block-preview canvas').first()).toBeVisible();
}

/** Lets one work in what `block` holds (a widget's page, a 3D molecule, an app): its 点击操作, shown as it is pointed at. */
export async function workIn(block: Locator): Promise<void> {
	await block.scrollIntoViewIfNeeded();
	await block.hover({ position: { x: 20, y: 20 } });
	await block.getByRole('button', { name: '点击操作' }).click();
}

/** An entry of the workspace's menu at the foot of the left column (回收站, 设置), by its id. */
/**
 * Goes to one of the left column's functions (全部页面 `#open-table`, 资料库 `#open-drive`, 小程序 `#open-apps`, 待看
 * `#open-to-review`): its row if the author pinned it there, else its line in the 更多 menu (nothing is pinned at first).
 */
export async function openFunction(page: Page, selector: '#open-table' | '#open-drive' | '#open-apps' | '#open-to-review'): Promise<void> {
	const target = page.locator(selector);
	// A menu just used is still springing out: waited for, or its line would be taken for a row.
	await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
	if (!(await target.isVisible())) await page.locator('#open-apps-menu').click();
	await target.click();
}

/** The plugin commands shown in the left column (`places: ['sidebar']`) now, by label: they are in the 更多 menu unless pinned. */
export async function sidebarCommands(page: Page): Promise<string[]> {
	await page.locator('#open-apps-menu').click();
	const labels = await page.locator('[role="menuitem"][data-command]').allTextContents();
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
	return labels.map((label) => label.trim());
}

/** Runs a plugin's command of the left column, from the 更多 menu. */
export async function runSidebarCommand(page: Page, label: string): Promise<void> {
	await page.locator('#open-apps-menu').click();
	await page.locator('[role="menuitem"][data-command]', { hasText: label }).click();
}

export async function workspaceMenu(page: Page, id: string): Promise<void> {
	await page.locator('#workspace-menu').click();
	// What brings pages in is in a menu of its own there.
	if (/^import-|^clip-web$/u.test(id)) await page.locator('#import-menu').click();
	const item = page.locator(`#${id}`);
	await item.click();
	// The portal stays mounted during exit. Wait for its focus handoff before the next action.
	await expect(item).toHaveCount(0);
}

/** An item of a menu beside the one open, `branch` opened first: the pointer moved to it as a hand does, not at once. */
export async function menuBranch(page: Page, branch: string, name: string): Promise<Locator> {
	await page.getByRole('menuitem', { name: branch, exact: true }).click();
	const item = page.getByRole('menuitem', { name, exact: true });
	await expect(item).toBeVisible();
	const box = (await item.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
	return item;
}

/** The menu of a heading of the left column (工作区, 常用), an item taken. */
export async function sectionMenu(page: Page, heading: string, name: string): Promise<void> {
	await page.getByRole('button', { name: `${heading} 的更多操作` }).click();
	await page.getByRole('menuitem', { name, exact: true }).click();
}

/** The pages of 设置 (shell/dialogs/settings-registry.ts), as its column lists them. */
export type SettingsPage = 'general' | 'ai' | 'auto' | 'connect' | 'plugins' | 'upkeep';

/**
 * The parts 设置 had before it was six pages (each its `#settings-<part>` still): the page each is on now, and how it is
 * shown there: under a fold (`fold`), chosen in the AI page's list (`config`), a tab of 诊断 (`tab`).
 */
const SETTINGS_PARTS = {
	locale: { page: 'general' },
	theme: { page: 'general' },
	editing: { page: 'general' },
	files: { page: 'general', fold: 'general-more' },
	remote: { page: 'connect' },
	notion: { page: 'connect' },
	reach: { page: 'connect' },
	'ai-models': { page: 'ai' },
	'ai-vision': { page: 'ai', config: 'ai-vision' },
	'ai-search': { page: 'ai', config: 'ai-search' },
	'ai-usage': { page: 'ai', config: 'ai-usage' },
	'ai-memory': { page: 'auto' },
	'ai-brief': { page: 'auto' },
	'ai-chats': { page: 'auto' },
	plugins: { page: 'plugins' },
	'upkeep-files': { page: 'upkeep', tab: 'upkeep-files' },
	'upkeep-storage': { page: 'upkeep', tab: 'upkeep-storage' },
	'upkeep-errors': { page: 'upkeep', tab: 'upkeep-errors' },
} satisfies Record<string, { page: SettingsPage; fold?: string; config?: string; tab?: string }>;
export type SettingsPart = keyof typeof SETTINGS_PARTS;

/**
 * 设置 opened from the workspace's menu, at a page of it (`general`, `ai`, …: the page shown), or at a part by its old
 * name (语言 `locale`, 打开文件 `files`, 识别图片 `ai-vision`, 插件 `plugins`…): its page chosen in the column, then the
 * fold opened, the AI chosen or the tab it is in; what it shows.
 */
export async function openSettings(page: Page, section: SettingsPage | SettingsPart): Promise<Locator> {
	await workspaceMenu(page, 'open-settings');
	const dialog = page.locator('#settings-dialog');
	if (!(section in SETTINGS_PARTS)) {
		await dialog.locator(`nav [data-section="${section}"]`).click();
		const shown = page.locator(`#settings-page-${section}`);
		await expect(shown).toBeVisible();
		return shown;
	}
	const part: { page: SettingsPage; fold?: string; config?: string; tab?: string } = SETTINGS_PARTS[section as SettingsPart];
	await dialog.locator(`nav [data-section="${part.page}"]`).click();
	if (part.fold) await dialog.locator(`[data-fold-trigger="${part.fold}"]`).click();
	if (part.config) await dialog.locator(`#config-center [data-config-key="${part.config}"]`).click();
	if (part.tab) await dialog.locator(`[data-settings-tab="${part.tab}"]`).click();
	const shown = page.locator(`#settings-${section}`);
	await expect(shown).toBeVisible();
	return shown;
}

/**
 * 设置 › AI, an AI's 「用哪个模型来源」: the ⋯ of the service `name` in its row opened, `item` chosen there (改, 刷新模型,
 * 测一下, 删掉; 「<AI> 不用它了」 for one other AIs use too).
 */
export async function serviceMenu(where: Locator, name: string, item: string | RegExp): Promise<void> {
	await where.getByRole('button', { name: `${name} 的更多操作` }).click();
	await where.page().getByRole('menuitem', { name: item }).click();
}

/** A fold of 设置 (高级, 更多: settings-parts.tsx Fold) opened, if it is not. */
export async function openFold(page: Page, id: string): Promise<void> {
	const trigger = page.locator(`#settings-dialog [data-fold-trigger="${id}"]`);
	if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
}

export const editor = (page: Page): Locator => page.locator('#crepe-editor .milkdown .ProseMirror');
export const popup = (page: Page): Locator => page.locator('.pm-source-popup');
export const popupInput = (page: Page): Locator => page.locator('.pm-source-popup-input');
export const saveStatus = (page: Page): Locator => page.locator('#save-status');
export const inlineFormulas = (page: Page): Locator => editor(page).locator('[data-type="math_inline"], .pm-inline-math');
export const displayFormulas = (page: Page): Locator => editor(page).locator('.pm-display-math');

/** The sheet a block's details are in (@blog/ui block-sheet), while it is open. */
export const blockSheet = (page: Page): Locator => page.locator('dialog.block-sheet[open]');
export const sheetTab = (page: Page, name: string): Locator => blockSheet(page).locator('.block-sheet-tab', { hasText: name });

/** The science block whose caption names this kind (SMILES, SDF, XYZ…). */
export function scienceBlock(page: Page, kind: string): Locator {
	return page.locator('.science-block').filter({ has: page.locator('.science-block-kind', { hasText: new RegExp(`^${kind}$`) }) });
}

/** Open a chemistry block's sheet through its 编辑 button, on 源码; its textarea. */
export async function openSource(page: Page, kind: string): Promise<Locator> {
	const block = scienceBlock(page, kind);
	await block.hover();
	await block.locator('.science-block-edit').click();
	await expect(blockSheet(page)).toBeVisible();
	await sheetTab(page, '源码').click();
	const source = blockSheet(page).locator('.science-sheet-source');
	await expect(source).toBeVisible();
	return source;
}

/**
 * Close the sheet open, as Esc does, and wait until it is gone. In the structure editor Esc first
 * puts down what is in hand (a selection, the bond tool for the lasso); then it closes the sheet.
 */
export async function closeSheet(page: Page): Promise<void> {
	for (let presses = 0; presses < 3 && (await blockSheet(page).count()) > 0; presses += 1) {
		await page.keyboard.press('Escape');
		await page.waitForTimeout(50);
	}
	await expect(blockSheet(page)).toHaveCount(0);
}

/** Paste as a browser would, with the clipboard holding HTML (when given) and plain text. */
export async function paste(page: Page, data: { html?: string; text: string; vscode?: string }): Promise<void> {
	await page.evaluate(({ html, text, vscode }) => {
		const target = document.querySelector('#crepe-editor .milkdown .ProseMirror');
		if (!target) throw new Error('no editor');
		const clipboard = new DataTransfer();
		if (html) clipboard.setData('text/html', html);
		clipboard.setData('text/plain', text);
		// What VS Code puts on the clipboard besides: the language of what was copied.
		if (vscode) clipboard.setData('vscode-editor-data', JSON.stringify({ version: 1, mode: vscode }));
		target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
}

/** Put the caret at the end of the paragraph holding this text. */
export async function caretAfter(page: Page, text: string): Promise<void> {
	await editor(page).getByText(text, { exact: true }).click();
	await page.keyboard.press('End');
}

/** What the stand-in RetainMol (fake-retainmol.mjs) sends back as built. */
export { BUILT_MOL, BUILT_SDF, BUILT_XYZ } from './built-molecule.mjs';

/** The stand-in RetainMol's frame in the sheet open (the RetainNote is pointed at fake-retainmol.mjs). */
export const retainmolFrame = (page: Page) => page.frameLocator('dialog.block-sheet[open] iframe.retainmol-frame');

/** The test server's settings file (the notes' .retainnote-settings.json). */
const settingsPath = (): string => join(articles(), '.retainnote-settings.json');

/**
 * A DeepSeek service of 设置 › AI › 服务 at a stand-in's address (its Anthropic API: what RetainNote's own small jobs ask,
 * cheap-model.mjs), written to the settings as one saved there is; `false`: taken away again (the tests after see none).
 */
export function deepSeekStandIn(url: string | false): void {
	const saved = existsSync(settingsPath()) ? JSON.parse(readFileSync(settingsPath(), 'utf8')) : {};
	const { aiServices: _gone, ...rest } = saved;
	const service = { id: 'svc-deepseek-test', preset: 'deepseek', name: 'DeepSeek', baseUrl: url, anthropicUrl: url, apiKey: 'test-key', keyStyle: 'x-api-key', protocols: { chat: false, responses: false, anthropic: true } };
	writeFileSync(settingsPath(), JSON.stringify(url ? { ...rest, aiServices: { services: [service] } } : rest));
}

/**
 * Said in a conversation's input (`scope`: the side panel, or AI 问答), and its turn waited for whole: these words
 * there, an answer under them, 发送 back. (发送 alone is there too before the turn has begun: what is said next would
 * then be told into this turn, 插话.)
 */
export async function sayTurn(scope: Locator, text: string): Promise<void> {
	const last = () => scope.locator('.ai-user').evaluateAll((all) => all.at(-1)?.getAttribute('data-said') ?? '');
	const before = await last();
	const input = scope.locator('.ai-input .ProseMirror');
	await input.fill(text);
	await input.press('Enter');
	await expect.poll(last).not.toBe(before);
	await expect
		.poll(() => scope.locator('.ai-user, .ai-answer').evaluateAll((all) => all.at(-1)?.classList.contains('ai-answer') ?? false), { timeout: 20_000 })
		.toBe(true);
	await expect(scope.locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 20_000 });
}

const onMac = process.platform === 'darwin';
/** The keys to a line's start and end, and to the start of all there is: a Mac's, or Windows' and Linux's (Ctrl+← goes by words there). */
export const LINE_START = onMac ? 'Meta+ArrowLeft' : 'Home';
export const LINE_END = onMac ? 'Meta+ArrowRight' : 'End';
export const TEXT_START = onMac ? 'Meta+ArrowUp' : 'Control+Home';
/** The keys that, with a digit, turn a block into a kind (blocks/block-actions.ts turnKey). */
export const TURN_KEYS = onMac ? 'Meta+Alt+Digit' : 'Control+Shift+Digit';

/** ＋ at the AI input's left: `name` picked in its menu (附上文件或图片, 提及页面或对话, 引用内容, 固定参考页, 插入分子, 暂存草稿). */
export async function composerAdd(chat: Locator, name: string): Promise<void> {
	await chat.getByRole('button', { name: '添加', exact: true }).click();
	await chat.page().locator('[data-slot="ai.composer.add"]').getByRole('menuitem', { name }).click();
}

/** The search field over the conversations' list, shown by its icon when it is not. */
export async function chatFilter(page: Page): Promise<Locator> {
	const field = page.locator('#chat-filter');
	if (!(await field.count())) await page.locator('#chat-search-toggle').click();
	await expect(field).toBeVisible();
	return field;
}

/** Whether `url` is of the Mermaid package itself (not of our code that uses it): from its sources, or as built. */
export const asksForMermaid = (url: string): boolean => /mermaid/u.test(url.split('/node_modules/')[1] ?? '') || /\/mermaid\.core-[\w-]+\.js/u.test(url);
