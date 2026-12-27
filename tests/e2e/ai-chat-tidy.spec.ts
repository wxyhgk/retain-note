import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { deepSeekStandIn, openRetainNote, resetFixture, sayTurn, workspaceMenu } from './retainnote.ts';

/**
 * The conversation tidied (2026-12-03, the author's): its 要点 at its very start, scrolled away with it, a chip by its
 * title once scrolled past (要点 7: its panel, a line clicked goes there); under each answer one row (its buttons, its
 * level 关键句 ⌄, who answered and what it used, ✎ 改了 2 个文件 ›), the latest's always, those before on hover; on one
 * line at 340px too. Folded, bold right after a Chinese stop stays bold (not 「。****」), and what a part leaves out is
 * a ⋯ chip, not a … read as the AI trailing off. The AI is fake-agents/fake-acp.mjs (计算台账, 折叠样张); the cheap model a
 * stand-in speaking Anthropic's API (as chat-digest.spec.ts's). E2E_SHOTS: where its looks go (side panel, whole page).
 */

const SHOTS = process.env.E2E_SHOTS ?? '';
const LEVELS = ['全文', '关键句', '简述', '要点', '一句话'];

/** The cheap model: a 要点 of the conversation, its lines pointing to what was said. */
async function fakeModel() {
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = String(parsed.messages?.[0]?.content ?? '');
			let answer: object = { candidates: [] };
			if (String(parsed.system).includes('要点')) {
				const ref = (words: string) => [...content.matchAll(/^\[(a\d+)\] AI：(.*)$/gmu)].find((match) => match[2]!.includes(words))?.[1] ?? 'none';
				const first = ref('B3LYP');
				const second = ref('SCF=XQC');
				answer = {
					conclusions: [{ text: '水分子用 B3LYP/6-31G* 优化，Opt=Tight', from: first }, { text: '频率没有虚频，结构是极小点', from: second }],
					numbers: [
						{ text: '优化后能量 -76.408 Hartree', value: '-76.408 Hartree', from: first },
						{ text: 'ZPE 0.0213 Hartree', value: '0.0213 Hartree', from: second },
					],
					commands: [{ text: '跑 Gaussian', code: 'g16 < water.gjf > water.log', from: first }],
					pitfalls: [{ problem: 'SCF 不收敛', fix: '加 SCF=XQC', from: second }],
					open: [{ text: '溶剂校正还没做', from: second }],
				};
			}
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

/** Where the AI panel is: the right column's, or 问答's whole page. */
type Where = { view: Locator; bar: Locator };

async function say(where: Where, text: string, answer: RegExp): Promise<void> {
	await sayTurn(where.view, text);
	await expect(where.view.locator('.ai-message').last()).toHaveText(answer);
}

/** A conversation long enough to scroll, its 要点 made: two turns, 现在整理, then three that change files and fold. */
async function longConversation(where: Where): Promise<void> {
	await say(where, '算一下水分子的结构', /B3LYP\/6-31G\*/u);
	await say(where, '算一下频率', /SCF=XQC/u);
	// Keep the action in view. An implicit scroll up to click it would deliberately leave the bottom.
	const digest = where.view.locator('.ai-digest-hint').getByRole('button', { name: '现在整理' });
	await expect(digest).toBeInViewport();
	await digest.click();
	await expect(where.view.locator('.ai-items-start .ai-digest .ai-digest-line')).toHaveCount(4);
	await say(where, '折叠样张', /Hartree-Fock/u);
	await say(where, '计算台账 一', /571\.9 nm/u);
	await say(where, '计算台账 二', /571\.9 nm/u);
}

/** A look kept (E2E_SHOTS): the window, or a part of it. */
const shot = async (target: Locator | Page, name: string) => {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await target.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
};

/** The looks of where it is, each named `<prefix>-…` (E2E_SHOTS). */
async function walk(page: Page, where: Where, prefix: string): Promise<void> {
	const { view, bar } = where;
	const scroller = view.locator('.ai-transcript').last();
	const card = view.locator('.ai-items-start .ai-digest');
	const chip = bar.locator('.ai-digest-chip');

	// At its end (the 要点 coming in over its rows did not take it away from there): the 要点 scrolled away, its chip by the title.
	const left = () => scroller.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
	await expect.poll(left).toBeLessThan(4);
	await expect(chip).toBeVisible();
	await expect(chip).toContainText('要点');
	await expect(chip.locator('.ai-digest-chip-count')).toHaveText('7');
	await shot(page, `${prefix}-1-end-chip`);
	// Opened: every line; a line clicked goes there (the panel shut).
	await chip.click();
	const pop = page.locator('.ai-digest-pop');
	await expect(pop.locator('.ai-digest-line')).toHaveCount(7);
	await expect.poll(left).toBeLessThan(4);
	await shot(page, `${prefix}-2-chip-open`);
	await page.keyboard.press('Escape');
	await expect(pop).toHaveCount(0);
	await chip.click();
	await pop.locator('.ai-digest-go', { hasText: '-76.408 Hartree' }).click();
	await expect(pop).toHaveCount(0);
	// (Gone to: on the screen; its flash, chat-digest.spec.ts's, may come before a long way down is scrolled.)
	await expect(view.locator('.ai-answer', { hasText: 'B3LYP/6-31G*' }).first()).toBeInViewport();

	// At its start: the card, no chip; the card is in the conversation, nothing pinned over it.
	await scroller.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }));
	await expect(card).toBeVisible();
	await expect(chip).toHaveCount(0);
	await shot(page, `${prefix}-3-top-card`);
	await scroller.evaluate((node) => node.scrollBy({ top: 240, behavior: 'instant' }));
	await page.waitForTimeout(200);
	const cardBox = await card.boundingBox();
	const top = (await scroller.boundingBox())!.y;
	expect(cardBox === null || cardBox.y < top).toBe(true);

	// The latest answer: one row, on one line, always shown; who answered and what it used, what it changed.
	await scroller.evaluate((node) => node.scrollTo({ top: node.scrollHeight, behavior: 'instant' }));
	const latest = view.locator('.ai-answer.is-latest');
	const row = latest.locator('.ai-answer-row');
	await expect(row.locator('[data-ui-id]')).toHaveCount(9);
	expect(await row.locator(':scope > [data-ui-id]').evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.uiId))).toEqual(['ai.answer.copy', 'ai.answer.time', 'ai.answer.insert', 'ai.answer.writeNote', 'ai.answer.fork', 'ai.answer.opinion', 'ai.answer.fold', 'ai.answer.details', 'ai.answer.changes']);
	expect((await row.boundingBox())!.height).toBeLessThanOrEqual(26);
	await expect(row.locator('.ai-usage-pill')).toHaveText('11.6M');
	await expect(row.locator('.ai-answer-details')).toHaveAttribute('title', /消耗 11\.6M/u);
	await expect(row.locator('.ai-changes-head')).toContainText('改了 2 个文件');
	await expect(row).toHaveCSS('opacity', '1');
	await row.hover();
	await expect(row.locator('[data-ui-id="ai.answer.writeNote"]')).toBeInViewport();
	expect(await row.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
	const refs = view.locator('.ai-reference-toggle', { hasText: '引用内容' });
	await expect(refs).toBeInViewport();
	expect(await refs.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
	// Those before: on hover only.
	const earlier = view.locator('.ai-answer', { hasText: '571.9 nm' }).first();
	await earlier.scrollIntoViewIfNeeded();
	await page.mouse.move(0, 0);
	await expect(earlier.locator('.ai-answer-row')).toHaveCSS('opacity', '0');
	await earlier.locator('.ai-message').hover();
	await expect(earlier.locator('.ai-answer-row')).toHaveCSS('opacity', '1');
	await shot(page, `${prefix}-4-rows-hover-earlier`);

	// Its files, under the row.
	await latest.scrollIntoViewIfNeeded();
	await row.locator('.ai-changes-head').click();
	await expect(latest.locator('.ai-changes-body .ai-change')).toHaveCount(2);
	await shot(page, `${prefix}-5-changes-open`);
	await row.locator('.ai-changes-head').click();

	// Its level: a small menu (the bar, how much, AI 折得更准); 关键句: the bold after 。 bold, a ⋯ chip where it cut.
	const pick = row.locator('.ai-fold-pick');
	await expect(pick).toHaveText(/全文/u);
	await pick.click();
	const panel = page.locator('.ai-fold-panel');
	await expect(panel.locator('.ai-fold-bar')).toBeVisible();
	await panel.locator(`.ai-fold-stop[data-level="2"]`).click();
	await expect(pick).toHaveAttribute('data-level', '2');
	await expect(panel.locator('.ai-fold-count')).toHaveText(/\d+ \/ \d+ 字/u);
	await expect(panel.getByRole('button', { name: 'AI 折得更准' })).toBeVisible();
	await shot(page, `${prefix}-6-fold-open`);
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);
	await expect(pick).toHaveText(/关键句/u);
	const text = latest.locator('.ai-message');
	await expect(text).not.toContainText('****');
	await expect(text.locator('strong', { hasText: '571.9 nm 是固定几何的单点值' })).toHaveCount(1);
	await expect(text.locator('.ai-fold-more').first()).toBeVisible();
	await page.mouse.move(0, 0);
	await shot(latest, `${prefix}-7-folded-bold`);
	// The chip clicked: its part opened in place, no chip in it.
	const cutPart = text.locator('[data-fold-key]', { has: page.locator('.ai-fold-more') }).first();
	await cutPart.locator('.ai-fold-more').click();
	await page.waitForTimeout(450);
	await expect(text.locator('[data-fold-open]')).toHaveCount(1);
	await text.locator('[data-fold-open]').click();
	await page.waitForTimeout(450);
	for (const n of [1]) {
		await pick.click();
		await page.locator(`.ai-fold-panel .ai-fold-stop[data-level="${n}"]`).click();
		await page.keyboard.press('Escape');
		await expect(pick).toHaveText(new RegExp(LEVELS[n - 1]!, 'u'));
	}
}

