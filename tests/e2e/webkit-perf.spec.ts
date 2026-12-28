import { appendFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { richConversation } from './long-chat.ts';

/**
 * Measures, not checks: run by hand, PERF_OUT=file (skipped otherwise), best with --browser webkit and E2E_WORKERS=1 on
 * a quiet machine. A long conversation (300 turns) opened, scrolled by the wheel, a turn's work opened and scrolled in,
 * switched to and from another, ⌘F in it; then a long answer coming (fake-acp's 压测) while the input is typed in. Each
 * line: what, then its numbers (ms; frames timed by requestAnimationFrame, WebKit having no longtask: p50, p95, the
 * longest, how many over 50 and 100 ms, and how long past a frame those over 50 took in all).
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const out = process.env.PERF_OUT ?? '';
const note = (name: string, value: unknown) => appendFileSync(out, `${name}\t${JSON.stringify(value)}\n`);

async function startFrames(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __frames: number[]; __rec: boolean };
		w.__frames = [];
		w.__rec = true;
		let last = performance.now();
		const tick = (now: number) => {
			w.__frames.push(now - last);
			last = now;
			if (w.__rec) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
}

async function stopFrames(page: Page) {
	const frames = await page.evaluate(() => {
		const w = window as unknown as { __frames: number[]; __rec: boolean };
		w.__rec = false;
		return w.__frames.slice(1);
	});
	const sorted = [...frames].sort((a, b) => a - b);
	const q = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);
	return { frames: frames.length, p50: q(0.5), p95: q(0.95), max: Math.round(sorted.at(-1) ?? 0), over50: frames.filter((f) => f > 50).length, over100: frames.filter((f) => f > 100).length, janky: Math.round(frames.filter((f) => f > 50).reduce((a, f) => a + f - 16.7, 0)) };
}

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function openChat(page: Page, name: RegExp, last: string): Promise<number> {
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	const began = Date.now();
	await page.getByRole('menuitem', { name }).first().click();
	await expect(pane(page).locator('.ai-message').last()).toContainText(last, { timeout: 30_000 });
	return Date.now() - began;
}

/** The `count`th long answer all in: its last part there, and no more coming. */
async function answered(page: Page, count: number): Promise<void> {
	await expect(pane(page).locator('.ai-message', { hasText: '第 6 部分' })).toHaveCount(count, { timeout: 60_000 });
	const last = pane(page).locator('.ai-message', { hasText: '第 6 部分' }).last();
	await expect.poll(async () => {
		const before = await last.innerText();
		await page.waitForTimeout(300);
		return (await last.innerText()) === before;
	}, { timeout: 60_000 }).toBe(true);
}

test.skip(!out, 'a measure, run by hand with PERF_OUT');
test.beforeEach(() => resetFixture());
test.setTimeout(300_000);

test('perf: a long conversation opened, scrolled, switched, found in; typing while a long answer streams', async ({ page }) => {
	richConversation('chat-20261117-120000', '长对话甲', 300);
	richConversation('chat-20261117-130000', '长对话乙', 300);
	await page.setViewportSize({ width: 1440, height: 900 });
	await openAi(page);
	note('open-A-ms', await openChat(page, /长对话甲/u, '第 299 个回答'));
	await page.waitForTimeout(1500);

	// Scrolling up through it with the wheel, then back down.
	const transcript = pane(page).locator('.ai-transcript');
	await transcript.hover();
	await startFrames(page);
	for (let step = 0; step < 60; step += 1) {
		await page.mouse.wheel(0, -500);
		await page.waitForTimeout(16);
	}
	for (let step = 0; step < 60; step += 1) {
		await page.mouse.wheel(0, 500);
		await page.waitForTimeout(16);
	}
	note('scroll-wheel', await stopFrames(page));

	// A turn's work opened and scrolled within (the sticky row, the capped boxes).
	const head = pane(page).locator('.activity-capsule-label').last();
	if (await head.count()) {
		await startFrames(page);
		const began = Date.now();
		await head.click();
		await page.waitForTimeout(300);
		note('turn-open-ms', Date.now() - began);
		for (let step = 0; step < 30; step += 1) {
			await page.mouse.wheel(0, -300);
			await page.waitForTimeout(16);
		}
		note('scroll-open-turn', await stopFrames(page));
	}

	// Switching between the two, again and again (left at its end: else opened again where it was read).
	await pane(page).locator('.ai-latest').click();
	await expect.poll(() => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(5);
	await page.waitForTimeout(600);
	const switches: number[] = [];
	for (let round = 0; round < 3; round += 1) {
		switches.push(await openChat(page, /长对话乙/u, '第 299 个回答'));
		switches.push(await openChat(page, /长对话甲/u, '第 299 个回答'));
	}
	note('switch-ms', switches);

	// ⌘F on it: the bar, a word found 300+ times.
	if (await page.evaluate(() => 'highlights' in CSS)) {
		await transcript.click({ position: { x: 20, y: 20 } });
		await page.keyboard.press('Meta+f');
		const bar = pane(page).locator('.ai-find-bar');
		if (await bar.count().then((n) => n > 0).catch(() => false)) {
			await startFrames(page);
			const began = Date.now();
			await bar.locator('input').fill('回答');
			await expect(bar.locator('.ai-find-count')).toContainText(/\d/u, { timeout: 30_000 });
			note('find-ms', Date.now() - began);
			for (let step = 0; step < 10; step += 1) {
				await page.keyboard.press('Enter');
				await page.waitForTimeout(50);
			}
			note('find-frames', await stopFrames(page));
			await page.keyboard.press('Escape');
		}
	}

	// A new conversation: a long answer streaming in, typed over meanwhile.
	await pane(page).getByRole('button', { name: '新对话' }).click();
	await input(page).fill('压测');
	await input(page).press('Enter');
	await page.waitForTimeout(800);
	await input(page).click();
	await page.evaluate(() => {
		const w = window as unknown as { __keys: number[] };
		w.__keys = [];
		const editor = document.querySelector('#side-ai .ai-input .ProseMirror')!;
		editor.addEventListener('keydown', (event) => {
			const at = event.timeStamp;
			requestAnimationFrame(() => setTimeout(() => w.__keys.push(performance.now() - at), 0));
		});
	});
	await startFrames(page);
	for (let round = 0; round < 6; round += 1) {
		await page.keyboard.type('abcdefghij', { delay: 40 });
		await page.waitForTimeout(400);
	}
	const keys = await page.evaluate(() => (window as unknown as { __keys: number[] }).__keys);
	const sorted = [...keys].sort((a, b) => a - b);
	note('typing-while-streaming', { keys: keys.length, p50: Math.round(sorted[Math.floor(sorted.length / 2)]), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)]), max: Math.round(sorted.at(-1)!) });
	note('frames-while-streaming', await stopFrames(page));
	await answered(page, 1);

	// Streaming alone, watched (no typing).
	await input(page).fill('压测');
	await startFrames(page);
	const began = Date.now();
	await input(page).press('Enter');
	await answered(page, 2);
	note('stream-ms', Date.now() - began);
	note('frames-streaming', await stopFrames(page));
});

