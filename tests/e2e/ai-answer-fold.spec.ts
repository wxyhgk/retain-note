import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, deepSeekStandIn, workspaceMenu } from './retainnote.ts';

/**
 * 回答折叠 (after TextFold and its reader; AnswerFold.tsx, answer-fold.ts): a long answer has its level in the row under it
 * (关键句 ⌄), opened a small panel with the bar of the five levels, folded by its own sentences; what a part leaves out a
 * ⋯ chip at its end (not a …); a part clicked opens in place and closes again (not a click that selects
 * words, nor one on a link, a formula, a file), a heading its section; ⌥1–⌥5 fold the answer pointed at; ⌘ + the wheel
 * over it moves it through the levels, the part under the pointer kept where it is; ⌘F finds what a fold leaves out,
 * opening its part. Not folded while it is written, nor a short one; copied whole, its blocks' handles giving them as
 * written; 新回答默认层级 in the ⋯ menu, kept after a reload. AI 折得更准 clicked, with a cheap model (a stand-in
 * speaking Anthropic's API, as DeepSeek's does): what it wrote, said to be AI 概括, asked once; without one, where one is
 * set up. The AI is fake-agents/fake-acp.mjs (折叠样张: its sample answer).
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const answers = (page: Page) => pane(page).locator('.ai-answer');
/** Its level in the row under it (data-level), opening its panel. */
const bar = (answer: Locator) => answer.locator('.ai-fold-pick');
/** The level's panel (over the row, apart from the answer). */
const panel = (page: Page) => page.locator('.ai-fold-panel');
/** The ⋯ chips where a fold cut a part short. */
const chips = (answer: Locator) => answer.locator('.ai-message .ai-fold-more');
const part = (answer: Locator, words: string) => answer.locator('[data-fold-key]', { hasText: words }).first();
/** The panel's ⋯ menu, and its 新回答默认层级 (the level set at its right). */
const more = (page: Page) => pane(page).locator('.ai-toolbar').getByRole('button', { name: '更多' });
const defaultItem = (page: Page) => page.locator('.ai-toolbar-menu [role="menuitem"]', { hasText: '新回答默认层级' });
const LEVELS = ['全文', '关键句', '简述', '要点', '一句话'];
/** Where the looks are kept (E2E_SHOTS), when asked. */
const SHOTS = process.env.E2E_SHOTS ?? '';

async function openAi(page: Page, width = 340): Promise<void> {
	await page.addInitScript((width) => {
		localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: true, tab: 'ai', width, v: 2 }));
	}, width);
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** The sample asked for, and waited for whole (its bar under it). */
async function sample(page: Page, more = ''): Promise<Locator> {
	const before = await answers(page).evaluateAll((all) => all.at(-1)?.getAttribute('data-item') ?? '');
	await tell(page, `折叠样张${more}`);
	// The last, once it is another than before: those scrolled out of sight are not drawn, so a place among them may change.
	const answer = answers(page).last();
	await expect(answer).not.toHaveAttribute('data-item', before);
	await expect(bar(answer)).toBeVisible({ timeout: 15_000 });
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	// By its id: the transcript draws only what is near the screen, so its place among those drawn may change.
	return pane(page).locator(`.ai-answer[data-item="${await answer.getAttribute('data-item')}"]`);
}

/**
 * An answer to a level, by the bar in its level's panel (shut again after): a click on its stop, or (the panel off the
 * screen, the conversation moved under it as it settles) its keys, ← →.
 */
async function to(answer: Locator, level: string): Promise<void> {
	const n = LEVELS.indexOf(level) + 1;
	await bar(answer).click();
	const slider = panel(answer.page()).locator('.ai-fold-bar');
	if (await slider.isVisible() && (await slider.evaluate((node) => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }))) await slider.locator(`.ai-fold-stop[data-level="${n}"]`).click();
	else {
		const now = Number(await bar(answer).getAttribute('data-level'));
		for (let at = now; at !== n; at += n > at ? 1 : -1) await slider.press(n > at ? 'ArrowRight' : 'ArrowLeft');
	}
	await expect(bar(answer)).toHaveAttribute('data-level', String(n));
	await answer.page().keyboard.press('Escape');
	await expect(panel(answer.page())).toHaveCount(0);
}

/** 新回答默认层级, by the ⋯ menu. */
async function setDefault(page: Page, level: string): Promise<void> {
	await expect(page.locator('.ai-fold-levels, .ai-toolbar-menu')).toHaveCount(0);
	await more(page).click();
	await defaultItem(page).click();
	await page.locator(`.ai-fold-levels [role="menuitem"][data-level="${LEVELS.indexOf(level) + 1}"]`).click();
}

