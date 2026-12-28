import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

import { editor, removeArticle, saveStatus, writeArticle } from '../retainnote.ts';
import type { BlockSample } from './blocks.ts';

/** The page the operations are tried on, and the one they are pasted in from another. */
export const PAGE = 'writing-page';
export const OTHER = 'writing-other';

const root = () => process.env.RETAINNOTE_BLOG_DIR!;
const front = (title: string) => `---\ntitle: '${title}'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n---\n\n`;

/** What is round the block tried: a line above and below it, then the places a block can go into. */
export const AROUND = {
	above: '上面一段。',
	below: '下面一段。',
	places: '- 列表甲\n- 列表乙\n\n中间一段。\n\n<details>\n<summary>折叠标题</summary>\n\n折叠里。\n\n</details>\n\n> 引用里。\n\n结尾。',
};

/** The page's body: the parts given, a blank line between. */
export const body = (...parts: string[]): string => `${parts.filter(Boolean).join('\n\n')}\n`;

export function writePages(sample: BlockSample): string {
	const markdown = body(AROUND.above, sample.markdown, AROUND.below, AROUND.places);
	for (const folder of [PAGE, OTHER]) removeArticle(folder);
	writeArticle(PAGE, front('写作测试') + markdown);
	writeArticle(OTHER, front('写作另一页') + '另一页的正文。\n');
	for (const [path, content] of Object.entries(sample.files ?? {})) {
		mkdirSync(dirname(join(root(), PAGE, path)), { recursive: true });
		writeFileSync(join(root(), PAGE, path), content);
	}
	return markdown;
}

export function cleanPages(): void {
	for (const folder of [PAGE, OTHER]) removeArticle(folder);
}

export const has = (folder: string, path: string): boolean => existsSync(join(root(), folder, path));
/** The Markdown of a page as saved, without its front matter. */
export const bodyOf = (folder: string): string => readFileSync(join(root(), folder, 'index.md'), 'utf8').replaceAll('\r\n', '\n').replace(/^---\n[\s\S]*?\n---\n\s*/u, '');

export async function openPage(page: Page, folder = PAGE): Promise<void> {
	await page.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 600_000;
	});
	await page.goto(`/retainnote?article=${folder}`);
	await expect(editor(page)).toBeVisible();
	await expect(saveStatus(page)).toHaveText('已载入');
}

export async function save(page: Page, folder = PAGE): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText(/^(已保存|已载入)$/u);
	return bodyOf(folder);
}

/** What ⌘C (or ⌘X) put on the clipboard. */
export async function copied(page: Page, key: 'c' | 'x' = 'c'): Promise<Record<string, string>> {
	await page.evaluate(() => {
		const it = window as { taken?: Record<string, string> | null };
		it.taken = null;
		const take = (event: Event) => {
			const data = (event as ClipboardEvent).clipboardData!;
			it.taken = Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
		};
		window.addEventListener('copy', take, { once: true });
		window.addEventListener('cut', take, { once: true });
	});
	await page.keyboard.press(`ControlOrMeta+${key}`);
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

export async function pasteHere(page: Page, data: Record<string, string>): Promise<void> {
	await page.evaluate((kinds) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(kinds)) clipboard.setData(type, value);
		(document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	// Files are copied along first, from another page: a moment.
	await page.waitForTimeout(80);
}

/** The block tried: the second at the top of the page. */
export const tried = (page: Page): Locator => editor(page).locator(':scope > :not(.ProseMirror-widget)').nth(1);

/** The block selected by its handle, as a hand does, its menu closed again. */
export async function selectTried(page: Page): Promise<void> {
	const block = tried(page);
	await block.scrollIntoViewIfNeeded();
	// Columns whole: their own grip, over their right end (a block's handle is that of the block in the column).
	const whole = block.locator('.columns-grip');
	if (await whole.count()) {
		await block.hover();
		await whole.click();
		await page.keyboard.press('Escape');
		return;
	}
	const box = (await block.boundingBox())!;
	const grip = page.locator('.milkdown-block-handle .operation-item').last();
	// In from the margin, as a hand goes for it (over a video's own page no movement is told).
	await page.mouse.move(box.x - 20, box.y - 30);
	await page.mouse.move(box.x - 4, box.y + Math.min(14, box.height / 2), { steps: 6 });
	await expect.poll(async () => { const at = (await grip.boundingBox())?.y ?? -500; return at > box.y - 8 && at < box.y + Math.max(30, box.height); }).toBe(true);
	await grip.click({ force: true });
	await page.keyboard.press('Escape');
}

/** The caret at the end of the line of these words. */
export async function caretAt(page: Page, words: string): Promise<void> {
	await editor(page).getByText(words, { exact: true }).click();
	await page.keyboard.press('End');
}
