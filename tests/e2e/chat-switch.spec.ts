import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// Going from one conversation to another (the list at the left of AI 问答, 对话记录 in the side panel): the one opened
// comes, never the welcome of a conversation not spoken in (问候, what to ask) in between while its words are on their
// way. 新对话 still has the welcome. Watched in the page (a MutationObserver), each time the welcome comes and for how
// long, not by a screenshot at a lucky moment.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const SEEDED = 'chat-19990202-';
/** Each conversation its own id (each test its own numbers): the tests' server keeps the conversations it has read in memory. */
const round = Date.now();
let made: string[] = [];

/** A conversation of before, spoken in (with pi): its id. */
function seedChat(n: number, title: string, answer: string): string {
	const id = `${SEEDED}${String(n).padStart(6, '0')}-${round}`;
	// Ahead of those the other files made (the column lists the latest ten): a minute apart, in order.
	const at = new Date(Date.now() + 3_600_000 - n * 60_000).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	const items = [
		{ kind: 'user', id: 'u0', text: title, context: { article: null, selection: null, mentions: [] } },
		{ kind: 'message', id: 'm0', text: answer },
	];
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: at, updated: at, service: null, configOptions: [], items }));
	made.push(id);
	return id;
}

test.beforeEach(() => {
	resetFixture();
	made = [];
});
test.afterEach(() => {
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
});

type Seen = { times: number; longest: number; titled: number };
type Watched = { welcomeSeen: { times: number; longest: number; since: number | null; titled: number; wasTitled: boolean } };

