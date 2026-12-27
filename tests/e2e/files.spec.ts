import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, fixtureHas, openSettings, openRetainNote, resetFixture, saveStatus, savedMarkdown, writeFixtureFile } from './retainnote.ts';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082', 'hex');

const fileRow = (page: Page, path: string): Locator => page.locator(`#file-tree .file-row[data-path="${path}"]`);
const status = (page: Page): Locator => page.locator('#files-status');

async function menu(page: Page, path: string, item: string): Promise<void> {
	await fileRow(page, path).click({ button: 'right' });
	await page.getByRole('menuitem', { name: item }).click();
}

async function rename(page: Page, path: string, name: string): Promise<void> {
	await menu(page, path, '重命名');
	const input = page.locator('.file-name-input');
	await input.fill(name);
	await input.press('Enter');
}

test.beforeEach(() => resetFixture());

test('the panel lists what was put in the page, with folders git has not kept; not the page’s own text and the RetainNote’s files', async ({ page }) => {
	await openRetainNote(page);
	await expect(page.locator('#files-root')).toHaveText('这一页的图片和文件');
	await expect(page.locator('#files-root')).toHaveAttribute('title', 'blog/retainnote-fixture/');
	await expect(page.locator('#file-tree .file-row .file-name')).toHaveText(['img', 'assets']);
});

test('an upload lands by kind, and a file the article does not use is dimmed', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#file-upload-input').setInputFiles([
		{ name: 'Screen Shot 1.png', mimeType: 'image/png', buffer: PNG },
		{ name: 'water.xyz', mimeType: 'text/plain', buffer: Buffer.from('3\nwater\nO 0 0 0\nH 0.76 0.5 0\nH -0.76 0.5 0\n') },
	]);
	await expect(status(page)).toHaveText('已上传 2 个文件');
	await expect(fileRow(page, 'img/Screen-Shot-1.png')).toHaveClass(/is-unused/);
	await expect(fileRow(page, 'assets/water.xyz')).toHaveClass(/is-unused/);
	expect(fixtureHas('img/Screen-Shot-1.png')).toBe(true);
});

test('files dropped from the desktop go into the folder they are dropped on', async ({ page }) => {
	writeFixtureFile('assets/runs/.keep', '');
	await openRetainNote(page);
	await fileRow(page, 'assets/runs').waitFor();
	await page.evaluate(() => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['log'], 'out.log', { type: 'text/plain' }));
		const target = document.querySelector('#file-tree .file-row[data-path="assets/runs"]')!;
		target.dispatchEvent(new DragEvent('dragover', { dataTransfer: transfer, bubbles: true, cancelable: true }));
		target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
	});
	await expect(fileRow(page, 'assets/runs/out.log')).toBeVisible();
	expect(fixtureHas('assets/runs/out.log')).toBe(true);
});

test('renaming a file the article uses rewrites its references', async ({ page }) => {
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n![图](./img/plot.png)\n');
	await openRetainNote(page);
	await expect(fileRow(page, 'img/plot.png')).not.toHaveClass(/is-unused/);

	await rename(page, 'img/plot.png', 'figure.png');
	await expect(status(page)).toHaveText('已移动到 img/figure.png，正文里 1 处引用已同步修改');
	expect(savedMarkdown()).toContain('![图](./img/figure.png)');
	expect(fixtureHas('img/plot.png')).toBe(false);
	await expect(saveStatus(page)).toHaveText('已载入');
	await expect(fileRow(page, 'img/figure.png')).toHaveClass(/is-selected/);
});

test('edits waiting to be saved are saved before a rename, which they then follow', async ({ page }) => {
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n![图](./img/plot.png)\n');
	await openRetainNote(page);
	await editor(page).getByText('开头段落').click();
	await page.keyboard.press('End');
	await page.keyboard.type('还没保存的字');
	await expect(saveStatus(page)).toHaveText('未保存');

	await rename(page, 'img/plot.png', 'figure.png');
	await expect(status(page)).toContainText('1 处引用已同步修改');
	expect(savedMarkdown()).toContain('还没保存的字');
	expect(savedMarkdown()).toContain('![图](./img/figure.png)');
	await expect(saveStatus(page)).not.toHaveText('未保存');
	await expect(editor(page)).toContainText('还没保存的字');
});

test('a file dragged onto a folder moves there', async ({ page }) => {
	writeFixtureFile('assets/water.xyz', '3\nwater\n');
	writeFixtureFile('assets/frames/.keep', '');
	await openRetainNote(page);
	await fileRow(page, 'assets/water.xyz').dragTo(fileRow(page, 'assets/frames'));
	await expect(fileRow(page, 'assets/frames/water.xyz')).toBeVisible();
	expect(fixtureHas('assets/water.xyz')).toBe(false);
});

