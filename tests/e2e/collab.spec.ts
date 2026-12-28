import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { appendToFixture, resetFixture, savedMarkdown, slug } from './retainnote.ts';

// 实时协同（试验）: the same page open in two windows (or a window and another device, 其他设备访问), edited together as
// they type: each sees the other's words and caret, nothing to choose between (no 合并冲突), the file on disk the two
// together (written back by one of them), ⌘Z taking back only one's own typing. Off, the pages save as they always did
// (multi-device.spec.ts, disk.spec.ts).

const fixture = join(import.meta.dirname, 'fixtures', 'blog', slug, 'index.md');

/** The windows of a test, closed after it (one left open would go on sharing, and writing, the next test's page). */
let contexts: BrowserContext[] = [];

/** A window (its own browser: its own storage), 实时协同 on unless `on` is false; `named`, another device's. */
async function device(browser: Browser, { named = '', on = true }: { named?: string; on?: boolean } = {}): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...(named ? { extraHTTPHeaders: { 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent(named) } } : {}) });
	contexts.push(context);
	const page = await context.newPage();
	await page.addInitScript((live) => {
		localStorage.setItem('retainnote.live-collab', JSON.stringify(live));
	}, on);
	return page;
}

const editor = (page: Page) => page.locator('#crepe-editor .ProseMirror');
const opening = (page: Page) => editor(page).locator('p', { hasText: '开头段落' });

async function open(page: Page): Promise<void> {
	await page.goto(`/retainnote?article=${slug}`);
	await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
}

/** A paragraph's words as written, without the others' carets drawn in it (their names). */
const words = (page: Page) => opening(page).evaluate((paragraph) => {
	const copy = paragraph.cloneNode(true) as HTMLElement;
	for (const cursor of copy.querySelectorAll('.ProseMirror-yjs-cursor')) cursor.remove();
	return copy.textContent ?? '';
});

/** The file but its first paragraph (the one typed in): the rest is to stay as written. */
const rest = (markdown: string) => markdown.split('\n').filter((line) => !line.includes('开头段落')).join('\n');

test.beforeEach(() => {
	// The live server can still be flushing the previous document. Its revision
	// check retires stale snapshots after the fixture is replaced.
	resetFixture();
});

test.afterEach(async () => {
	for (const context of contexts) await context.close();
	contexts = [];
});

test('two windows type in the same paragraph: both see both, no conflict to choose, the other’s caret shown; the file is the two together; ⌘Z takes back only one’s own', async ({ browser }) => {
	test.setTimeout(120_000);
	const mac = await device(browser);
	const other = await device(browser);
	await open(mac);
	await open(other);

	await opening(mac).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('Mac甲');
	await expect(opening(other)).toContainText('Mac甲');
	await opening(other).click({ position: { x: 2, y: 8 } });
	await other.keyboard.type('窗口乙');
	await expect(opening(mac)).toContainText('窗口乙');
	await expect(opening(mac)).toContainText('Mac甲');
	await expect(opening(other)).toContainText('Mac甲');
	// Nothing to choose between: they typed together.
	for (const page of [mac, other]) {
		await expect(page.locator('#merge-review')).toBeHidden();
		await expect(page.locator('#review-bar')).toBeHidden();
	}
	// Each sees where the other is, named.
	await expect(editor(mac).locator('.ProseMirror-yjs-cursor')).toBeVisible();
	await expect(editor(other).locator('.ProseMirror-yjs-cursor')).toBeVisible();
	await expect(editor(mac).locator('.ProseMirror-yjs-cursor .retainnote-peer-name')).toHaveText('另一个窗口');
	// Blocks drawn by views of their own came through the other's edits: formulas, molecules.
	for (const page of [mac, other]) {
		await expect(editor(page).locator('.science-block-preview svg').first()).toBeVisible();
		await expect(editor(page).locator('.katex').first()).toBeVisible();
	}

	// Written back (by one of them) a while after the typing stops: the two together, the rest of the file as it was.
	const typed = (await words(mac)).split('，')[0]!;
	expect(typed).toContain('Mac甲');
	expect(typed).toContain('窗口乙');
	await expect.poll(() => savedMarkdown().includes(`${typed}，`), { timeout: 20_000 }).toBe(true);
	expect(rest(savedMarkdown())).toBe(rest(readFileSync(fixture, 'utf8')));

	// ⌘Z on the Mac: its own typing taken back, the other window's kept, on both.
	await opening(mac).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.press('ControlOrMeta+z');
	await expect(opening(mac)).not.toContainText('Mac甲');
	await expect(opening(mac)).toContainText('窗口乙');
	await expect(opening(other)).not.toContainText('Mac甲');
	await expect(opening(other)).toContainText('窗口乙');
	await expect.poll(() => savedMarkdown().includes('Mac甲'), { timeout: 20_000 }).toBe(false);
	expect(savedMarkdown()).toContain('窗口乙');
	expect(rest(savedMarkdown())).toBe(rest(readFileSync(fixture, 'utf8')));
	// Not the other's: undone on the Mac, ⌘Z there has nothing more of the Mac's to take back.
	await mac.keyboard.press('ControlOrMeta+z');
	await expect(opening(mac)).toContainText('窗口乙');
});

