import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

import { blockSheet, openStudio, resetFixture, writeFixtureFile } from './studio.ts';

/**
 * The terminal after t3code's (MIT; THIRD_PARTY_NOTICES.md): a page's file it prints the path of, clicked, opened in
 * RetainNote; a path outside the notes and the drive said not to be opened; lines selected, 问 AI, sent with what is
 * said next.
 */

const PLOT = readFileSync(new URL('./fixtures/plot.png', import.meta.url));

async function run(page: Page, command: string): Promise<void> {
	await page.locator('#terminal-screen .xterm-helper-textarea').focus();
	await page.keyboard.type(command);
	await page.keyboard.press('Enter');
}

/** Where on the screen `text` is in the terminal's last row holding it (its middle, its start, its end). */
async function placeOf(page: Page, text: string): Promise<{ x: number; y: number; left: number; right: number }> {
	return page.evaluate((text) => {
		const rows = [...document.querySelectorAll('#terminal-screen .xterm-rows > div')].filter((row) => row.textContent?.includes(text));
		const row = rows.at(-1)!;
		// The characters of the row's text, each in the element drawing it.
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		const nodes: Text[] = [];
		for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
		const whole = nodes.map((node) => node.data).join('');
		const at = whole.lastIndexOf(text);
		const point = (offset: number) => {
			let left = offset;
			for (const node of nodes) {
				if (left <= node.data.length) return { node, offset: left };
				left -= node.data.length;
			}
			return { node: nodes.at(-1)!, offset: nodes.at(-1)!.data.length };
		};
		const range = document.createRange();
		const start = point(at);
		const end = point(at + text.length);
		range.setStart(start.node, start.offset);
		range.setEnd(end.node, end.offset);
		const box = range.getBoundingClientRect();
		return { x: box.left + box.width / 2, y: box.top + box.height / 2, left: box.left + 2, right: box.right - 2 };
	}, text);
}

test.beforeEach(async ({ page }) => {
	// The first run may compile tools/studio-terminal.
	test.slow();
	resetFixture();
	await page.addInitScript(() => localStorage.setItem('studio.terminal-cwd', 'root'));
	await openStudio(page);
	await page.locator('#side-tab-terminal').click();
	await expect(page.locator('#terminal-screen')).toHaveAttribute('data-state', 'running', { timeout: 120_000 });
	// A new shell: what is typed before it has started can be lost on a busy machine.
	await page.waitForTimeout(1000);
});

test('a page’s file printed by its path (and line), clicked: opened in RetainNote; one outside the notes, said not to be', async ({ page }) => {
	writeFixtureFile('assets/plot.png', PLOT);
	await run(page, 'clear; echo "图在 blog/studio-fixture/assets/plot.png:3 里"; echo "and /etc/hosts too"');
	await expect(page.locator('#terminal-screen .xterm-rows')).toContainText('and /etc/hosts too');
	const path = await placeOf(page, 'blog/studio-fixture/assets/plot.png:3');
	// The pointer on it first: the terminal finds the link under it (and underlines it).
	await page.mouse.move(path.x, path.y);
	await page.waitForTimeout(300);
	await page.mouse.click(path.x, path.y);
	await expect(blockSheet(page).locator('.file-preview-stage img')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(blockSheet(page)).toHaveCount(0);
	const outside = await placeOf(page, '/etc/hosts');
	await page.mouse.move(outside.x, outside.y);
	await page.waitForTimeout(200);
	await page.mouse.click(outside.x, outside.y);
	await expect(page.locator('.studio-toast')).toContainText('只能打开笔记和资料库里的文件：/etc/hosts');
});

test('lines selected in the terminal, 问 AI: in the AI panel as 终端 · 第 N 行, sent with what is said next', async ({ page }) => {
	await run(page, 'clear; echo "SCF failed to converge at cycle 128"');
	await expect(page.locator('#terminal-screen .xterm-rows')).toContainText('SCF failed to converge at cycle 128');
	const line = await placeOf(page, 'SCF failed to converge at cycle 128');
	await page.mouse.move(line.left, line.y);
	await page.mouse.down();
	await page.mouse.move(line.right, line.y, { steps: 5 });
	await page.mouse.up();
	const ask = page.locator('#terminal-screen .terminal-ask');
	await expect(ask).toBeVisible();
	await ask.click();
	const pane = page.locator('#side-ai');
	await expect(pane).toBeVisible();
	const chip = pane.locator('.ai-paste-chip');
	await expect(chip).toHaveText(/^终端 · 第 \d+ 行/u);
	await expect(chip).toHaveAttribute('title', /SCF failed to converge at cycle 128/u);
	await expect(ask).toBeHidden();
});