test('new folders are named in place', async ({ page }) => {
	await openRetainNote(page);
	await fileRow(page, 'assets').click();
	await page.locator('#new-folder').click();
	await page.locator('.file-name-input').fill('orbitals');
	await page.locator('.file-name-input').press('Enter');
	await expect(fileRow(page, 'assets/orbitals')).toBeVisible();
	expect(fixtureHas('assets/orbitals')).toBe(true);
});

test('removing a file the article uses warns first, the file goes to the trash, and 撤销 brings it back', async ({ page }) => {
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n![图](./img/plot.png)\n');
	await openRetainNote(page);

	const messages: string[] = [];
	page.once('dialog', (dialog) => { messages.push(dialog.message()); void dialog.dismiss(); });
	await fileRow(page, 'img/plot.png').click();
	await page.keyboard.press('Delete');
	await expect.poll(() => messages.length).toBe(1);
	expect(messages[0]).toContain('正文里有 1 处引用它');
	expect(fixtureHas('img/plot.png')).toBe(true);

	page.once('dialog', (dialog) => void dialog.accept());
	await menu(page, 'img/plot.png', '移到回收站');
	await expect(fileRow(page, 'img/plot.png')).toHaveCount(0);
	expect(fixtureHas('img/plot.png')).toBe(false);

	await page.locator('.retainnote-toast-action', { hasText: '撤销' }).click();
	await expect(fileRow(page, 'img/plot.png')).toBeVisible();
	expect(fixtureHas('img/plot.png')).toBe(true);
});

test('the article’s own folders cannot be renamed or removed', async ({ page }) => {
	await openRetainNote(page);
	await fileRow(page, 'img').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '重命名' })).toHaveCount(0);
	await expect(page.getByRole('menuitem', { name: '移到回收站' })).toHaveCount(0);
});

test('images open as written, load from the article folder, and are saved unchanged', async ({ page }) => {
	writeFixtureFile('img/plot.png', PNG);
	appendToFixture('\n![图](./img/plot.png)\n\n段落二 ![行内](./img/plot.png "标题") 结束\n');
	await openRetainNote(page);
	await expect(page.locator('#roundtrip-status')).toHaveText('Markdown 完整保留');
	const loaded = editor(page).locator('img[src="/api/retainnote/articles/retainnote-fixture/files/img/plot.png"]');
	await expect(loaded).toHaveCount(2);
	await expect.poll(() => loaded.first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);

	await editor(page).getByText('结尾段落。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('字');
	await expect(saveStatus(page)).toHaveText('未保存');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。字\n\n![图](./img/plot.png)\n\n段落二 ![行内](./img/plot.png "标题") 结束\n');
});

test('with no file yet, one line says where they go; each folder has its own upload button, and an empty one says where to drop', async ({ page }) => {
	await openRetainNote(page);
	const none = page.locator('#file-tree .file-row-empty.is-all');
	await expect(none).toHaveText('还没有图片和文件：拖进来，或点这里上传');
	await expect(page.locator('#file-tree .file-row-empty[data-drop-folder="img"]')).toHaveCount(0);
	let chooser = page.waitForEvent('filechooser');
	await none.getByRole('button').click();
	await (await chooser).setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG });
	await expect(fileRow(page, 'img/cover.png')).toBeVisible();
	await expect(none).toHaveCount(0);
	await expect(page.locator('#file-tree .file-row-empty[data-drop-folder="assets"]')).toHaveText('拖文件到这里，或点击上传');

	await fileRow(page, 'assets').hover();
	chooser = page.waitForEvent('filechooser');
	await fileRow(page, 'assets').getByRole('button', { name: '上传文件到 assets/' }).click();
	await (await chooser).setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG });
	await expect(fileRow(page, 'assets/cover.png')).toBeVisible();
});

