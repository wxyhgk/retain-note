import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, workIn } from './retainnote.ts';

// Widgets in a conversation, as ChatGPT's and Claude's apps: one being written waits for its whole page; done, it may
// ask the AI (a button in it clicked: said in the conversation) and tell it what it is at (note.tell: told with what
// is said next); shown large, it goes on from where it was. In an article, what it asks is put in the AI's input.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('a widget in an answer: kept a place while written; then it asks the AI, tells it its values, and is shown large', async ({ page }) => {
	await openAi(page);
	await tell(page, '小模块');
	const answer = pane(page).locator('.ai-answer').last();
	// Being written: its place, no frame run from half of it.
	await expect(answer.locator('.ai-preview-pending')).toHaveText('正在写交互模块…');
	await expect(answer.locator('iframe')).toHaveCount(0);
	// Whole: its frame, its title under it (the fence's options kept).
	const figure = pane(page).locator('figure.note-widget').first();
	await expect(figure.locator('figcaption')).toHaveText('参数');
	await expect(answer.locator('.ai-preview-pending')).toHaveCount(0);
	const widget = page.frameLocator('#side-ai figure.note-widget iframe.note-widget-frame >> nth=0');
	await expect(widget.locator('#shown')).toHaveText('能问 a=3');

	// Not on its own: asked as it loads, no click, nothing is said.
	await expect(widget.locator('#self')).toHaveText('自己问不了');

	// Its value changed (told), then its button: said in the conversation, the value told with it.
	await widget.locator('#a').fill('7');
	await expect(widget.locator('#shown')).toHaveText('能问 a=7');
	await widget.locator('#go').click();
	await expect(pane(page).locator('.ai-user')).toHaveCount(2);
	const user = pane(page).locator('.ai-user').last();
	await expect(user.locator('.ai-bubble')).toHaveText('上下文：用 a=7 重算');
	await expect(user.locator('.ai-user-context')).toContainText('交互模块：参数');
	const echo = pane(page).locator('.ai-answer').last();
	await expect(echo).toContainText('用 a=7 重算');
	await expect(echo).toContainText('「参数」：{"a":7}');

	// Told once: what is said next, without it. (The turn over first: said while it runs, it is put in that turn.)
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await tell(page, '上下文 再来');
	await expect(pane(page).locator('.ai-answer').last()).toContainText('上下文 再来');
	await expect(pane(page).locator('.ai-answer').last()).not.toContainText('「参数」');

	// Shown large: as it was left; changed there, the one in the answer goes on from there.
	await figure.hover();
	await figure.locator('.note-widget-expand').click();
	const dialog = page.locator('dialog.note-widget-dialog[open]');
	await expect(dialog).toContainText('参数');
	const large = page.frameLocator('dialog.note-widget-dialog iframe.note-widget-frame');
	await expect(large.locator('#shown')).toHaveText('能问 a=7');
	const box = (await dialog.locator('iframe').boundingBox())!;
	expect(box.height).toBeGreaterThan(300);
	await large.locator('#a').fill('9');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(widget.locator('#shown')).toHaveText('能问 a=9');
});

test('a widget in an article asks the AI: what it asks is put in the AI’s input, for the author to send', async ({ page }) => {
	appendToFixture('\n\n```widget title="问 AI"\n<button id="ask">问</button>\n<script>document.querySelector("#ask").onclick = () => note.ask("解释一下这条曲线");</script>\n```\n');
	await openRetainNote(page);
	// Started as it comes near the screen.
	await editor(page).locator('figure.note-widget').last().scrollIntoViewIfNeeded();
	const widget = page.frameLocator('#crepe-editor iframe.note-widget-frame >> nth=-1');
	await workIn(editor(page).locator('figure.note-widget').last());
	await widget.locator('#ask').click();
	await expect(input(page)).toHaveText('解释一下这条曲线');
	await expect(editor(page)).toBeVisible();
});

// docs/dev/2026-12-27-AI回答里高的交互模块反复重画.md: as a tall widget took its height, the list was taken to its new end
// before that height was known to it: every row taken off the page, put back, the widget begun anew, round and round.
test('a tall widget in an answer stays the same frame as it grows at the conversation’s end: what is typed in it is kept', async ({ page }) => {
	await openAi(page);
	// Every frame the widget has been in, frame by frame, and whether its row was off the page once it had been there.
	await page.evaluate(() => {
		const seen = { frames: new Set<Element>(), gone: 0 };
		Object.assign(window, { widgetSeen: seen });
		const look = () => {
			const frame = document.querySelector('#side-ai iframe.note-widget-frame');
			if (frame) seen.frames.add(frame);
			else if (seen.frames.size) seen.gone += 1;
			requestAnimationFrame(look);
		};
		look();
	});
	const seen = () => page.evaluate(() => {
		const { frames, gone } = (window as unknown as { widgetSeen: { frames: Set<Element>; gone: number } }).widgetSeen;
		return { frames: frames.size, gone };
	});
	await tell(page, '链接模块');
	const frame = pane(page).locator('iframe.note-widget-frame').first();
	const height = async () => (await frame.boundingBox())?.height ?? 0;
	await expect.poll(height).toBeGreaterThan(1600);
	const typed = page.frameLocator('#side-ai iframe.note-widget-frame >> nth=0').locator('input[name="n"]');
	await typed.evaluate((input: HTMLInputElement) => { input.value = '5'; });

	// Grown again at the end, its lower height measured by then: whether it did so by itself as the answer came was a matter of a frame.
	for (let time = 0; time < 5; time += 1) {
		await frame.evaluate(async (element: HTMLElement) => {
			const transcript = element.closest<HTMLElement>('.ai-transcript')!;
			const frames = async (count: number) => { for (let at = 0; at < count; at += 1) await new Promise(requestAnimationFrame); };
			const tall = element.style.height;
			element.style.height = '240px';
			await frames(10);
			element.style.height = tall;
			await frames(10);
			if (element.isConnected && transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight > 4) throw new Error('not kept at its end');
		});
	}
	expect(await seen()).toEqual({ frames: 1, gone: 0 });
	await expect(typed).toHaveValue('5');
});
