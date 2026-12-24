import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, blockSheet, editor, openSettings, openRetainNote, resetFixture, sheetTab, slug, writeFixtureFile } from './retainnote.ts';

// A text file of the article (a script, data) read and changed in the RetainNote (files/file-editor.ts): from its block in
// the article (编辑, a double-click) and from the 文件 tab; saved back to the file, its preview drawn again.

const onDisk = (path: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, slug, path), 'utf8');
const code = (page: Page) => blockSheet(page).locator('.file-editor .cm-content');
/** The RetainNote asked to open a file with its program (`open`), or to show it in Finder (`reveal`): what it named. */
const asked = (page: Page, action: 'open' | 'reveal') =>
	page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`/api/retainnote/articles/${slug}/${action}`)).then((request) => request.postDataJSON().path as string);

test.beforeEach(() => resetFixture());

test('mixed endings, BOM, failed close, a recovered draft and a copy preserve both authors', async ({ page }) => {
	const path = 'assets/opt.py';
	const original = '\ufeffa = 1\r\nb = 1\nc = 1\r';
	writeFixtureFile(path, original);
	appendToFixture('\n[opt.py](./assets/opt.py)\n');
	await openRetainNote(page);
	const link = editor(page).getByRole('link', { name: 'opt.py' });
	await link.click();
	await expect(code(page)).toContainText('c = 1');
	await code(page).press('ControlOrMeta+Home');
	await page.keyboard.type('#');
	await page.keyboard.press('ControlOrMeta+s');
	await expect.poll(() => onDisk(path)).toBe(original.replace('a =', '#a ='));
	await page.keyboard.type('x');
	writeFixtureFile(path, 'external');
	await page.keyboard.press('Escape');
	await expect(blockSheet(page).locator('.file-editor-conflict')).toContainText('未覆盖');
	await blockSheet(page).getByText('比较磁盘版本').click();
	await expect(blockSheet(page).locator('.file-history-text')).toHaveText('external');
	await blockSheet(page).getByText('关闭并保留草稿').click();
	await link.click();
	await expect(code(page)).toContainText('#xa = 1');
	await blockSheet(page).getByRole('button', { name: '另存副本' }).click();
	await expect(blockSheet(page)).toHaveCount(0);
	expect(onDisk('assets/opt-copy.py')).toBe(original.replace('a =', '#xa ='));
	expect(onDisk(path)).toBe('external');
});

test('replacing a dirty editor during a conflicting save leaves a draft for that file only', async ({ page }) => {
	const path = 'assets/opt.py';
	writeFixtureFile(path, 'v1');
	writeFixtureFile('assets/other.py', 'other');
	appendToFixture('\n[opt.py](./assets/opt.py) [other.py](./assets/other.py)\n');
	await openRetainNote(page);
	const link = editor(page).getByRole('link', { name: 'opt.py' });
	await link.click();
	await expect(code(page)).toContainText('v1');
	await code(page).press('ControlOrMeta+Home');
	await page.keyboard.type('draft ');
	writeFixtureFile(path, 'external');
	const response = page.waitForResponse((response) => response.url().includes('/files?') && response.status() === 409);
	// A second open can be requested programmatically while the first modal is up.
	await editor(page).locator('a[href*="other.py"]').evaluate((link) => (link as HTMLElement).click());
	await expect(code(page)).toHaveText('other');
	await response;
	await page.keyboard.press('Escape');
	await link.click();
	await expect(code(page)).toHaveText('draft v1');
	await expect(blockSheet(page).locator('.file-editor-conflict')).toContainText('未保存');
	expect(onDisk(path)).toBe('external');
	expect(onDisk('assets/other.py')).toBe('other');
});