test('a whole folder uploads with its folders, made safe, and without system files', async ({ page }) => {
	const desktop = mkdtempSync(join(tmpdir(), 'retainnote-folder-'));
	try {
		mkdirSync(join(desktop, 'My Run', 'frames'), { recursive: true });
		writeFileSync(join(desktop, 'My Run', 'out.log'), 'done');
		writeFileSync(join(desktop, 'My Run', 'frames', '1.xyz'), '3\nwater\n');
		writeFileSync(join(desktop, 'My Run', '.DS_Store'), '');
		await openRetainNote(page);
		await fileRow(page, 'assets').click({ button: 'right' });
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('menuitem', { name: '上传文件夹到这里…' }).click();
		await (await chooser).setFiles(join(desktop, 'My Run'));
		await expect(status(page)).toHaveText('已上传 2 个文件');
		await expect(fileRow(page, 'assets/My-Run/frames/1.xyz')).toBeVisible();
		await expect(fileRow(page, 'assets/My-Run/out.log')).toBeVisible();
		expect(fixtureHas('assets/My-Run/.DS_Store')).toBe(false);
	} finally {
		rmSync(desktop, { recursive: true, force: true });
	}
});

test('设置 › 诊断 › 文件检查: files no page uses go to the trash only when asked; a file a page points at but has not is shown where', async ({ page }) => {
	writeFixtureFile('img/lonely.png', 'x');
	writeFixtureFile('assets/old-data.csv', '1,2');
	writeFixtureFile('assets/plot.html', '<script>fetch("used-by-name.csv")</script>');
	writeFixtureFile('assets/used-by-name.csv', '3,4');
	appendToFixture('\n\n![没有的图](img/gone.png)\n\n```widget\n<iframe src="assets/plot.html"></iframe>\n```\n');
	await openRetainNote(page);
	const shown = await openSettings(page, 'upkeep-files');
	const unused = shown.locator('#files-unused .unused-file');
	await expect(unused.filter({ hasText: 'img/lonely.png' })).toBeVisible();
	await expect(unused.filter({ hasText: 'assets/old-data.csv' })).toBeVisible();
	// Named by the page's own file (a widget reading it): used.
	await expect(unused.filter({ hasText: 'used-by-name.csv' })).toHaveCount(0);
	await expect(unused.filter({ hasText: 'plot.html' })).toHaveCount(0);

	// Not moved unless the question is answered yes.
	const asked = page.locator('#ask-confirm');
	await unused.filter({ hasText: 'img/lonely.png' }).getByRole('button', { name: '移到回收站' }).click();
	await asked.locator('[data-confirm="no"]').click();
	await expect(asked).toHaveCount(0);
	await expect(unused.filter({ hasText: 'img/lonely.png' })).toBeVisible();
	expect(fixtureHas('img/lonely.png')).toBe(true);
	await unused.filter({ hasText: 'img/lonely.png' }).getByRole('button', { name: '移到回收站' }).click();
	await asked.locator('[data-confirm="yes"]').click();
	await expect(unused.filter({ hasText: 'img/lonely.png' })).toHaveCount(0);
	expect(fixtureHas('img/lonely.png')).toBe(false);
	// Those chosen, at once.
	await unused.filter({ hasText: 'assets/old-data.csv' }).getByRole('checkbox').check();
	await shown.getByRole('button', { name: '把选中的 1 个移到回收站' }).click();
	await expect(asked).toContainText('assets/old-data.csv 移到回收站？');
	await asked.locator('[data-confirm="yes"]').click();
	await expect(unused.filter({ hasText: 'assets/old-data.csv' })).toHaveCount(0);
	expect(fixtureHas('assets/old-data.csv')).toBe(false);

	const missing = shown.locator('#files-missing .missing-file', { hasText: 'img/gone.png' });
	await expect(missing).toContainText('图片');
	await missing.getByRole('button', { name: '去看' }).click();
	await expect(page.locator('#settings-dialog')).toHaveCount(0);
	await expect(page.locator('.search-flash')).toBeVisible();
});

test('设置 › 诊断 › 存储占用: the space taken by kind, the biggest files first', async ({ page }) => {
	writeFixtureFile('assets/big-output.log', Buffer.alloc(12 * 1024 * 1024, 120));
	await openRetainNote(page);
	const shown = await openSettings(page, 'upkeep-storage');
	await expect(shown.locator('#storage-total')).toHaveText(/MB$/u);
	const attachments = shown.locator('.storage-kind[data-kind="attachments"]');
	await expect(attachments).toContainText('图片和附件');
	await expect(attachments.locator('.storage-size')).toHaveText(/^12(?:\.\d)? MB$/u);
	await expect(shown.locator('.storage-kind[data-kind="pages"]')).toContainText('页面正文');
	// The biggest by far (the page built for other devices, when another test had it built, is 5 MB), first; named from its kind's folder, no more.
	await expect(shown.locator('#storage-biggest li').first()).toContainText('retainnote-fixture/assets/big-output.log');
	await expect(shown.locator('#storage-biggest li').first()).toContainText(/12(?:\.0)? MB/u);
});
