import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

import type { ConversationRecord } from '@blog/agent-protocol/conversation.ts';

import { editor, openRetainNote, resetFixture } from './retainnote.ts';

/**
 * The AI panel's details taken from opencode and DeepSeek Harness (both MIT; THIRD_PARTY_NOTICES.md): what it asks
 * answered by keys, a long thing said folded, a queued word said in between, copies that say so by a check, a
 * command and its output apart, an edit's counts, what a plan's update changed, the rail and its keys, the actions
 * of answers before the latest shown on hover.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const placeholder = (page: Page) => pane(page).locator('.ai-input-placeholder');
const modelButton = (page: Page) => pane(page).locator('.ai-model');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** Focus put in a card by a click on its words (again, while the list it is in still settles as it came). */
async function focusCard(card: Locator): Promise<void> {
	await expect(async () => {
		await card.locator('.ai-question-ask').click();
		await expect(card).toBeFocused({ timeout: 500 });
	}).toPass();
}

test.beforeEach(() => resetFixture());

test('a leave asked, answered by keys with focus in its card: Enter allows, Esc refuses (it goes on, not stopped)', async ({ page }) => {
	await openAi(page);
	await tell(page, '跑一下');
	const asked = pane(page).locator('.ai-permission').last();
	await expect(asked.locator('.ai-permission-what')).toHaveText('echo hi');
	// Typing in the input: the card not focused, its keys not said.
	await expect(asked.locator('.ai-keys-hint')).toBeHidden();
	await asked.locator('.ai-permission-what').click();
	await expect(asked.locator('.ai-keys-hint')).toHaveText('回车允许 · Esc 拒绝');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toContainText('运行完了');
	// Answered: said on its step's row (the turn done, folded; opened from its capsule).
	await pane(page).locator('.activity-capsule-label').click();
	await expect(pane(page).locator('.activity-item[data-kind="execute"] .activity-approval')).toHaveText('已批准一次');

	await tell(page, '再跑一下');
	const again = pane(page).locator('.ai-permission').last();
	await expect(again.locator('button', { hasText: '允许' }).first()).toBeEnabled();
	await again.locator('.ai-permission-what').click();
	await page.keyboard.press('Escape');
	// Esc was the card's: the turn not stopped, it said so.
	await expect(pane(page).locator('.ai-message').last()).toHaveText('好，不运行了。');
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
	const second = pane(page).locator('.activity-reply').last();
	await second.locator('.activity-capsule-label').click();
	await expect(second.locator('.activity-item[data-kind="execute"] .activity-figure')).toHaveText('已拒绝');
});