test('editor selection is local and a failed save prevents the external launch', async ({ page }) => {
	const path = 'assets/opt.py';
	writeFixtureFile(path, 'x = 1');
	appendToFixture('\n[opt.py](./assets/opt.py)\n');
	await page.route('**/api/retainnote/external-editors', (route) => route.fulfill({ json: { editors: [{ id: 'vscode', name: 'Code' }, { id: 'cursor', name: 'Cursor' }] } }));
	const launches: string[] = [];
	await page.route('**/articles/*/open', (route) => {
		launches.push(route.request().postDataJSON().editor);
		return route.fulfill({ json: { path } });
	});
	await openRetainNote(page);
	const link = editor(page).getByRole('link', { name: 'opt.py' });
	await link.click();
	const select = blockSheet(page).getByLabel('外部编辑器');
	await select.selectOption('cursor');
	const open = blockSheet(page).getByRole('button', { name: '外部打开' });
	await open.click();
	await expect.poll(() => launches).toEqual(['cursor']);
	await page.keyboard.press('Escape');
	await link.click();
	await expect(select).toHaveValue('cursor');
	await code(page).press('ControlOrMeta+Home');
	await page.keyboard.type('#');
	writeFixtureFile(path, 'external');
	await open.click();
	await expect(blockSheet(page).locator('.file-editor-conflict')).toContainText('未覆盖');
	expect(launches).toEqual(['cursor']);
	page.once('dialog', (dialog) => dialog.accept());
	await blockSheet(page).getByText('重新读取').click();
	await expect(code(page)).toHaveText('external');
});

test('a selected script goes to an editable AI draft with line numbers, without saving or sending', async ({ page }) => {
	const original = 'print(1)\r\nprint(2)\r\n';
	writeFixtureFile('assets/opt.py', original);
	appendToFixture('\n[opt.py](./assets/opt.py)\n');
	await openRetainNote(page);
	const link = editor(page).getByRole('link', { name: 'opt.py' });
	await link.click();
	await expect(code(page)).toContainText('print(2)');
	const ask = blockSheet(page).getByRole('button', { name: '选中问 AI' });
	await expect(ask).toBeHidden();
	await code(page).click();
	await page.keyboard.press('ControlOrMeta+a');
	await ask.click();
	await expect(blockSheet(page)).toHaveCount(0);
	const chips = page.locator('#side-ai .ai-paste-chip');
	await expect(chips).toHaveCount(1);
	await expect(chips.first()).toHaveAttribute('title', /assets\/opt\.py#L1-L2.*print\(1\)\nprint\(2\)/su);
	await expect(page.locator('#side-ai .ai-user')).toHaveCount(0);
	expect(onDisk('assets/opt.py')).toEqual(original);

	await link.click();
	await expect(code(page)).toContainText('print(2)');
	await code(page).click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('print(3)');
	await page.keyboard.press('ControlOrMeta+a');
	await ask.click();
	await expect(ask).toBeDisabled();
	await expect(chips).toHaveCount(2);
	await expect(chips.last()).toHaveAttribute('title', /未保存.*print\(3\)/su);
	expect(onDisk('assets/opt.py')).toEqual(original);
});

test('a script in the article is a link; a click on it opens it to read and edit, ⌘S saves it to the file', async ({ page }) => {
	writeFixtureFile('assets/opt.py', 'def step(g):\n    return -g\n');
	appendToFixture('\n优化器见 [opt.py](./assets/opt.py)。\n');
	await openRetainNote(page);
	await editor(page).getByRole('link', { name: 'opt.py' }).click();
	await expect(blockSheet(page)).toContainText('assets/opt.py');
	await expect(code(page)).toContainText('return -g');
	await code(page).click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('# 改过了');
	await expect(blockSheet(page).locator('.file-editor-status')).toHaveText('有改动，⌘S 保存');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(blockSheet(page).locator('.file-editor-status')).toHaveText('已保存');
	expect(onDisk('assets/opt.py')).toBe('def step(g):\n    return -g\n# 改过了');
	await page.keyboard.press('Escape');
	await expect(blockSheet(page)).toHaveCount(0);
	// The article is as it was: the link, nothing put in it.
	await expect(editor(page).getByRole('link', { name: 'opt.py' })).toBeVisible();
	await expect(editor(page).locator('figure.code-file')).toHaveCount(0);
	// Opened again: as saved; and from it, in its own program.
	await editor(page).getByRole('link', { name: 'opt.py' }).click();
	await expect(code(page)).toContainText('# 改过了');
	const opened = asked(page, 'open');
	await blockSheet(page).getByRole('button', { name: '用默认程序打开' }).click();
	expect(await opened).toBe('assets/opt.py');
});

test('how a link to a file opens is chosen for each click: ⌘ with its program, ⌥ in Finder; set in 设置 › 打开文件', async ({ page }) => {
	writeFixtureFile('assets/opt.py', 'x = 1\n');
	writeFixtureFile('assets/paper.pdf', '%PDF-1.4\n');
	appendToFixture('\n优化器见 [opt.py](./assets/opt.py)，论文见 [paper.pdf](./assets/paper.pdf)。\n');
	await openRetainNote(page);
	const script = editor(page).getByRole('link', { name: 'opt.py' });
	let opened = asked(page, 'open');
	await script.click({ modifiers: ['ControlOrMeta'] });
	expect(await opened).toBe('assets/opt.py');
	const shown = asked(page, 'reveal');
	await script.click({ modifiers: ['Alt'] });
	expect(await shown).toBe('assets/opt.py');
	// A PDF: seen in the RetainNote too (file-preview.ts).
	await editor(page).getByRole('link', { name: 'paper.pdf' }).click();
	await expect(blockSheet(page).locator('iframe.file-preview-frame')).toHaveAttribute('src', /assets\/paper\.pdf/u);
	await page.keyboard.press('Escape');
	await expect(blockSheet(page)).toHaveCount(0);

	// A click chosen to open with the program: so it does, at once.
	const settings = await openSettings(page, 'files');
	await settings.locator('#file-open-click').selectOption('app');
	await page.keyboard.press('Escape');
	opened = asked(page, 'open');
	await script.click();
	expect(await opened).toBe('assets/opt.py');
	await expect(blockSheet(page)).toHaveCount(0);
});

test('closed with changes, they are kept', async ({ page }) => {
	writeFixtureFile('assets/data.csv', 'x,y\n1,2\n');
	appendToFixture('\n数据：[data.csv](./assets/data.csv)。\n');
	await openRetainNote(page);
	await editor(page).getByRole('link', { name: 'data.csv' }).click();
	// A table seen as one first (file-preview.ts); its text a button away.
	await blockSheet(page).getByRole('button', { name: '编辑文本' }).click();
	await expect(code(page)).toContainText('1,2');
	await code(page).click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('3,4\n');
	await blockSheet(page).locator('.block-sheet-close').click();
	await expect.poll(() => onDisk('assets/data.csv')).toBe('x,y\n1,2\n3,4\n');
});

test('a text file in the 文件 tab opens in the RetainNote to edit, not in a browser tab', async ({ page }) => {
	writeFixtureFile('assets/run.sh', 'xtb mol.xyz --opt\n');
	await openRetainNote(page);
	const row = page.locator('#file-tree .file-row[data-path="assets/run.sh"]');
	await row.dblclick();
	await expect(code(page)).toContainText('xtb mol.xyz --opt');
	await page.keyboard.press('Escape');
	await row.click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '编辑' })).toBeVisible();
	const opened = asked(page, 'open');
	await page.getByRole('menuitem', { name: '用默认程序打开' }).click();
	expect(await opened).toBe('assets/run.sh');
});

