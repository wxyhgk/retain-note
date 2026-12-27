import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, savedMarkdown, slug, workspaceMenu, writeArticle } from './retainnote.ts';

// The RetainNote with a finger (an iPad, a phone: Chromium's touch emulation, `hasTouch` and `isMobile`): a block's
// handle beside the block tapped, tapped for its menu, held and moved to drag the block (in the page, onto a page block,
// onto a page in the tree); what shows only on hover with a mouse shown all the time; the left column a drawer on a
// phone; nothing wider than a phone; the on-screen keyboard left out of the page's height (a visual viewport made up,
// as Safari's is with its keyboard out). TOUCH_SHOTS=<folder> keeps pictures of it, light and dark.

const IPAD = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SHOTS = process.env.TOUCH_SHOTS;
const blog = () => process.env.RETAINNOTE_BLOG_DIR!;
const PAGES = ['touch-target', 'touch-other'];

function page(title: string, extra = ''): string {
	return `---\ntitle: '${title}'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n${extra}---\n\n${title}原有的段落。\n`;
}

const block = (tab: Page, text: string) => editor(tab).locator('> p', { hasText: text });
const row = (tab: Page, title: string) => tab.locator('.page-item', { has: tab.locator('.page-title', { hasText: new RegExp(`^${title}$`, 'u') }) });
const grip = (tab: Page) => tab.locator('.milkdown-block-handle .operation-item').last();
const order = (tab: Page) => editor(tab).locator('> p').allTextContents();

/** A finger on the screen, by the touch events of Chromium's protocol (Playwright's own touchscreen only taps). */
class Finger {
	#session: CDPSession | null = null;
	constructor(readonly tab: Page) {}
	async #send(type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) {
		this.#session ??= await this.tab.context().newCDPSession(this.tab);
		await this.#session.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });
	}
	down(at: { x: number; y: number }) {
		return this.#send('touchStart', at);
	}
	move(at: { x: number; y: number }) {
		return this.#send('touchMove', at);
	}
	up() {
		return this.#send('touchEnd');
	}
}

