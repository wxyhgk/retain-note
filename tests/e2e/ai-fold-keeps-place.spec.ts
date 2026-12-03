import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { resetFixture, slug } from './retainnote.ts';

// A step opened, read, folded again where it is (2026-12-03): a long thought opened, the conversation scrolled back up
// to its row, the row folded — the row stays where it was on the screen, the conversation does not jump to the turns
// before (near the conversation's end, the list moved it down by about the height the thought lost).

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const round = Date.now();
let made: string[] = [];

/** A conversation: three turns answered at length, a fourth whose fourth thought runs long, near its end. */
function seed(): string {
	const id = `chat-19990707-000001-${round}`;
	const at = Date.parse('2026-12-03T06:00:00.000Z');
	const context = { article: null, selection: null, mentions: [] };
	const long = Array.from({ length: 160 }, (_, n) => `Line ${n + 1} of the long thought: checking the mask bytes against the header again.`).join('\n\n');
	const items: unknown[] = [];
	for (const n of [1, 2, 3]) {
		items.push({ kind: 'user', id: `u${n}`, text: `第 ${n} 个问题`, context, turn: { startedAt: at + n * 60_000, endedAt: at + n * 60_000 + 5000, ended: 'done', agent: { id: 'codex', name: 'Codex' }, model: { value: 'm', name: 'M' } } });
		items.push({ kind: 'message', id: `a${n}`, text: Array.from({ length: 12 }, (_, k) => `第 ${n} 轮回答的第 ${k + 1} 段。`).join('\n\n') });
	}
	const start = at + 10 * 60_000;
	items.push({ kind: 'user', id: 'u4', text: '第 4 个问题', context, turn: { startedAt: start, endedAt: start + 60_000, ended: 'done', agent: { id: 'codex', name: 'Codex' }, model: { value: 'm', name: 'M' } } });
	for (const n of [1, 2, 3, 4, 5, 6]) {
		items.push({ kind: 'thought', id: `t${n}`, text: `**Thinking step ${n}**\n\n${n === 4 ? long : 'A short body.'}`, startedAt: start + n * 1000, endedAt: start + n * 1000 + 500 });
		items.push({ kind: 'tool', id: `c${n}`, title: `echo ${n}`, toolKind: 'execute', status: 'completed', content: [], locations: [], rawInput: { command: `echo ${n}` }, output: `${n}`, exitCode: 0, startedAt: start + n * 1000 + 600, endedAt: start + n * 1000 + 700 });
	}
	items.push({ kind: 'message', id: 'a4', text: '找到了。' });
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '长思考'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'codex', name: 'Codex' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null, title: '长思考', named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	made.push(id);
	return id;
}

/** Where `row` is, from the top of the conversation's scroller. */
const topIn = (row: Locator) => row.evaluate((element) => element.getBoundingClientRect().top - element.closest('.ai-transcript')!.getBoundingClientRect().top);

async function opened(page: Page): Promise<{ view: Locator; head: Locator }> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(`/retainnote?${new URLSearchParams({ article: slug, chat: seed() })}`);
	const view = page.locator('#chat-view');
	await expect(view.locator('.ai-answer', { hasText: '找到了' })).toBeVisible({ timeout: 20_000 });
	await view.locator('.activity-capsule-label').last().click();
	const head = view.locator('.ai-thought', { hasText: 'Thinking step 4' }).locator('.activity-row-toggle');
	// Opened where it is (a click of Playwright's waits for the list to stop moving, which the conversation, kept at its
	// end, may not before the test's time is up).
	await expect(head).toBeVisible();
	await head.evaluate((element: HTMLElement) => element.click());
	await expect(view.locator('.ai-thought-text', { hasText: 'Line 160 of the long thought' })).toBeAttached();
	return { view, head };
}

test.beforeEach(() => {
	resetFixture();
	made = [];
});
test.afterEach(() => {
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
});

test('a long thought opened, scrolled back up to its row, folded: the row stays where it was, the turns before not jumped to', async ({ page }) => {
	const { view, head } = await opened(page);
	const scroller = view.locator('.ai-transcript');
	// Read down to its end, then back up to its row (its turn's top above the screen, the capsule held at the top).
	await view.locator('.ai-thought-text', { hasText: 'Line 160 of the long thought' }).evaluate((element) => element.scrollIntoView({ block: 'end' }));
	await page.waitForTimeout(200);
	await head.evaluate((element) => {
		const scroller = element.closest('.ai-transcript')!;
		scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 200;
	});
	await page.waitForTimeout(200);
	const before = await topIn(head);
	await head.click();
	await expect(view.locator('.ai-thought-text', { hasText: 'Line 160 of the long thought' })).toHaveCount(0);
	await page.waitForTimeout(900);
	await expect(head).toBeInViewport();
	// Where it was; lower only by as much as the conversation, shorter now, cannot be scrolled down any more.
	const after = await topIn(head);
	const atEnd = await scroller.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1);
	if (atEnd) expect(after - before).toBeGreaterThan(-4);
	else expect(Math.abs(after - before)).toBeLessThan(4);
	// Nothing of the turns before on the screen: still in the fourth.
	await expect(view.locator('.ai-user', { hasText: '第 3 个问题' })).not.toBeInViewport();
	expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test('a long thought folded from its row held under the capsule, read to the middle: its row brought just under the capsule', async ({ page }) => {
	const { view, head } = await opened(page);
	// Its row near the top, under the held capsule; folded from there.
	await head.evaluate((element) => {
		const scroller = element.closest('.ai-transcript')!;
		scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 60;
	});
	await page.waitForTimeout(200);
	await head.click();
	await page.waitForTimeout(400);
	await expect(head).toBeInViewport();
	const capsule = view.locator('.activity-capsule-bar').last();
	const below = await capsule.evaluate((element) => element.getBoundingClientRect().bottom);
	expect(await head.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(below - 1);
});