test('a toggle’s title is shared with its formats, a line each types in; folded in one window, it is not in the other, and stays so as the other writes in it', async ({ browser }) => {
	test.setTimeout(120_000);
	appendToFixture('\n<details>\n<summary>推导 <b>一</b></summary>\n\n里面。\n\n</details>\n');
	const mac = await device(browser);
	const other = await device(browser);
	await open(mac);
	await open(other);
	const title = (page: Page) => editor(page).locator('.toggle-summary');
	await expect(title(other).locator('strong')).toHaveText('一');
	// Both bound to the shared page (the body is drawn anew as it is, the caret at its start).
	for (const [from, to, words] of [[mac, other, '甲窗'], [other, mac, '乙窗']] as const) {
		await opening(from).click({ position: { x: 2, y: 8 } });
		await from.keyboard.type(words);
		await expect(opening(to)).toContainText(words);
	}
	await editor(mac).locator('.toggle-arrow').click();
	await expect(editor(mac).getByText('里面。')).toBeHidden();
	await editor(other).getByText('里面。').click();
	await other.keyboard.press('End');
	await other.keyboard.type('写');
	await title(other).click();
	await other.keyboard.press('End');
	await other.keyboard.type('乙');
	await expect(title(mac)).toContainText('一乙');
	await expect(editor(mac).locator('.toggle-block')).toHaveClass(/is-folded/u);
	await expect(editor(other).locator('.toggle-block')).not.toHaveClass(/is-folded/u);
	await title(mac).click();
	await mac.keyboard.press('Home');
	await mac.keyboard.type('**甲**');
	await expect(title(other).locator('strong').first()).toHaveText('甲');
	await expect(editor(other).locator('.toggle-block')).toHaveCount(1);
	await expect.poll(() => savedMarkdown().replaceAll('\r\n', '\n'), { timeout: 20_000 }).toMatch(/<summary><strong>甲<\/strong>推导 <strong>一(?:乙<\/strong>|<\/strong>乙)<\/summary>\n\n里面。写\n\n<\/details>/u);
});

test('another device comes in by 其他设备访问: its caret named by its name here', async ({ browser }) => {
	const mac = await device(browser);
	const ipad = await device(browser, { named: '我的 iPad' });
	await open(mac);
	await open(ipad);
	await opening(ipad).click({ position: { x: 2, y: 8 } });
	await ipad.keyboard.type('平板写的');
	await expect(opening(mac)).toContainText('平板写的');
	await expect(editor(mac).locator('.ProseMirror-yjs-cursor .retainnote-peer-name')).toHaveText('我的 iPad');
	await opening(mac).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('电脑写的');
	// On the iPad, the Mac's caret is the Mac's (by its machine name), not another window of its own.
	await expect(editor(ipad).locator('.ProseMirror-yjs-cursor .retainnote-peer-name')).toBeVisible();
	await expect(editor(ipad).locator('.ProseMirror-yjs-cursor .retainnote-peer-name')).not.toHaveText('另一个窗口');
	await expect(opening(ipad)).toContainText('电脑写的');
});

test('off (the default), nothing is shared: no line to the server, nothing seen elsewhere as it is typed; saved as it always was', async ({ browser }) => {
	const mac = await device(browser, { on: false });
	const other = await device(browser, { on: false });
	const lines: string[] = [];
	for (const page of [mac, other]) page.on('websocket', (socket) => lines.push(socket.url()));
	// The Mac saves when told (⌘S), as multi-device.spec.ts's.
	await mac.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 600_000;
	});
	await open(mac);
	await open(other);
	await opening(mac).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('只在 Mac 上');
	await mac.waitForTimeout(1500);
	await expect(opening(other)).not.toContainText('只在 Mac 上');
	await expect(editor(mac).locator('.ProseMirror-yjs-cursor')).toHaveCount(0);
	expect(lines.filter((url) => url.includes('/api/retainnote/collab'))).toEqual([]);
	await mac.keyboard.press('ControlOrMeta+s');
	await expect(mac.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	expect(savedMarkdown()).toContain('只在 Mac 上开头段落');
});