async function defaultNow(page: Page): Promise<string> {
	await expect(page.locator('.ai-fold-levels, .ai-toolbar-menu')).toHaveCount(0);
	await more(page).click();
	const now = (await defaultItem(page).locator('.ai-fold-menu-now').textContent()) ?? '';
	await page.keyboard.press('Escape');
	return now;
}

/** A click that does what the reader's does (opens or closes a part): its effect waited for (it waits to rule out a double click). */
async function clickPart(target: Locator): Promise<void> {
	await target.click();
	await target.page().waitForTimeout(450);
}

/** What `act` put on the clipboard, by type (as ai-answer-copy.spec.ts reads it). */
async function copiedBy(page: Page, act: () => Promise<void>): Promise<Record<string, string>> {
	await page.evaluate(() => {
		const holder = window as { taken?: Record<string, string> | null; taking?: boolean };
		holder.taken = null;
		if (!holder.taking) {
			holder.taking = true;
			const set = DataTransfer.prototype.setData;
			DataTransfer.prototype.setData = function (type: string, value: string) {
				if (holder.taken) holder.taken[type] = value;
				return set.call(this, type, value);
			};
		}
		window.addEventListener('copy', () => (holder.taken = {}), { capture: true, once: true });
	});
	await act();
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	await page.waitForTimeout(100);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

/** ⌘ (Ctrl) + the wheel over `target`'s middle, `delta` at a time, `times` times in a row. */
async function zoomWheel(target: Locator, delta: number, times = 1): Promise<void> {
	const box = (await target.boundingBox())!;
	await target.page().evaluate(
		([x, y, delta, times]) => {
			const under = document.elementFromPoint(x, y)!;
			for (let i = 0; i < times; i++) under.dispatchEvent(new WheelEvent('wheel', { deltaY: delta, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
		},
		[box.x + box.width / 2, box.y + box.height / 2, delta, times] as const,
	);
}

test.beforeEach(() => resetFixture());

test.describe('by the rules', () => {
	test.use({ permissions: async ({ browserName }, use) => use(browserName === 'webkit' ? [] : ['clipboard-read', 'clipboard-write']) });

	test('its own bar of five levels; a part clicked opens in place, closes again; a heading its section; 一句话 clicked: 简述', async ({ page }) => {
		await openAi(page);
		const first = await sample(page);
		const text = first.locator('.ai-message');
		// 全文 at first: as written; its bar under it, at 全文; the input's first row as it was.
		await expect(bar(first)).toHaveAttribute('data-level', '1');
		await expect(text).toContainText('好的！下面是 Hartree-Fock 方法的简要说明');
		await expect(pane(page).locator('.ai-composer-top-end').getByText(/全文|关键句|简述|要点|一句话/u)).toHaveCount(0);

		// 关键句: each paragraph's point and the sentence after it, as written; code and the table whole; pleasantries gone.
		await to(first, '关键句');
		await bar(first).click();
		await expect(panel(page).locator('.ai-fold-count')).toHaveText(/\d+ \/ \d+ 字/u);
		await expect(panel(page).locator('.ai-fold-what')).toHaveText('关键句每段一两句原话');
		await page.keyboard.press('Escape');
		await expect(bar(first)).toHaveText('关键句');
		// What it leaves out: a ⋯ chip at the part's end, not a … in its words.
		await expect(part(first, '因此问题可以化成一组单电子方程。').locator('.ai-fold-more')).toHaveAttribute('aria-label', '还有，折起来了');
		await expect(text).not.toContainText('…');
		await expect(text).not.toContainText('这是量子化学里最基础的近似');
		await expect(text).not.toContainText('好的！');
		await expect(text.locator('.ai-code')).toContainText('from pyscf import gto, scf');
		await expect(text.locator('table')).toHaveCount(1);

		// 简述: one sentence a paragraph and an item.
		await to(first, '简述');
		await expect(text).toContainText('Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。');
		await expect(part(first, 'Hartree-Fock（HF）方法').locator('.ai-fold-more')).toHaveCount(1);
		await expect(text.locator('li')).toHaveCount(3);

		// A paragraph clicked: as written, in place, marked open; the others folded still. Clicked again: folded.
		const opening = part(first, 'Hartree-Fock（HF）方法');
		await clickPart(opening);
		await expect(text).toContainText('偏高的那一部分叫做相关能。');
		await expect(opening).toHaveAttribute('data-fold-open', '');
		await expect(text).not.toContainText('收敛慢的时候可以加阻尼');
		await clickPart(opening);
		await expect(text).not.toContainText('偏高的那一部分叫做相关能。');
		await expect(opening).not.toHaveAttribute('data-fold-open', '');

		// A drag that selects words: not a click to open.
		const item = part(first, '基组');
		const box = (await item.boundingBox())!;
		await page.mouse.move(box.x + 30, box.y + 8);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 20, box.y + 8, { steps: 6 });
		await page.mouse.up();
		await page.waitForTimeout(450);
		await expect(item).not.toHaveAttribute('data-fold-open', '');
		expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(0);
		await page.evaluate(() => getSelection()?.removeAllRanges());
		// Nor a click on a formula, a link, a file's path: theirs.
		// (A formula's own place: a click dispatched on it, its box drawn by KaTeX inside the item's.)
		await part(first, 'Fock 算符').locator('.ai-math').first().evaluate((math) => math.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
		await page.waitForTimeout(450);
		await expect(part(first, 'Fock 算符')).not.toHaveAttribute('data-fold-open', '');
		await page.evaluate(() => document.addEventListener('click', (event) => (event.target as Element).closest('a[href^="http"]') && event.preventDefault(), { capture: true }));
		await clickPart(text.locator('a', { hasText: 'PySCF' }));
		const withPath = part(first, '算氢分子只要几行代码');
		await expect(withPath).not.toHaveAttribute('data-fold-open', '');
		await withPath.locator('[data-file-path]').click();
		await expect(page.locator('.ai-file-view-inner')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator('.ai-file-view-inner')).toHaveCount(0);
		await expect(withPath).not.toHaveAttribute('data-fold-open', '');

		// 要点: code, the table, the formula a line each; a line clicked: the block itself.
		await to(first, '要点');
		await expect(text).toContainText('⋯ 代码 3 行');
		await expect(text).toContainText('⋯ 表格 2 行');
		await expect(text.locator('.ai-code')).toHaveCount(0);
		await clickPart(part(first, '⋯ 代码 3 行'));
		await expect(text.locator('.ai-code')).toContainText('from pyscf import gto, scf');
		// A heading clicked: its section as written (its formula drawn, its items whole); again, folded.
		const heading = first.locator('[data-fold-key]', { has: page.locator('h2', { hasText: '能量怎么算' }) });
		await clickPart(heading.locator('h2'));
		await expect(heading).toHaveAttribute('data-fold-open', '');
		await expect(text.locator('.ai-math-display')).toHaveCount(1);
		await expect(text).toContainText('收敛慢的时候可以加阻尼或者用 DIIS 外推。');
		await clickPart(heading.locator('h2'));
		await expect(text.locator('.ai-math-display')).toHaveCount(0);

		// 一句话: the answer's first point and what it is about; clicked, 简述 around it.
		await to(first, '一句话');
		await expect(text).toHaveText(/^Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。\s*主题：能量怎么算 · 跑一个例子$/u);
		await expect(chips(first)).toHaveCount(1);
		await clickPart(part(first, '主题'));
		await expect(bar(first)).toHaveAttribute('data-level', '3');
	});

	test('⌥1–⌥5 fold the answer pointed at; a short one has no bar; copied whole; the handle gives the block as written; 新回答默认层级 for those not moved, kept; not folded while written', async ({ page, browserName }) => {
		await openAi(page);
		const first = await sample(page);
		await tell(page, '环境');
		const short = answers(page).nth(1);
		await expect(short).toContainText('模型');
		await expect(bar(short)).toHaveCount(0);
		const second = await sample(page);
		// ⌥4 with the pointer on the second: that one; then on the first, ⌥2: that one.
		await second.locator('.ai-message').hover();
		await page.keyboard.press('Alt+Digit4');
		await expect(bar(second)).toHaveAttribute('data-level', '4');
		await first.scrollIntoViewIfNeeded();
		await first.locator('.ai-message').hover();
		await page.keyboard.press('Alt+Digit2');
		await expect(bar(first)).toHaveAttribute('data-level', '2');
		await second.scrollIntoViewIfNeeded();
		await expect(bar(second)).toHaveAttribute('data-level', '4');
		// Typed in the input, nothing typed (on a Mac ⌥2 types ™).
		await input(page).click();
		await page.keyboard.press('Alt+Digit3');
		await expect(input(page)).toHaveText('');

		// Copied whole, as written (its copy button), whatever its level; a block's handle: the block as written.
		await first.scrollIntoViewIfNeeded();
		await to(first, '简述');
		const text = first.locator('.ai-message');
		if (browserName === 'chromium') {
			await first.hover();
			await first.locator('.ai-message-actions').getByRole('button', { name: '复制' }).click();
			await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('希望对你有帮助！如果还需要');
		}
		const block = text.locator('.ai-block').first();
		await expect(block).toHaveAttribute('data-markdown', /这是量子化学里最基础的近似，后面的方法都从它出发。/u);
		await block.hover();
		await block.locator('.ai-block-handle').click();
		const data = await copiedBy(page, () => page.getByRole('menuitem', { name: '复制' }).click());
		expect(data['text/plain']).toMatch(/^Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。如果把.*偏高的那一部分叫做相关能。$/u);
		await page.keyboard.press('Escape');

		// No cheap model here: AI 折得更准 opens where one is set up.
		await bar(first).click();
		await panel(page).getByRole('button', { name: 'AI 折得更准' }).click();
		const settings = page.getByRole('dialog');
		await expect(settings.locator('[data-settings-card="cheap-model"]')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(settings).toHaveCount(0);

		// 新回答默认层级: kept after a reload; an answer moved by hand stays where it was put till then.
		await setDefault(page, '要点');
		await expect(bar(first)).toHaveAttribute('data-level', '3');
		await page.reload();
		await page.locator('#side-tab-ai').click();
		expect(await defaultNow(page)).toBe('要点');
		await expect(bar(answers(page).first())).toHaveAttribute('data-level', '4');

		// While it is written: as written, no bar; once done, at 新回答默认层级.
		await tell(page, '折叠样张 慢慢');
		const live = answers(page).last();
		await expect(live).toContainText('好的！下面是');
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
		await expect(bar(live)).toHaveCount(0);
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 15_000 });
		await expect(bar(live)).toHaveAttribute('data-level', '4');
		await expect(live.locator('.ai-message')).not.toContainText('好的！下面是');
	});

	test('scrolled by the reader just after a part is opened: where they go, not taken back to the part kept in place', async ({ page }) => {
		await openAi(page);
		const first = await sample(page);
		await sample(page);
		const held = part(first, 'Hartree-Fock（HF）方法');
		await held.scrollIntoViewIfNeeded();
		await held.hover();
		await page.keyboard.press('Alt+Digit3');
		await expect(bar(first)).toHaveAttribute('data-level', '3');
		// Past the opening and recent-end windows of the conversation's own following (stick-to-end.ts).
		await page.waitForTimeout(2200);
		const top = async () => (await held.boundingBox())!.y;
		const before = await top();
		// Scrolled as soon as it is being kept in place (LEAVE_END), for half a second.
		const kept = pane(page).locator('.ai-transcript').evaluate((node) => new Promise<void>((done) => node.addEventListener('ai-leave-end', () => done(), { once: true })));
		await held.click();
		await kept;
		await page.mouse.wheel(0, 300);
		await expect(held).toHaveAttribute('data-fold-open', '');
		await page.waitForTimeout(800);
		expect(await top()).toBeLessThan(before - 200);
	});

	test('⌘ + the wheel over an answer: through the levels, the part under the pointer where it was; half way, back to the nearer level; ⌘F opens the part with words its level leaves out', async ({ page }) => {
		await page.setViewportSize({ width: 1400, height: 900 });
		await openAi(page, 600);
		// One after it: room below for the part held to stay where it is as the answer above it shrinks (the
		// conversation's end can come up no higher than the bottom of the window).
		const first = await sample(page);
		await sample(page);
		const held = part(first, '基组：轨道用有限的基函数展开');
		await held.scrollIntoViewIfNeeded();
		const top = async () => (await held.boundingBox())!.y;
		const before = await top();
		// A little: half way to 关键句, back to 全文 at rest.
		await zoomWheel(held, 100);
		await page.waitForTimeout(400);
		await expect(bar(first)).toHaveAttribute('data-level', '1');
		// More: to 简述, the item under the pointer where it was (within a few pixels).
		await zoomWheel(held, 240, 2);
		await expect(bar(first)).toHaveAttribute('data-level', '3');
		await page.waitForTimeout(500);
		expect(Math.abs((await top()) - before)).toBeLessThan(4);
		await expect(first.locator('.ai-message')).not.toContainText('实际计算常先用小基组试跑');
		// Back the other way: 全文.
		await zoomWheel(held, -240, 2);
		await expect(bar(first)).toHaveAttribute('data-level', '1');

		// ⌘F: words 简述 leaves out found; gone to, their paragraph opened in place.
		await to(first, '简述');
		await input(page).click();
		await page.keyboard.press('ControlOrMeta+f');
		await pane(page).locator('.ai-find-bar input').fill('偏高的那一部分叫做相关能');
		// (Both answers say it: the first one's gone to.)
		await expect(pane(page).locator('.ai-find-count')).toHaveText('1/2');
		const opened = part(first, '偏高的那一部分叫做相关能');
		await expect(opened).toHaveAttribute('data-fold-open', '');
		await expect.poll(() => page.evaluate(() => String([...(CSS.highlights.get('ai-find-current') ?? [])][0] ?? ''))).toBe('偏高的那一部分叫做相关能');
		// Another place: the one opened before closed again.
		await pane(page).locator('.ai-find-bar input').fill('两个条件都满足才算收敛');
		await expect(part(first, '两个条件都满足才算收敛')).toHaveAttribute('data-fold-open', '');
		await expect(first.locator('.ai-message')).not.toContainText('偏高的那一部分叫做相关能');
	});
});

/** The sample's looks (E2E_SHOTS/<width>-…): each level, a part opened, half way through a zoom; light and dark. */
async function shots(page: Page, answer: Locator, width: number): Promise<void> {
	mkdirSync(SHOTS, { recursive: true });
	const both = async (name: string, target: Locator = answer) => {
		await page.mouse.move(0, 0);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
			await page.waitForTimeout(350);
			await target.screenshot({ path: `${SHOTS}/${width}-${name}-${scheme}.png`, animations: 'disabled' });
		}
		await page.emulateMedia({ colorScheme: 'light' });
	};
	for (const [at, name] of LEVELS.entries()) {
		await to(answer, name);
		await both(`${at + 1}-${name}`);
	}
	// 简述, a paragraph opened in place.
	await to(answer, '简述');
	await clickPart(part(answer, 'Hartree-Fock（HF）方法'));
	await both('open');
	// Half way from 简述 to 要点 (the thumb between them), caught while the wheel holds it there.
	await zoomWheel(part(answer, '基组'), 100);
	await answer.locator('.ai-answer-row').screenshot({ path: `${SHOTS}/${width}-bar-moving.png` });
	await page.waitForTimeout(400);
	await bar(answer).click();
	await both('bar', panel(page));
	await page.keyboard.press('Escape');
	// The ⋯ menu at 新回答默认层级.
	await more(page).click();
	await defaultItem(page).click();
	await expect(page.locator('.ai-fold-levels')).toBeVisible();
	await page.waitForTimeout(200);
	const frame = (await pane(page).boundingBox())!;
	await page.screenshot({ path: `${SHOTS}/${width}-menu.png`, animations: 'disabled', clip: { x: Math.max(0, frame.x - 260), y: frame.y, width: frame.width + 260, height: 520 } });
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
}

for (const width of [340, 600]) {
	test(`the looks: at ${width}, light and dark (E2E_SHOTS)`, async ({ page }) => {
		test.skip(!SHOTS, 'only when looks are asked for');
		// Tall enough for the whole answer to be on the screen (not under the panel's head).
		await page.setViewportSize({ width: 1500, height: 2400 });
		await openAi(page, width);
		const answer = await sample(page);
		await shots(page, answer, width);
	});
}

test('the looks: AI 问答 (the whole page), light and dark (E2E_SHOTS)', async ({ page }) => {
	test.skip(!SHOTS, 'only when looks are asked for');
	await page.setViewportSize({ width: 1440, height: 1800 });
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const view = page.locator('#chat-view');
	await page.getByRole('button', { name: '新建对话' }).click();
	await view.locator('.ai-input .ProseMirror').fill('折叠样张');
	await view.locator('.ai-input .ProseMirror').press('Enter');
	const answer = view.locator('.ai-answer').last();
	await expect(bar(answer)).toBeVisible({ timeout: 15_000 });
	await expect(view.locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	mkdirSync(SHOTS, { recursive: true });
	for (const [name, act] of [
		['page-3-简述', () => to(answer, '简述')],
		['page-open', () => clickPart(part(answer, 'Hartree-Fock（HF）方法'))],
		['page-4-要点', () => to(answer, '要点')],
	] as const) {
		await act();
		await page.mouse.move(0, 0);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
			await page.waitForTimeout(350);
			await view.screenshot({ path: `${SHOTS}/${name}-${scheme}.png`, animations: 'disabled' });
		}
		await page.emulateMedia({ colorScheme: 'light' });
	}
});

/** DeepSeek's stand-in: folds the sample as asked (its units, by number), what it is asked kept. */
async function fakeModel() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = String(parsed.messages?.[0]?.content ?? '');
			let answer: object = {};
			if (String(parsed.system).includes('You fold an AI assistant')) {
				asked.push(content);
				const units = [...content.matchAll(/^\[U(\d+)\]/gmu)].map((match) => Number(match[1]));
				answer = {
					answer: { takeaway: 'HF 用平均场近似多电子问题，再用自洽场迭代求解' },
					units: units.map((n) => ({ id: `U${n}`, takeaway: n === 0 ? 'HF 把多电子波函数近似成一个行列式' : `第 ${n} 段的要点`, topic: n === 0 ? '行列式' : `第 ${n} 段`, reason: n === 0 ? '每个电子只感受平均场' : '', evidence: [1] })),
				};
			}
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test('with a cheap model: asked only when AI 折得更准 is clicked; what it wrote at 简述 and below, said to be AI 概括; 关键句 the sentences it picked; asked once, kept with the conversation', async ({ page }) => {
	const model = await fakeModel();
	try {
		await openRetainNote(page);
		deepSeekStandIn(model.url);
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible();
		const answer = await sample(page);
		const text = answer.locator('.ai-message');
		const line = panel(page);
		// 全文: nothing asked, nothing to ask.
		await bar(answer).click();
		await expect(line.getByRole('button', { name: 'AI 折得更准' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		// Folded: by the rules, nothing asked till AI 折得更准 is clicked.
		await to(answer, '简述');
		await expect(text).toContainText('Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。');
		expect(model.asked).toHaveLength(0);
		await bar(answer).click();
		await line.getByRole('button', { name: 'AI 折得更准' }).click();
		// The panel shut; opened again, said to be AI 概括, nothing more to ask.
		await expect(line).toHaveCount(0);
		await expect(bar(answer).locator('.ai-fold-pick-ai')).toHaveCount(1);
		await bar(answer).click();
		await expect(line.locator('.ai-fold-tag')).toHaveText('AI 概括');
		await expect(line.getByRole('button', { name: 'AI 折得更准' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		// Said in the row too: its sparkle by the level.
		await expect(bar(answer).locator('.ai-fold-pick-ai')).toHaveCount(1);
		await expect(text).toContainText('HF 把多电子波函数近似成一个行列式。每个电子只感受平均场。');
		expect(model.asked).toHaveLength(1);
		// The pleasantries and code not asked about; each paragraph's sentences numbered.
		expect(model.asked[0]).not.toContain('好的');
		expect(model.asked[0]).not.toContain('from pyscf');
		expect(model.asked[0]).toContain('[U0] paragraph\n  0: Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。');
		await to(answer, '一句话');
		await expect(text).toContainText('HF 用平均场近似多电子问题，再用自洽场迭代求解。');
		await bar(answer).click();
		await expect(line.locator('.ai-fold-tag')).toHaveText('AI 概括');
		await page.keyboard.press('Escape');
		// 关键句: the sentence it picked, as written; not said to be its words.
		await to(answer, '关键句');
		await expect(text).toContainText('如果把电子之间的相互作用平均化，每个电子就只感受到其他电子的平均场，因此问题可以化成一组单电子方程。');
		await expect(chips(answer).first()).toBeVisible();
		await bar(answer).click();
		await expect(line.locator('.ai-fold-tag')).toHaveCount(0);
		await page.keyboard.press('Escape');
		// Kept: after a reload, read from the conversation, not asked again.
		await page.reload();
		await page.locator('#side-tab-ai').click();
		const again = answers(page).first();
		await to(again, '要点');
		await bar(again).click();
		await expect(line.locator('.ai-fold-tag')).toHaveText('AI 概括');
		await page.keyboard.press('Escape');
		await expect(again.locator('.ai-message')).toContainText('HF 把多电子波函数近似成一个行列式。');
		expect(model.asked).toHaveLength(1);
	} finally {
		await model.close();
		// Its key taken away again: the tests after it on this server (ai-panel.spec.ts's model menu) see no DeepSeek service.
		deepSeekStandIn(false);
	}
});
