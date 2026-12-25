import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus, writeFixtureFile } from './retainnote.ts';

// Interactive widgets (```widget): made from the slash menu, drawn in a sandboxed frame as the blog draws them.

test.beforeEach(() => resetFixture());

test('the slash menu makes a widget; it runs in its own frame, sized to it, and is saved as a fence', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/widget');
	await expect(page.locator('.milkdown-slash-menu .menu-groups [data-index] .menu-item-label')).toHaveText(['交互模块']);
	// Crepe takes in the typing 20 ms late (a debounce); a person is slower than that.
	await page.waitForTimeout(100);
	await page.keyboard.press('Enter');

	const frame = editor(page).locator('iframe.note-widget-frame');
	await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
	const widget = page.frameLocator('iframe.note-widget-frame');
	await expect(widget.locator('#depth')).toBeVisible();
	// The frame takes the height of what it holds.
	await expect.poll(async () => frame.evaluate((element) => element.style.height)).not.toBe('300px');
	// It cannot reach the RetainNote around it.
	expect(await widget.locator('body').evaluate(() => {
		try {
			return String(parent.document.title);
		} catch (error) {
			return (error as Error).name;
		}
	})).toBe('SecurityError');
	// And it follows the theme.
	await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	await expect(widget.locator('html')).toHaveAttribute('data-theme', 'dark');
	// In the page's dark colors (given by the page: the RetainNote's --gray-dark there, design.css).
	await expect(widget.locator('body')).toHaveCSS('color', 'rgb(212, 212, 212)');

	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown().replaceAll('\r\n', '\n')).toMatch(/结尾段落。\n+```widget title="Morse 势能" height=300\n<label>阱深 Dₑ <input id="depth"[\s\S]*draw\(\);\n<\/script>\n```\n/u);
});

test('a widget that is a file of the article reads the article’s data, and starts over when either changes', async ({ page }) => {
	writeFixtureFile('assets/energies.txt', '-76.41\n');
	writeFixtureFile(
		'assets/reader.html',
		'<p id="out">…</p><script>note.file("assets/energies.txt").then((text) => { document.querySelector("#out").textContent = "读到 " + text.trim(); });</script>',
	);
	appendToFixture('\n```widget title="读数据"\n@file ./assets/reader.html\n```\n');
	await openRetainNote(page);
	const frame = editor(page).locator('iframe.note-widget-frame[data-widget-file="assets/reader.html"]');
	await frame.scrollIntoViewIfNeeded();
	const widget = page.frameLocator('iframe.note-widget-frame[data-widget-file="assets/reader.html"]');
	await expect(widget.locator('#out')).toHaveText('读到 -76.41');

	// The data changes on disk (another program, the terminal): the widget reads it again.
	writeFixtureFile('assets/energies.txt', '-76.52\n');
	await expect(widget.locator('#out')).toHaveText('读到 -76.52');
	// The widget itself changes: it is drawn again (nothing in it runs now: in the page, not in a frame).
	writeFixtureFile('assets/reader.html', '<p id="out">新版本</p>');
	await expect(editor(page).locator('.note-widget-static[data-widget-file="assets/reader.html"] #out')).toHaveText('新版本');
	await expect(frame).toHaveCount(0);
});

test('while the AI is at work, a widget it changes is drawn again at once; the article’s text waits to be looked over', async ({ page }) => {
	writeFixtureFile('assets/plot.html', '<p id="out">第一版</p>');
	appendToFixture('\n```widget title="AI 写的"\n@file ./assets/plot.html\n```\n');
	await openRetainNote(page);
	// Nothing in it runs: drawn in the page.
	const widget = editor(page).locator('.note-widget-static[data-widget-file="assets/plot.html"]');
	await widget.scrollIntoViewIfNeeded();
	await expect(widget.locator('#out')).toHaveText('第一版');
	// The AI at work (the stand-in's long command).
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await expect(pane.locator('.ai-effort')).toBeVisible();
	await pane.locator('.ai-input .ProseMirror').fill('慢慢来');
	await pane.locator('.ai-input .ProseMirror').press('Enter');
	await expect(pane.locator('.activity-reply.is-live .activity-item[data-status="running"]')).toContainText('sleep 100');
	// It rewrites the widget: drawn again now, not once it is done (the author switching away and back).
	writeFixtureFile('assets/plot.html', '<p id="out">第二版</p>');
	await expect(widget.locator('#out')).toHaveText('第二版');
	await expect(page.locator('#review-bar')).toBeHidden();
	await pane.locator('.ai-send').click();
});