test('a question answered by keys: a number picks, ⌘↩ answers; ↓ and Enter take one; Esc skips; (推荐) a tag', async ({ page }) => {
	await openAi(page);
	await tell(page, '问我');
	let card = pane(page).locator('.ai-question').last();
	await focusCard(card);
	await expect(card.locator('.ai-question-key')).toHaveText(['1', '2']);
	await page.keyboard.press('2');
	await expect(card.locator('.ai-question-choices button').nth(1)).toHaveAttribute('aria-pressed', 'true');
	await expect(card.locator('.ai-question-choices button').nth(1)).toBeFocused();
	await page.keyboard.press('ControlOrMeta+Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 def2-TZVP');

	await tell(page, '问我');
	card = pane(page).locator('.ai-question').last();
	await focusCard(card);
	await page.keyboard.press('1');
	await page.keyboard.press('ArrowDown');
	await expect(card.locator('.ai-question-choices button').nth(1)).toBeFocused();
	await page.keyboard.press('Enter');
	// This answer's, not the one before's (the same words): else what is told next goes to this question, still
	// waiting here while its answer is on its way (answerTyped), and is refused, already answered.
	await expect(pane(page).locator('.ai-message')).toHaveCount(2);
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 def2-TZVP');

	await tell(page, '问我');
	card = pane(page).locator('.ai-question').last();
	await focusCard(card);
	await page.keyboard.press('Escape');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('没答（decline）');
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);

	// Written recommended: a tag by it; answered, what was written.
	await tell(page, '推荐着问我');
	card = pane(page).locator('.ai-question').last();
	const recommended = card.locator('.ai-question-choices button').nth(1);
	await expect(recommended.locator('.ai-question-tag')).toHaveText('推荐');
	await expect(recommended.locator('.ai-question-choice')).toHaveText(/^2?ωB97X-D推荐$/u);
	await recommended.click();
	await card.getByRole('button', { name: '回答' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 ωB97X-D (推荐)');
});

test('a long thing said is folded to its first lines, opened by 展开 and folded again by 收起', async ({ page }) => {
	await openAi(page);
	await tell(page, `你好 ${'这是一句很长很长的话，要折起来。'.repeat(60)}`);
	const said = pane(page).locator('.ai-user').last();
	const fold = said.locator('.ai-fold');
	await expect(fold).toHaveAttribute('data-folded', '');
	const toggle = said.locator('.ai-fold-toggle');
	await expect(toggle).toHaveText('展开');
	const folded = (await said.locator('.ai-bubble').boundingBox())!.height;
	await toggle.click();
	await expect(toggle).toHaveText('收起');
	await expect(fold).not.toHaveAttribute('data-folded', '');
	expect((await said.locator('.ai-bubble').boundingBox())!.height).toBeGreaterThan(folded * 1.5);
	await toggle.click();
	await expect(fold).toHaveAttribute('data-folded', '');
	// A short one: no fold.
	await tell(page, '你好 短的');
	await expect(pane(page).locator('.ai-user').last().locator('.ai-fold-toggle')).toHaveCount(0);
});

test('queued while Claude Code works: 插话 says it now and what it does goes on; clicked, it is back in the input', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(placeholder(page)).toHaveText('插话：它会尽快看到（Enter）');
	// An attached selection goes with the message after the current turn.
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name: '问选中内容', exact: true }).click();
	const context = pane(page).locator('.ai-context .ai-chip-label');
	await expect(context).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	await expect(pane(page).locator('.ai-selection-chip .ai-chip-label')).toHaveAttribute('title', /结尾段落/u);
	await tell(page, '换个说法');
	const queued = pane(page).locator('.ai-queued');
	await expect(queued.locator('.ai-queued-text')).toHaveText('换个说法');
	// Clicked: back in the input, out of the queue.
	await queued.locator('.ai-queued-text').click();
	await expect(queued).toHaveCount(0);
	await expect(input(page)).toHaveText('换个说法');
	await expect(context).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	await expect(pane(page).locator('.ai-selection-chip .ai-chip-label')).toHaveAttribute('title', /结尾段落/u);
	await input(page).press('Enter');
	await expect(queued.locator('.ai-queued-text')).toHaveText('换个说法');
	// Queued with something selected: no 插话 (it would go without what is selected); said once it is done, with it.
	await expect(queued.getByRole('button', { name: '插话' })).toHaveCount(0);
	await queued.locator('.ai-queued-text').click();
	await expect(input(page)).toHaveText('换个说法');
	// Removing both attachments makes the deliberately queued message available for 插话.
	await pane(page).getByRole('button', { name: '不带上选中的内容' }).click();
	await pane(page).getByRole('button', { name: '不带上RetainNote 测试夹具' }).click();
	// Left out, the article open only shown again.
	await expect(context).toHaveText('RetainNote 测试夹具');
	await expect(pane(page).getByRole('button', { name: '附上「RetainNote 测试夹具」', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await expect(pane(page).locator('.ai-context-attach')).toHaveCount(0);
	await input(page).click();
	await input(page).press('ControlOrMeta+Enter');
	await expect(queued.locator('.ai-queued-text')).toHaveText('换个说法');
	await queued.getByRole('button', { name: '插话' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('插话收到：换个说法');
	await expect(queued).toHaveCount(0);
	await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
});

test('a command’s panel: what it printed, its lines counted, copied; an edit’s +N −M; what the plan’s update changed', async ({ page }) => {
	await openAi(page);
	await tell(page, '跑一下');
	await pane(page).locator('.ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('运行完了');
	// Done, folded to its capsule; opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	const steps = pane(page).locator('.activity-timeline');
	const run = steps.locator('.activity-item[data-kind="execute"]');
	// Allowed: folded again (open only while it waited on the author); opened, what it printed, a copy button for it and
	// for the command.
	await expect(run.locator('.activity-output')).toHaveCount(0);
	await run.locator('> .activity-head').click();
	await expect(run.locator('.activity-output')).toHaveText('hi');
	await expect(run.locator('.activity-copy')).toHaveText(['复制命令', '复制输出']);
	await expect(run.locator('.activity-box-foot-words')).toHaveText('1 行');
	// The plan: both steps changed from what they were.
	await steps.locator('.activity-item[data-kind="plan"] > .activity-head').click();
	const plan = steps.locator('.ai-plan');
	await expect(plan.locator('.ai-plan-changed')).toHaveText('2 更新');
	await expect(plan.locator('.ai-plan-change')).toHaveText(['原来进行中', '原来未开始']);
	await expect(plan.locator('.ai-plan-count')).toHaveText('2/2');
	await expect(steps.locator('.activity-item[data-kind="edit"] .activity-diff-figure')).toHaveText('+1−1');
});

test.describe('copies said by a check', () => {
	test.use({ permissions: async ({ browserName }, use) => use(browserName === 'webkit' ? [] : ['clipboard-read', 'clipboard-write']) });

	test('under an answer, a code block’s, a command’s output: copied, the button a check a moment, no toast', async ({ page, browserName }) => {
		test.skip(browserName === 'webkit', 'Playwright’s WebKit grants no clipboard permissions');
		await openAi(page);
		const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
		await tell(page, '代码');
		const answer = pane(page).locator('.ai-answer').last();
		await answer.locator('.ai-code').hover();
		await answer.locator('.ai-code .ai-copy').click();
		await expect.poll(clipboard).toBe('print(1)');
		await expect(answer.locator('.ai-code .ai-copy')).toHaveAttribute('aria-label', '已复制');
		await expect(answer.locator('.ai-code .ai-copy')).toHaveAttribute('aria-label', '复制代码', { timeout: 4000 });
		await answer.getByRole('button', { name: '复制', exact: true }).click();
		await expect(answer.getByRole('button', { name: '已复制' })).toBeVisible();
		await expect.poll(clipboard).toContain('print(1)');
		await expect(page.locator('.retainnote-toast', { hasText: '已复制' })).toHaveCount(0);

		await tell(page, '跑一下');
		await pane(page).locator('.ai-permission').getByRole('button', { name: '允许', exact: true }).click();
		await expect(pane(page).locator('.ai-message').last()).toContainText('运行完了');
		const reply = pane(page).locator('.activity-reply').last();
		const run = reply.locator('.activity-item[data-kind="execute"]');
		// Done, the turn folded to its capsule; opened from it. Allowed: the step folded again; opened, its output and the
		// copy buttons.
		await reply.locator('.activity-capsule-label').click();
		await run.locator('> .activity-head').click();
		await run.getByRole('button', { name: '复制输出' }).click();
		await expect.poll(clipboard).toBe('hi');
		await run.getByRole('button', { name: '复制命令' }).click();
		await expect.poll(clipboard).toBe('echo hi');
	});
});

test.describe('a table copied', () => {
	test.use({ permissions: async ({ browserName }, use) => use(browserName === 'webkit' ? [] : ['clipboard-read', 'clipboard-write']) });

	test('its button at its top right on hover: as Markdown, CSV or TSV, its formulas as their TeX, a check a moment', async ({ page, browserName }) => {
		test.skip(browserName === 'webkit', 'Playwright’s WebKit grants no clipboard permissions');
		await openAi(page);
		const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
		await tell(page, '表格');
		const answer = pane(page).locator('.ai-answer').last();
		await expect(answer.locator('.ai-message')).toContainText('就这些');
		const table = answer.locator('.ai-table');
		const button = table.locator('.ai-table-copy');
		await expect(button).toHaveCSS('opacity', '0');
		await table.hover();
		await expect(button).toHaveCSS('opacity', '1');
		const copyAs = async (format: string) => {
			await table.hover();
			await button.click();
			await page.getByRole('menuitem', { name: `复制为 ${format}` }).click();
			// The menu gone (its fade out) before it is opened again.
			await expect(page.getByRole('menu')).toHaveCount(0);
		};
		await copyAs('Markdown');
		await expect.poll(clipboard).toBe('| 构象 | 能量 $E$ / Hartree | 备注 |\n| --- | --- | --- |\n| c0 | -76.40 | 最低 |\n| c1 | -76.38 | a\\|b, c |');
		await expect(button).toHaveAttribute('aria-label', '已复制');
		await copyAs('CSV');
		await expect.poll(clipboard).toBe('构象,能量 $E$ / Hartree,备注\nc0,-76.40,最低\nc1,-76.38,"a|b, c"');
		await copyAs('TSV');
		await expect.poll(clipboard).toBe('构象\t能量 $E$ / Hartree\t备注\nc0\t-76.40\t最低\nc1\t-76.38\ta|b, c');
		await expect(page.locator('.retainnote-toast', { hasText: '已复制' })).toHaveCount(0);
	});
});

test('while an answer comes in, a dot after its last words and each new word fading in; done, neither', async ({ page }) => {
	await openAi(page);
	await tell(page, '长回答');
	const message = pane(page).locator('.ai-message').last();
	await expect(message).toHaveAttribute('data-streaming', '');
	const caret = () =>
		message.evaluate((element) => {
			const last = [...element.querySelectorAll('p, li')].at(-1);
			return last ? getComputedStyle(last, '::after').content : 'none';
		});
	await expect.poll(caret).toBe('" ●"');
	await expect.poll(() => message.locator('[data-sd-animate]').count()).toBeGreaterThan(0);
	await expect(message).toContainText('要点二', { timeout: 30000 });
	await expect(message).not.toHaveAttribute('data-streaming');
	await expect.poll(caret).toBe('none');
	await expect(message.locator('[data-sd-animate]')).toHaveCount(0);
});

test('a long answer coming in: words fade in in its last two blocks alone; those before are left as they are', async ({ page }) => {
	await openAi(page);
	await tell(page, '压测');
	const message = pane(page).locator('.ai-message').last();
	await expect(message).toContainText('第 3 部分', { timeout: 30_000 });
	const seen = await message.evaluate((element) => {
		const blocks = [...element.querySelectorAll('.ai-block')];
		const heading = blocks.find((block) => block.textContent === '第 1 部分')!.querySelector('h2')!;
		(window as unknown as { __words: Node }).__words = heading.firstChild!;
		return { words: heading.firstChild!.nodeName, fading: blocks.slice(0, -2).filter((block) => block.querySelector('[data-sd-animate]')).length, blocks: blocks.length };
	});
	expect(seen).toMatchObject({ words: '#text', fading: 0 });
	expect(seen.blocks).toBeGreaterThan(8);
	await expect(message).toContainText('第 5 部分', { timeout: 30_000 });
	expect(await page.evaluate(() => (window as unknown as { __words: Node }).__words.isConnected)).toBe(true);
});

test('the navigator (OpenChamber’s): five ticks however long the conversation, its list scrolling in itself with where one is in its middle; ⌘⌥[ and ⌘⌥] go to what was said before and after', async ({ page }) => {
	const id = 'chat-20261118-080000';
	const title = '消息定位测试';
	const folder = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id);
	try {
		const now = new Date().toISOString();
		const record: ConversationRecord = {
			id, title, agent: { id: 'claude', name: 'Claude' }, created: now, updated: now, cwd: process.env.RETAINNOTE_BLOG_DIR!,
			named: true, acpSessionId: null, slug: null, service: null, configOptions: [], pageThrough: null,
			items: Array.from({ length: 22 }, (_, index): ConversationRecord['items'] => [
				{ kind: 'user', id: `user-${index}`, text: `你好 第 ${index + 1} 句` },
				{ kind: 'message', id: `answer-${index}`, text: '你好。' },
			]).flat(),
		};
		mkdirSync(join(folder, 'ai'), { recursive: true });
		writeFileSync(join(folder, 'ai', 'conversation.json'), JSON.stringify(record));
		await exerciseRail(page, title);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

async function exerciseRail(page: Page, title: string): Promise<void> {
	await openAi(page);
	// Short, so that the list does not show all of it (yet some rows, under its search and over its foot).
	await page.setViewportSize({ width: 1280, height: 560 });
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: new RegExp(title, 'u') }).click();
	await expect(pane(page).locator('.ai-user .ai-bubble').last()).toHaveText('你好 第 22 句');
	// Five ticks for 22 things said, one of the last two where one is (near the end: the last said above the screen's top).
	const ticks = pane(page).locator('.ai-rail-tick');
	await expect(ticks).toHaveCount(5);
	await expect(ticks.locator('xpath=self::*[contains(@class, "is-here")]')).toHaveCount(1);
	expect(await ticks.evaluateAll((all) => all.findIndex((tick) => tick.classList.contains('is-here')))).toBeGreaterThanOrEqual(3);
	// Pointed at: the list of all of it, more than fits, scrolling in itself, where one is in sight.
	await pane(page).locator('.ai-rail-ticks').hover();
	const list = pane(page).locator('.ai-rail-list');
	const marks = list.locator('.ai-rail-mark');
	await expect(marks).toHaveCount(22);
	expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
	await expect.poll(() => list.evaluate((node) => {
		const mark = node.querySelector('.is-here')?.getBoundingClientRect();
		const box = node.getBoundingClientRect();
		return !!mark && mark.top >= box.top && mark.bottom <= box.bottom;
	})).toBe(true);
	const here = await list.locator('.ai-rail-mark.is-here').textContent();
	expect(Number(/第 (\d+) 句/u.exec(here ?? '')?.[1])).toBeGreaterThan(15);
	// Left, it shuts a moment after.
	await page.mouse.move(10, 550);
	await expect(list).toHaveCount(0);
	// The keys, from the input: to what was said before.
	await input(page).click();
	await page.keyboard.press('ControlOrMeta+Alt+BracketLeft');
	await expect(pane(page).locator('.ai-user[data-said].is-flashed')).toBeVisible();
	const flashed = await pane(page).locator('.ai-user[data-said].is-flashed .ai-bubble').textContent();
	expect(flashed).not.toBe(here);
	expect(Number(/第 (\d+) 句/u.exec(flashed ?? '')?.[1])).toBe(Number(/第 (\d+) 句/u.exec(here ?? '')?.[1]) - 1);
}

test('the actions under answers before the latest show on hover; the latest’s always', async ({ page }) => {
	await openAi(page);
	await tell(page, '你好 一');
	await expect(pane(page).locator('.ai-message')).toHaveCount(1);
	await tell(page, '你好 二');
	await expect(pane(page).locator('.ai-message')).toHaveCount(2);
	const answers = pane(page).locator('.ai-answer');
	await expect(answers.last()).toHaveClass(/is-latest/u);
	const opacity = (at: number) => answers.nth(at).locator('.ai-message-actions').evaluate((node) => getComputedStyle(node).opacity);
	await pane(page).locator('.ai-toolbar').hover();
	await expect.poll(() => opacity(1)).toBe('1');
	await expect.poll(() => opacity(0)).toBe('0');
	await answers.nth(0).hover();
	await expect.poll(() => opacity(0)).toBe('1');
});