/** From now on, each time `.ai-welcome` is in the page and for how long; each time the panel's title turns 新对话. */
async function watchWelcome(page: Page): Promise<void> {
	await page.evaluate(() => {
		const newTitle = () => document.querySelector('.ai-title')?.textContent === '新对话';
		const seen = { times: 0, longest: 0, since: document.querySelector('.ai-welcome') ? performance.now() : null, titled: 0, wasTitled: newTitle() };
		(window as unknown as Watched).welcomeSeen = seen;
		new MutationObserver(() => {
			const there = Boolean(document.querySelector('.ai-welcome'));
			if (there && seen.since === null) {
				seen.times += 1;
				seen.since = performance.now();
			} else if (!there && seen.since !== null) {
				seen.longest = Math.max(seen.longest, performance.now() - seen.since);
				seen.since = null;
			}
			const titled = newTitle();
			if (titled && !seen.wasTitled) seen.titled += 1;
			seen.wasTitled = titled;
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
	});
}

const welcomeSeen = (page: Page): Promise<Seen> =>
	page.evaluate(() => {
		const { times, longest, since, titled } = (window as unknown as Watched).welcomeSeen;
		return { times, longest: since === null ? longest : Math.max(longest, performance.now() - since), titled };
	});

test('AI 问答: going between conversations in the list, the one opened comes, never the welcome in between; ＋ has it', async ({ page }) => {
	const first = seedChat(1, '甲对话的问题', '甲对话的回答。');
	const second = seedChat(2, '乙对话的问题', '乙对话的回答。');
	await openRetainNote(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	const list = page.locator('#chat-list');
	const view = page.locator('#chat-view');
	const row = (id: string) => list.locator(`.chat-row[data-chat="${id}"]`);
	// AI 问答 opened with the latest conversation (甲) first.
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toMatch(/^chat-/u);
	await row(first).click();
	await expect(view.locator('.ai-user .ai-bubble')).toHaveText('甲对话的问题');
	await expect(page.locator('.ai-welcome')).toHaveCount(0);

	await watchWelcome(page);
	for (let at = 0; at < 3; at += 1) {
		await row(second).click();
		await expect(view.locator('.ai-user .ai-bubble')).toHaveText('乙对话的问题');
		await expect(view.locator('.ai-message').last()).toContainText('乙对话的回答');
		await row(first).click();
		await expect(view.locator('.ai-user .ai-bubble')).toHaveText('甲对话的问题');
		await expect(view.locator('.ai-message').last()).toContainText('甲对话的回答');
	}
	expect(await welcomeSeen(page)).toEqual({ times: 0, longest: 0, titled: 0 });

	// A new conversation: nothing said in it, its welcome.
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect(view.locator('.ai-welcome')).toBeVisible();
	await expect(view.locator('.ai-user')).toHaveCount(0);
});

test('the side panel: going between conversations by 对话记录, the one chosen comes, never the welcome in between; 新对话 has it', async ({ page }) => {
	seedChat(3, '丙对话的问题', '丙对话的回答。');
	seedChat(4, '丁对话的问题', '丁对话的回答。');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	// Nothing open yet: a new conversation, its welcome.
	await expect(pane.locator('.ai-welcome')).toBeVisible();
	const choose = async (title: string) => {
		await pane.getByRole('button', { name: '对话记录' }).click();
		await page.getByRole('menuitem', { name: title }).first().click();
		await expect(pane.locator('.ai-user .ai-bubble')).toHaveText(title);
	};
	await choose('丙对话的问题');
	await expect(pane.locator('.ai-message').last()).toContainText('丙对话的回答');

	await watchWelcome(page);
	for (let at = 0; at < 3; at += 1) {
		await choose('丁对话的问题');
		await expect(pane.locator('.ai-message').last()).toContainText('丁对话的回答');
		await choose('丙对话的问题');
		await expect(pane.locator('.ai-message').last()).toContainText('丙对话的回答');
	}
	expect(await welcomeSeen(page)).toEqual({ times: 0, longest: 0, titled: 0 });

	await pane.getByRole('button', { name: '新对话' }).click();
	await expect(pane.locator('.ai-welcome')).toBeVisible();
	await expect(pane.locator('.ai-user')).toHaveCount(0);
});

/**
 * From now on, each frame and each change of the page: whether `area`'s conversation shows nothing at all (neither rows
 * on the screen, nor the grey lines of one being opened, nor the welcome).
 */
async function watchBlank(page: Page, area: string): Promise<void> {
	await page.evaluate((area) => {
		const seen = { blank: 0, on: true };
		(window as unknown as { blankSeen: typeof seen }).blankSeen = seen;
		const look = () => {
			const box = document.querySelector(area);
			if (!seen.on) observer.disconnect();
			if (!box || !seen.on) return;
			// Rows count once their list shows them (react-virtuoso hides it till they are at their place).
			const rows = [...box.querySelectorAll('.ai-transcript [data-index]')].some((row) => row.closest<HTMLElement>('[data-testid="virtuoso-item-list"]')?.style.visibility !== 'hidden');
			if (!rows && !box.querySelector('.ai-skeleton, .ai-welcome')) seen.blank += 1;
		};
		const observer = new MutationObserver(look);
		observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
		const frame = () => {
			look();
			if (seen.on) requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}, area);
}
const blanks = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { blankSeen: { blank: number } }).blankSeen.blank);

test('AI 问答: a conversation opened shows no blank between, nor reads the list of all; one seen just now is back at once', async ({ page }) => {
	const first = seedChat(5, '戊对话的问题', '戊对话的回答。');
	const second = seedChat(6, '己对话的问题', '己对话的回答。');
	await openRetainNote(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	const list = page.locator('#chat-list');
	const view = page.locator('#chat-view');
	const row = (id: string) => list.locator(`.chat-row[data-chat="${id}"]`);
	await expect(row(first)).toBeVisible();
	await row(first).click();
	await expect(view.locator('.ai-message').last()).toContainText('戊对话的回答');
	// The list of all conversations (every one of chats/, hundreds of KB for the author) asked for from now on.
	let listed = 0;
	await page.route(/\/api\/retainnote\/conversations(\?.*)?$/u, (route) => {
		if (route.request().method() === 'GET') listed += 1;
		return route.continue();
	});

	await watchBlank(page, '#chat-view');
	await row(second).click();
	await expect(view.locator('.ai-message').last()).toContainText('己对话的回答');
	await expect(view.locator('.ai-skeleton')).toHaveCount(0);
	expect(await blanks(page)).toBe(0);
	expect(listed).toBe(0);

	// The one seen just now: drawn from what was seen, not waiting for the server (its stream held back 3 s here).
	await page.route(`**/api/retainnote/conversations/${first}/events`, async (route) => {
		await new Promise((done) => setTimeout(done, 3000));
		await route.continue().catch(() => {});
	});
	await row(first).click();
	await expect(view.locator('.ai-message').last()).toContainText('戊对话的回答', { timeout: 1500 });
	await expect(view.locator('.ai-skeleton')).toHaveCount(0, { timeout: 1500 });
	await expect(view.locator('.ai-user .ai-bubble')).toHaveText('戊对话的问题');
	expect(await blanks(page)).toBe(0);
	expect(listed).toBe(0);
});

test('the side panel: a conversation chosen in 对话记录 shows no blank between', async ({ page }) => {
	seedChat(7, '庚对话的问题', '庚对话的回答。');
	seedChat(8, '辛对话的问题', '辛对话的回答。');
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await expect(pane.locator('.ai-welcome')).toBeVisible();
	const choose = async (title: string, answer: string) => {
		await pane.getByRole('button', { name: '对话记录' }).click();
		const item = page.getByRole('menuitem', { name: title }).first();
		await expect(item).toBeVisible();
		await watchBlank(page, '#side-ai');
		await item.click();
		await expect(pane.locator('.ai-message').last()).toContainText(answer);
		await expect(pane.locator('.ai-skeleton')).toHaveCount(0);
		expect(await blanks(page)).toBe(0);
		await page.evaluate(() => void ((window as unknown as { blankSeen: { on: boolean } }).blankSeen.on = false));
	};
	await choose('庚对话的问题', '庚对话的回答');
	await choose('辛对话的问题', '辛对话的回答');
	await choose('庚对话的问题', '庚对话的回答');
});