test.beforeEach(() => resetFixture());
// What 计算台账 wrote beside the articles (fake-acp.mjs): gone, not left for the tests after (articles.spec.ts commits all there is).
test.afterEach(() => {
	const blog = process.env.RETAINNOTE_BLOG_DIR!;
	for (const name of readdirSync(blog)) if (/^\d+-\d+-ledger(?:-notes)?\.md$/u.test(name)) rmSync(join(blog, name));
});

test('the side panel at 340px: 要点 at the start, its chip once past; one row under each answer; a fold that keeps bold, its ⋯ chip', async ({ page }) => {
	test.setTimeout(180_000);
	const model = await fakeModel();
	try {
		await page.setViewportSize({ width: 1280, height: 960 });
		await page.addInitScript(() => localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: true, tab: 'ai', width: 340, v: 2 })));
		await openRetainNote(page);
		deepSeekStandIn(model.url);
		await page.locator('#side-tab-ai').click();
		const view = page.locator('#side-ai');
		await expect(view.locator('.ai-effort')).toBeVisible();
		const where = { view, bar: view.locator('.ai-toolbar') };
		await longConversation(where);
		await walk(page, where, 'side-340');
	} finally {
		deepSeekStandIn(false);
		await model.close();
	}
});

test('AI 问答, the whole page: the same, the chip in the window’s bar', async ({ page }) => {
	test.setTimeout(180_000);
	const model = await fakeModel();
	try {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await openRetainNote(page);
		deepSeekStandIn(model.url);
		// Begun in the right column (by the page open: what it changes is the page's), read whole in the middle.
		await page.locator('#side-tab-ai').click();
		const side = page.locator('#side-ai');
		await expect(side.locator('.ai-effort')).toBeVisible();
		await longConversation({ view: side, bar: side.locator('.ai-toolbar') });
		// At its end there first (the turn's end settled), then moved to the middle.
		const sideScroller = side.locator('.ai-transcript').last();
		await expect.poll(() => sideScroller.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(4);
		await workspaceMenu(page, 'sidebar-chats');
		const view = page.locator('#chat-view');
		await expect(view.locator('.ai-pane.is-full, .ai-pane').first()).toBeVisible();
		await walk(page, { view, bar: page.locator('#chat-bar-title') }, 'page');
	} finally {
		deepSeekStandIn(false);
		await model.close();
	}
});