const middle = async (target: Locator) => {
	const box = (await target.boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The block tapped (in the middle of the screen): its handle beside it, shown. */
async function tapBlock(tab: Page, target: Locator): Promise<Locator> {
	await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
	const box = (await target.boundingBox())!;
	await tab.touchscreen.tap(box.x + 30, box.y + box.height / 2);
	await expect(tab.locator('.milkdown-block-handle')).toHaveAttribute('data-show', 'true');
	await expect.poll(async () => Math.abs(((await grip(tab).boundingBox())?.y ?? -100) + 20 - (box.y + box.height / 2))).toBeLessThan(box.height);
	return grip(tab);
}

/** Pressed on the handle of `target`, held, moved by steps to `to` (worked out once the drag has begun), held a moment; let go unless `keep`. */
async function holdAndDrag(tab: Page, target: Locator, to: () => Promise<{ x: number; y: number }>, keep = false): Promise<Finger> {
	const from = await middle(await tapBlock(tab, target));
	const finger = new Finger(tab);
	await finger.down(from);
	await tab.waitForTimeout(650);
	await expect(tab.locator('.touch-drag-ghost')).toBeVisible();
	const end = await to();
	for (let step = 1; step <= 12; step += 1) {
		await finger.move({ x: from.x + ((end.x - from.x) * step) / 12, y: from.y + ((end.y - from.y) * step) / 12 });
		await tab.waitForTimeout(20);
	}
	await tab.waitForTimeout(150);
	if (!keep) await finger.up();
	return finger;
}

async function shot(tab: Page, name: string): Promise<void> {
	if (SHOTS) await tab.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** Whether nothing makes the page wider than the window (no sideways scrolling). */
const fits = (tab: Page) => tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);

test.beforeEach(() => {
	for (const folder of PAGES) removeArticle(folder);
	resetFixture();
	writeArticle('touch-target', page('目标页', `parent: ${slug}\n`));
	writeArticle('touch-other', page('别处的页'));
	appendToFixture('\n[目标页](/blog/touch-target/)\n\n第一段甲。\n\n第二段乙。\n\n第三段丙。\n\n| 名称 | 数值 |\n| --- | --- |\n| 甲 | 1 |\n\n```python\nprint(1)\n```\n');
});
test.afterEach(() => {
	for (const folder of PAGES) removeArticle(folder);
});

test.describe('on an iPad', () => {
	test.use(IPAD);

	test('a block tapped shows its handle; the handle tapped opens the block menu, as a click does', async ({ page: tab }) => {
		await openRetainNote(tab);
		expect(await tab.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true);
		const handle = await tapBlock(tab, block(tab, '第二段乙。'));
		// A finger's size.
		const box = (await handle.boundingBox())!;
		expect(box.height).toBeGreaterThanOrEqual(40);
		await shot(tab, 'ipad-handle');
		await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
		const menu = tab.locator('.milkdown-block-menu');
		await expect(menu).toHaveAttribute('data-show', 'true');
		await expect(menu.getByRole('menuitem', { name: /删除/u })).toBeVisible();
		await shot(tab, 'ipad-block-menu');
		// Its 删除 tapped: that block gone.
		await menu.getByRole('menuitem', { name: /删除/u }).tap();
		await expect(block(tab, '第二段乙。')).toHaveCount(0);
	});

	test('the handle held, then moved: the block dragged to where the finger lets go, and no menu after', async ({ page: tab }) => {
		await openRetainNote(tab, { autosaveDelay: 300 });
		const below = block(tab, '第三段丙。');
		const finger = await holdAndDrag(tab, block(tab, '第一段甲。'), async () => {
			const box = (await below.boundingBox())!;
			return { x: box.x + 40, y: box.y + box.height * 0.8 };
		}, true);
		// Where it goes: the editor's own line, as with the mouse.
		await expect(tab.locator('.milkdown-drop-indicator, .crepe-drop-cursor').first()).toBeVisible();
		await shot(tab, 'ipad-dragging');
		await finger.up();
		await expect(tab.locator('.touch-drag-ghost')).toHaveCount(0);
		await expect.poll(async () => (await order(tab)).filter((text) => /^第.段/u.test(text))).toEqual(['第二段乙。', '第三段丙。', '第一段甲。']);
		await expect(tab.locator('.milkdown-block-menu')).not.toHaveAttribute('data-show', 'true');
		await expect.poll(savedMarkdown).toMatch(/第二段乙。\n\n第三段丙。\n\n第一段甲。/u);
	});

	test('a block held and moved onto the middle of a list item’s line goes under it, as with the mouse (list-drop.ts)', async ({ page: tab }) => {
		appendToFixture('\n- 列表甲\n- 列表乙\n');
		await openRetainNote(tab, { autosaveDelay: 300 });
		const item = editor(tab).locator('li p', { hasText: /^列表甲$/u });
		const finger = await holdAndDrag(tab, block(tab, '第二段乙。'), async () => {
			const words = (await item.boundingBox())!;
			return { x: words.x + 30, y: words.y + words.height / 2 };
		}, true);
		await expect(tab.locator('.list-drop-line')).toHaveAttribute('data-mode', 'child');
		await finger.up();
		await expect(tab.locator('.touch-drag-ghost')).toHaveCount(0);
		await expect.poll(savedMarkdown).toContain('- 列表甲\n  - 第二段乙。\n- 列表乙\n');
	});

	test('a press that moves before it is held is not a drag; one held and let go where it was moves nothing', async ({ page: tab }) => {
		await openRetainNote(tab);
		const before = await order(tab);
		const from = await middle(await tapBlock(tab, block(tab, '第一段甲。')));
		const finger = new Finger(tab);
		await finger.down(from);
		await finger.move({ x: from.x, y: from.y + 60 });
		await tab.waitForTimeout(650);
		await expect(tab.locator('.touch-drag-ghost')).toHaveCount(0);
		await finger.up();
		await finger.down(from);
		await tab.waitForTimeout(650);
		await finger.up();
		await expect(tab.locator('.touch-drag-ghost')).toHaveCount(0);
		expect(await order(tab)).toEqual(before);
		await expect(tab.locator('.milkdown-block-menu')).not.toHaveAttribute('data-show', 'true');
	});

	test('a block dragged by a finger onto a page block goes into that page; onto a page in the tree, into that one', async ({ page: tab }) => {
		await openRetainNote(tab, { autosaveDelay: 300 });
		const pageBlock = editor(tab).locator('p.pm-page-link', { hasText: '目标页' });
		const finger = await holdAndDrag(tab, block(tab, '第一段甲。'), () => middle(pageBlock), true);
		await expect(pageBlock).toHaveClass(/is-blocks-drop/u);
		await finger.up();
		await expect(tab.getByText('已移到《目标页》')).toBeVisible();
		await expect(block(tab, '第一段甲。')).toHaveCount(0);
		await expect.poll(() => readFileSync(join(blog(), 'touch-target', 'index.md'), 'utf8')).toMatch(/目标页原有的段落。\n\n第一段甲。\n$/u);

		const other = row(tab, '别处的页');
		await expect(other).toBeVisible();
		const second = await holdAndDrag(tab, block(tab, '第二段乙。'), async () => middle(other.locator('.page-row')), true);
		await expect(other).toHaveClass(/is-drop-into/u);
		await shot(tab, 'ipad-drag-onto-tree');
		await second.up();
		await expect(tab.getByText('已移到《别处的页》')).toBeVisible();
		await expect(block(tab, '第二段乙。')).toHaveCount(0);
		await expect.poll(() => readFileSync(join(blog(), 'touch-other', 'index.md'), 'utf8')).toMatch(/别处的页原有的段落。\n\n第二段乙。\n$/u);
	});

	test('what a mouse finds on hover is there to be tapped: a page’s ⋯ in the tree, 添加图标, a table’s grips, a code block’s buttons', async ({ page: tab }) => {
		await openRetainNote(tab);
		// The tree: ⋯ shown with no hover, its menu at a tap.
		const more = row(tab, '别处的页').locator('.page-more');
		await expect(more).toBeVisible();
		expect(Number(await more.evaluate((element) => getComputedStyle(element).opacity))).toBeGreaterThan(0.3);
		expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(40);
		await more.tap();
		await expect(tab.getByRole('menu')).toBeVisible();
		await shot(tab, 'ipad-tree-menu');
		await tab.keyboard.press('Escape');
		// The page's header: 添加图标 there, its picker at a tap.
		const addIcon = tab.locator('#add-icon');
		expect(Number(await addIcon.evaluate((element) => getComputedStyle(element.parentElement!).opacity))).toBeGreaterThan(0.3);
		await addIcon.tap();
		await expect(tab.locator('.icon-picker')).toBeVisible();
		await tab.keyboard.press('Escape');
		// A table: a cell tapped, its column's grip there, tapped for the column's buttons.
		const cell = editor(tab).locator('.milkdown-table-block td', { hasText: '甲' });
		await cell.evaluate((element) => element.scrollIntoView({ block: 'center' }));
		await cell.tap();
		const colGrip = tab.locator('.milkdown-table-block [data-role="col-drag-handle"]');
		await expect(colGrip).toHaveAttribute('data-show', 'true');
		await colGrip.tap();
		await expect(colGrip.locator('.button-group')).toHaveAttribute('data-show', 'true');
		await shot(tab, 'ipad-table-grip');
		// A code block: its language and copy shown.
		const language = editor(tab).locator('.milkdown-code-block .language-button').first();
		expect(Number(await language.evaluate((element) => getComputedStyle(element).opacity))).toBeGreaterThan(0.3);
	});

	test('the on-screen keyboard (Safari’s visual viewport made shorter) is left out of the page’s height, and given back', async ({ page: tab }) => {
		await tab.addInitScript(() => {
			// Safari's visual viewport, as a script sees it: shorter (and its resize told) while the keyboard is out.
			const viewport = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
			Object.defineProperty(window, 'visualViewport', { get: () => viewport });
			(window as unknown as { fakeViewport: typeof viewport }).fakeViewport = viewport;
		});
		await openRetainNote(tab);
		const heights = () => tab.evaluate(() => ({ kb: getComputedStyle(document.documentElement).getPropertyValue('--kb'), shell: document.querySelector('.retainnote-shell')!.getBoundingClientRect().height, inner: innerHeight }));
		expect((await heights()).kb).toBe('');
		await tab.evaluate(() => {
			const viewport = (window as unknown as { fakeViewport: { height: number } & EventTarget }).fakeViewport;
			viewport.height = innerHeight - 320;
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect.poll(heights).toMatchObject({ kb: '320px', shell: 1180 - 320 });
		// Writing at the bottom of what is left: the caret and the slash menu above the keyboard.
		const last = block(tab, '第三段丙。');
		await last.evaluate((element) => element.scrollIntoView({ block: 'end' }));
		const box = (await last.boundingBox())!;
		expect(box.y + box.height).toBeLessThanOrEqual(1180 - 320);
		await tab.touchscreen.tap(box.x + box.width - 4, box.y + box.height / 2);
		await tab.keyboard.press('End');
		await tab.keyboard.press('Enter');
		await tab.keyboard.type('/');
		const slash = tab.locator('.milkdown-slash-menu');
		await expect(slash).toHaveAttribute('data-show', 'true');
		const menu = (await slash.boundingBox())!;
		expect(menu.y).toBeGreaterThanOrEqual(0);
		expect(menu.y + menu.height).toBeLessThanOrEqual(1180 - 320 + 1);
		await shot(tab, 'ipad-keyboard-slash');
		await tab.keyboard.press('Escape');
		// Zoomed in, not a keyboard.
		await tab.evaluate(() => {
			const viewport = (window as unknown as { fakeViewport: { height: number; scale: number } & EventTarget }).fakeViewport;
			viewport.scale = 2;
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect.poll(heights).toMatchObject({ kb: '', shell: 1180 });
	});
});

test.describe('on a phone', () => {
	test.use(PHONE);

	test('nothing wider than the phone; the dialogs and pickers within it', async ({ page: tab }) => {
		await openRetainNote(tab);
		expect(await fits(tab)).toBe(true);
		await shot(tab, 'phone-article');
		const within = async (target: Locator) => {
			await expect(target).toBeVisible();
			const box = (await target.boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(390);
			expect(await fits(tab)).toBe(true);
		};
		await tab.locator('#add-icon').tap();
		await within(tab.locator('.icon-picker'));
		await tab.keyboard.press('Escape');
		await tab.locator('#add-cover').tap();
		await within(tab.locator('.cover-picker'));
		await shot(tab, 'phone-cover-picker');
		await tab.keyboard.press('Escape');
		await tab.keyboard.press('ControlOrMeta+k');
		await within(tab.locator('[role="dialog"]').filter({ has: tab.locator('input') }).first());
		await tab.keyboard.press('Escape');
		await tab.locator('#toggle-sidebar').tap();
		await workspaceMenu(tab, 'open-settings');
		await within(tab.locator('#settings-dialog'));
		await shot(tab, 'phone-settings');
		await tab.keyboard.press('Escape');
		// The block's handle: its grip alone, in the margin, a finger's size, off the screen's very edge.
		await tab.touchscreen.tap(380, 600);
		const handle = await tapBlock(tab, block(tab, '第一段甲。'));
		const box = (await handle.boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(4);
		expect(box.width).toBeGreaterThanOrEqual(36);
		expect(box.height).toBeGreaterThanOrEqual(40);
		await expect(tab.locator('.milkdown-block-handle .operation-item').first()).toBeHidden();
		expect(await fits(tab)).toBe(true);
	});

	test('the left column is a drawer: its button opens it, a tap beside it, a swipe left or a page opened puts it away', async ({ page: tab }) => {
		await openRetainNote(tab);
		const shell = tab.locator('.retainnote-shell');
		await expect(shell).toHaveClass(/sidebar-collapsed/u);
		await tab.locator('#toggle-sidebar').tap();
		await expect(shell).not.toHaveClass(/sidebar-collapsed/u);
		await expect(tab.locator('.sidebar-shade')).toBeVisible();
		expect(await fits(tab)).toBe(true);
		await shot(tab, 'phone-drawer');
		// A tap on the page beside it.
		await tab.touchscreen.tap(360, 600);
		await expect(shell).toHaveClass(/sidebar-collapsed/u);
		// A swipe to the left on it.
		await tab.locator('#toggle-sidebar').tap();
		await expect(shell).not.toHaveClass(/sidebar-collapsed/u);
		// Once it has slid in: before, the finger is on the page under it.
		await expect.poll(async () => (await tab.locator('.article-sidebar').boundingBox())?.x).toBe(0);
		const finger = new Finger(tab);
		await finger.down({ x: 220, y: 600 });
		for (let step = 1; step <= 6; step += 1) await finger.move({ x: 220 - step * 25, y: 600 + step });
		await finger.up();
		await expect(shell).toHaveClass(/sidebar-collapsed/u);
		// A page opened from it.
		await tab.locator('#toggle-sidebar').tap();
		await row(tab, '别处的页').locator('.page-row').tap();
		await expect(shell).toHaveClass(/sidebar-collapsed/u);
		await expect(tab.locator('#breadcrumb-title')).toHaveText('别处的页');
	});

	test('a block dragged by a finger on a phone', async ({ page: tab }) => {
		await openRetainNote(tab);
		const below = block(tab, '第三段丙。');
		await holdAndDrag(tab, block(tab, '第一段甲。'), async () => {
			const box = (await below.boundingBox())!;
			return { x: box.x + 40, y: box.y + box.height * 0.8 };
		});
		await expect.poll(async () => (await order(tab)).filter((text) => /^第.段/u.test(text))).toEqual(['第二段乙。', '第三段丙。', '第一段甲。']);
	});
});

test.describe('with a mouse on a computer', () => {
	test('as before: a page’s buttons in the tree on hover only, the handle as small, no --kb', async ({ page: tab }) => {
		await tab.addInitScript(() => {
			const viewport = Object.assign(new EventTarget(), { height: innerHeight - 300, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
			Object.defineProperty(window, 'visualViewport', { get: () => viewport });
		});
		await openRetainNote(tab);
		expect(await tab.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(true);
		expect(await tab.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kb'))).toBe('');
		expect(await tab.evaluate(() => document.querySelector('.retainnote-shell')!.getBoundingClientRect().height)).toBe(1000);
		await tab.mouse.move(700, 900);
		await expect(row(tab, '别处的页').locator('.page-more')).toBeHidden();
		await row(tab, '别处的页').hover();
		await expect(row(tab, '别处的页').locator('.page-more')).toBeVisible();
		const target = block(tab, '第一段甲。');
		await target.scrollIntoViewIfNeeded();
		const box = (await target.boundingBox())!;
		await tab.mouse.move(box.x + 20, box.y + box.height / 2);
		await expect(tab.locator('.milkdown-block-handle')).toHaveAttribute('data-show', 'true');
		expect((await grip(tab).boundingBox())!.width).toBe(18);
		await expect(tab.locator('.sidebar-shade')).toBeHidden();
		await expect(tab.locator('head link[rel="manifest"]')).toHaveAttribute('href', '/retainnote.webmanifest');
	});
});

// Pictures of it, light and dark (TOUCH_SHOTS only).
for (const scheme of ['light', 'dark'] as const) {
	for (const [name, device] of [['ipad', IPAD], ['phone', PHONE]] as const) {
		test.describe(`${name}, ${scheme}`, () => {
			test.use({ ...device, colorScheme: scheme });
			test(`pictures: ${name} ${scheme}`, async ({ page: tab }) => {
				test.skip(!SHOTS, 'TOUCH_SHOTS not set');
				await openRetainNote(tab);
				await tab.evaluate(() => document.querySelector('.editor-scroll, .crepe-host')?.scrollIntoView());
				await shot(tab, `${name}-${scheme}-top`);
				const handle = await tapBlock(tab, block(tab, '第二段乙。'));
				await shot(tab, `${name}-${scheme}-handle`);
				await handle.tap();
				await expect(tab.locator('.milkdown-block-menu')).toHaveAttribute('data-show', 'true');
				await shot(tab, `${name}-${scheme}-menu`);
				await tab.keyboard.press('Escape');
				if (name === 'phone') {
					await tab.locator('#toggle-sidebar').tap();
					await expect(tab.locator('.sidebar-shade')).toBeVisible();
					await shot(tab, `${name}-${scheme}-drawer`);
					await workspaceMenu(tab, 'open-settings');
					await expect(tab.locator('#settings-dialog')).toBeVisible();
					await shot(tab, `${name}-${scheme}-settings`);
				} else {
					const cell = editor(tab).locator('.milkdown-table-block td', { hasText: '甲' });
					await cell.evaluate((element) => element.scrollIntoView({ block: 'center' }));
					await cell.tap();
					await shot(tab, `${name}-${scheme}-table`);
				}
			});
		});
	}
}