test('a file written over keeps what it was: 历史版本 shows it, 恢复这个版本 brings it back (what was there kept too)', async ({ page }) => {
	writeFixtureFile('assets/opt.py', 'v1\n');
	appendToFixture('\n见 [opt.py](./assets/opt.py)。\n');
	await openRetainNote(page);
	await editor(page).getByRole('link', { name: 'opt.py' }).click();
	await expect(code(page)).toContainText('v1');
	await code(page).click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('v2');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(blockSheet(page).locator('.file-editor-status')).toHaveText('已保存');
	expect(onDisk('assets/opt.py')).toBe('v1\nv2');

	await sheetTab(page, '历史版本').click();
	const rows = blockSheet(page).locator('.file-history-row');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('被覆盖前');
	await expect(blockSheet(page).locator('.file-history-text')).toHaveText('v1\n');
	await blockSheet(page).getByRole('button', { name: '恢复这个版本' }).click();
	await expect.poll(() => onDisk('assets/opt.py')).toBe('v1\n');
	// What was there before is a version now too; the editor shows the file as it is.
	await expect(rows).toHaveCount(2);
	await expect(rows.first()).toContainText('恢复别的版本前');
	await sheetTab(page, '文件').click();
	await expect(code(page)).not.toContainText('v2');
});

test('a file not edited here has its history from the 文件 tab’s menu', async ({ page }) => {
	writeFixtureFile('assets/paper.pdf', '%PDF-1.4\n');
	await openRetainNote(page);
	await page.locator('#file-tree .file-row[data-path="assets/paper.pdf"]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '历史版本…' }).click();
	await expect(blockSheet(page)).toContainText('还没有历史版本');
});