test('what goes wrong in a widget is said under it, with its line; started again right, it goes', async ({ page }) => {
	writeFixtureFile('assets/broken.html', '<canvas id="c"></canvas>\n<script>\nconst T = 10;\nT(1);\n</script>');
	appendToFixture('\n```widget title="坏的"\n@file ./assets/broken.html\n```\n');
	await openRetainNote(page);
	const frame = editor(page).locator('iframe.note-widget-frame[data-widget-file="assets/broken.html"]');
	await frame.scrollIntoViewIfNeeded();
	const said = editor(page).locator('.note-widget-error');
	await expect(said).toHaveText(/^交互模块出错了：第 4 行：.*T is not a function/u);
	writeFixtureFile('assets/broken.html', '<p id="out">好了</p>');
	// Nothing in it runs now: drawn in the page.
	await expect(editor(page).locator('.note-widget-static[data-widget-file="assets/broken.html"] #out')).toHaveText('好了');
	await expect(said).toHaveCount(0);
});

test('a fluid canvas redraws at its shown width (not scaled whole); a fixed-wide widget is scaled whole; a bare Script error. is not told', async ({ page }) => {
	appendToFixture(
		'\n```widget title="流式画布"\n<canvas id="c" style="display:block;width:100%;aspect-ratio:2/1"></canvas><p id="mark">x</p><script>function draw(){var c=document.getElementById("c");var w=c.clientWidth||300;var d=window.devicePixelRatio||1;c.width=Math.round(w*d);c.height=Math.round(w*d/2);c.getContext("2d").fillRect(0,0,c.width,c.height);} new ResizeObserver(draw).observe(document.getElementById("c")); draw();</script>\n```\n',
	);
	appendToFixture('\n```widget title="固定宽"\n<div id="wide" style="width:900px;height:30px;background:#888">宽</div><script>void 0;</script>\n```\n');
	await openRetainNote(page);
	const fluid = editor(page).locator('figure.note-widget').filter({ hasText: '流式画布' });
	const fixed = editor(page).locator('figure.note-widget').filter({ hasText: '固定宽' });
	await fluid.scrollIntoViewIfNeeded();
	const fluidFrame = fluid.locator('iframe.note-widget-frame');
	const fluidGuest = page.frameLocator('figure.note-widget iframe.note-widget-frame >> nth=-2');
	const sharpAtShownWidth = async () =>
		fluidGuest.locator('#c').evaluate((c) => c instanceof HTMLCanvasElement && c.width === Math.round(c.clientWidth * (window.devicePixelRatio || 1)) && c.clientWidth > 0);
	await expect.poll(sharpAtShownWidth).toBe(true);
	await expect.poll(async () => fluidFrame.evaluate((f) => f.style.transform)).toBe('');

	await fixed.scrollIntoViewIfNeeded();
	const fixedFrame = fixed.locator('iframe.note-widget-frame');
	await expect.poll(async () => fixedFrame.evaluate((f) => f.style.transform)).toMatch(/^scale\(/u);
	const fixedBox = (await fixedFrame.boundingBox())!;
	const figureBox = (await fixed.boundingBox())!;
	expect(fixedBox.width).toBeLessThanOrEqual(figureBox.width + 1);
	expect(fixedBox.width).toBeGreaterThan(figureBox.width * 0.9);

	// Narrower room: the fluid canvas redraws at the new width, still unscaled (not a shrunk bitmap).
	await page.setViewportSize({ width: 900, height: 900 });
	await expect.poll(sharpAtShownWidth).toBe(true);
	await expect.poll(async () => fluidFrame.evaluate((f) => f.style.transform)).toBe('');

	// A bare opaque `Script error.` says nothing: not told. A named error is.
	await fluidGuest.locator('#mark').evaluate((el) => el.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' })));
	await page.waitForTimeout(300);
	await expect(editor(page).locator('.note-widget-error')).toHaveCount(0);
	await fluidGuest.locator('#mark').evaluate((el) => el.dispatchEvent(new ErrorEvent('error', { message: 'BoomWidget' })));
	await expect(editor(page).locator('.note-widget-error')).toContainText('BoomWidget');
});

test('a widget reads only what is published with the article', async ({ page }) => {
	appendToFixture(
		'\n```widget\n<p id="out">…</p><script>note.file("ai/notes.md").then(() => { out.textContent = "读到了"; }, (error) => { out.textContent = error.message; });</script>\n```\n',
	);
	await openRetainNote(page);
	const frame = editor(page).locator('iframe.note-widget-frame').last();
	await frame.scrollIntoViewIfNeeded();
	await expect(page.frameLocator('iframe.note-widget-frame >> nth=-1').locator('#out')).toHaveText('ai/notes.md 不在页面的 img/ 或 assets/ 里');
});