/** Work done by the page (Chromium: its scripts, all its tasks, in ms) as an answer of 40 parts comes: PERF_PROFILE=file for a CPU profile. */
test('perf: an answer of some 20 000 characters streams', async ({ page, browserName }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await openAi(page);
	await input(page).fill('压测 长');
	const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
	const work = async () => Object.fromEntries(((await cdp?.send('Performance.getMetrics'))?.metrics ?? []).map(({ name, value }) => [name, value]));
	await cdp?.send('Performance.enable');
	const profile = process.env.PERF_PROFILE;
	if (cdp && profile) {
		await cdp.send('Profiler.enable');
		await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
		await cdp.send('Profiler.start');
	}
	const before = await work();
	await startFrames(page);
	const began = Date.now();
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message', { hasText: '第 40 部分' })).toHaveCount(1, { timeout: 200_000 });
	await expect(pane(page).locator('[data-streaming]')).toHaveCount(0, { timeout: 60_000 });
	note('long-answer-ms', Date.now() - began);
	note('long-answer-frames', await stopFrames(page));
	if (!cdp) return;
	const after = await work();
	note('long-answer-work-ms', Object.fromEntries(['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration'].map((name) => [name, Math.round((after[name]! - before[name]!) * 1000)])));
	if (profile) writeFileSync(profile, JSON.stringify((await cdp.send('Profiler.stop')).profile));
});
