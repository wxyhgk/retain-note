import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import type { ConversationItem, ConversationRecordRead } from '@blog/agent-protocol/conversation.ts';

import { richConversation } from './long-chat.ts';
import { fakeService } from './fake-agents/fake-service.mjs';
import { appendToFixture, editFixture, editor, fixtureHas, openSettings, openRetainNote, removeArticle, resetFixture, saveStatus, savedMarkdown, scienceBlock, serviceMenu, writeArticle, writeFixtureFile, workspaceMenu } from './retainnote.ts';

// The AI tab: a coding agent spoken to over the Agent Client Protocol (a stand-in here:
// tests/e2e/fake-agents/fake-acp.mjs), which thinks, says what it will do, asks leave to run a command, runs it,
// changes a file and keeps a plan; each drawn as it comes, the leave answered in the panel.

const pane = (page: Page) => page.locator('#side-ai');
/** The input: an editor as articles' (its words while empty over it). */
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const placeholder = (page: Page) => pane(page).locator('.ai-input-placeholder');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const exactly = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'u');
/** A menu's item (the bars', the picker's foot's): by the words it begins with. */
const menuItem = (page: Page, name: string) => page.locator('.ai-menu [role^="menuitem"]', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u') }).first();
/** The model picker, and a model in it by its name as listed. */
const picker = (page: Page) => page.locator('.ai-picker');
const pick = (page: Page, name: string) => picker(page).locator('.ai-pick', { has: page.locator('.ai-pick-name', { hasText: exactly(name) }) }).first();

/** The paperclip of an article's chip above the input: aria-pressed says whether it goes with what is said. */
const articleToggle = (page: Page, title: string) => pane(page).getByRole('button', { name: `附上「${title}」`, exact: true });

async function attachNote(page: Page, name: '问这篇' | '问选中内容'): Promise<void> {
	await page.locator('#page-menu').click();
	await page.getByRole('menuitem', { name, exact: true }).click();
}

/** The model `name` chosen from the picker. */
async function chooseModel(page: Page, name: string): Promise<void> {
	await modelButton(page).click();
	await pick(page, name).click();
	await expect(picker(page)).toHaveCount(0);
}

/** The AI that runs it, from its own menu under the input (left of the model's). */
async function chooseAgent(page: Page, name: string): Promise<void> {
	await pane(page).locator('.ai-agent').click();
	await page.getByRole('menuitemradio', { name, exact: true }).click();
	await expect(page.getByRole('menuitemradio', { name, exact: true })).toHaveCount(0);
	await expect(pane(page).locator('.ai-agent')).toHaveAttribute('aria-label', `AI：${name}`);
}

/** From the picker's foot: what it may do without asking (权限). */
async function chooseAtFoot(page: Page, which: '权限', name: string): Promise<void> {
	await modelButton(page).click();
	await picker(page).locator('.ai-picker-foot-item', { hasText: which }).click();
	await page.getByRole('menuitemradio', { name, exact: true }).click();
	await expect(picker(page)).toHaveCount(0);
}

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	// Begun at once: its options under the input when it is ready (the model that of the
	// service a test before may have saved).
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
}

/**
 * ··· › 设置 › AI: 设置 › AI opened, the AIs listed at its left (Claude Code and Codex on in the tests:
 * RETAINNOTE_AGENTS_ON); `ai` chosen there, its settings shown at the right.
 */
async function openModels(page: Page, ai?: 'pi' | 'claude') {
	await pane(page).getByRole('button', { name: '更多', exact: true }).click();
	await page.getByRole('menuitem', { name: '设置 › AI' }).click();
	const sheet = page.locator('#settings-ai-models #config-center');
	await expect(sheet).toBeVisible();
	if (ai) {
		await sheet.locator(`#agents-list li[data-agent="${ai}"] [data-config-key]`).click();
		await expect(sheet.locator(`[data-config-pane="${ai}"]`)).toBeVisible();
	}
	return {
		sheet,
		// What the AI chosen runs on: its own setting and the services added for it (its form, what was said of a save).
		services: sheet.getByTestId(`agent-services-${ai ?? 'claude'}`),
		form: sheet.getByTestId('service-form'),
	};
}

/** A service of 设置 › AI › 服务 saved as the page saves one (tried first: it is on this machine). */
async function addServiceByApi(page: Page, service: { name: string; baseUrl: string; apiKey: string }): Promise<void> {
	const ok = await page.evaluate(async (change) => (await fetch('/api/retainnote/ai-services', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'custom', ...change }) })).ok, service);
	expect(ok).toBe(true);
}

/** The services all let go (the tests after see none). */
const clearServices = (page: Page) =>
	page.evaluate(async () => {
		const shown = (await (await fetch('/api/retainnote/ai-services')).json()) as { services: Array<{ id: string }> };
		for (const service of shown.services) await fetch(`/api/retainnote/ai-services/${service.id}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
		await fetch('/api/retainnote/ai-services/use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'claude', service: 'claude-account' }) });
	});

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());

test('a long answer streams in: the blocks done are not drawn again, what is selected in them stays selected', async ({ page }) => {
	await openAi(page);
	await tell(page, '长回答');
	const blocks = pane(page).locator('.ai-message .ai-block');
	await expect(blocks.nth(3)).toBeVisible();
	// The first paragraph selected while the rest comes in.
	await page.evaluate(() => {
		const first = document.querySelector('#side-ai .ai-message .ai-block')!;
		(first as HTMLElement).dataset.marked = '';
		const range = document.createRange();
		range.selectNodeContents(first);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
	});
	await expect(blocks.nth(20)).toBeVisible();
	expect(await page.evaluate(() => getSelection()!.toString())).toContain('第 1 段');
	await expect(pane(page).locator('.ai-send')).not.toHaveAttribute('aria-label', '停下', { timeout: 30_000 });
	await expect(blocks).toHaveCount(62);
	// The same element all along.
	await expect(blocks.first()).toHaveAttribute('data-marked', '');
	expect(await page.evaluate(() => getSelection()!.toString())).toContain('第 1 段');
});

test('an answer come whole at once (as DeepSeek Harness sends it) is let out from its start as if streamed; opened again later, at once', async ({ page }) => {
	await openAi(page);
	// Each length the answer is shown at, and whether it was drawn as streaming then.
	const watch = () =>
		page.evaluate(() => {
			const seen: Array<[number, boolean]> = [];
			(window as unknown as { seen: typeof seen }).seen = seen;
			new MutationObserver(() => {
				const message = document.querySelector<HTMLElement>('#side-ai .ai-message');
				if (!message) return;
				const length = message.textContent?.length ?? 0;
				if (seen.at(-1)?.[0] !== length) seen.push([length, message.querySelector('[data-streaming]') !== null || message.hasAttribute('data-streaming')]);
			}).observe(document.querySelector('#side-ai')!, { subtree: true, childList: true, characterData: true, attributes: true });
		});
	const seen = () => page.evaluate(() => (window as unknown as { seen: Array<[number, boolean]> }).seen);
	await watch();
	await tell(page, '整段');
	await expect(pane(page).locator('.ai-message')).toContainText('算完了。');
	const lengths = await seen();
	const whole = lengths.at(-1)![0];
	// Shown in part first (more than one step), drawn as streaming while it was; all of it in the end.
	const partial = lengths.filter(([length]) => length > 0 && length < whole);
	expect(partial.length).toBeGreaterThan(3);
	expect(partial.every(([, streaming]) => streaming)).toBe(true);
	await expect(pane(page).locator('.ai-message [data-streaming], .ai-message[data-streaming]')).toHaveCount(0);

	// The conversation opened again once it is no longer just now: the answer whole as it is first drawn.
	await page.waitForTimeout(8500);
	await page.reload();
	await watch();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-message')).toContainText('算完了。');
	expect((await seen()).filter(([length]) => length > 0 && length < whole)).toEqual([]);
});

test('the agent thinks, asks leave to run a command, runs it once allowed, changes a file, keeps a plan; drawn as it goes', async ({ page }) => {
	await openAi(page);
	await expect(pane(page).locator('.ai-where')).toHaveText('');
	await expect(pane(page).locator('.ai-empty')).toBeVisible();
	await tell(page, '跑一下');
	await expect(input(page)).toHaveText('');
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText('跑一下');
	await expect(pane(page).locator('.ai-empty')).toBeHidden();

	// Leave asked: the command shown, three answers (OpenChamber's dock: 拒绝 at the left, 总是允许 and 允许 at the right).
	const asked = pane(page).locator('.ai-permission');
	await expect(asked.locator('.ai-permission-what')).toHaveText('echo hi');
	await expect(asked.locator('.ai-permission-choices button')).toHaveText(['拒绝', '总是允许', '允许']);
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
	await asked.getByRole('button', { name: '允许', exact: true }).click();

	// Its words, drawn as Markdown with formulas.
	const last = pane(page).locator('.ai-message').last();
	await expect(last.locator('strong')).toHaveText('hi');
	await expect(last.locator('.katex')).toHaveCount(1);
	// Done: the turn folded to its capsule (codeg's) at once, its answer after (the author's call: not left open till
	// something more is said): what it did, how many steps, how long. Opened from the capsule: each step a row on a rail
	// (not a dialog over the page), what it said between them on it too.
	const reply = pane(page).locator('.activity-reply').first();
	const capsule = reply.locator('.activity-capsule');
	await expect(capsule.locator('.activity-capsule-label')).toHaveText('执行过程');
	await expect(capsule.locator('.activity-capsule-summary')).toHaveText('2 步');
	await expect(capsule.locator('.activity-capsule-time')).toHaveText(/^ · \d+ 秒$/u);
	await expect(capsule.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await capsule.locator('.activity-capsule-label').click();
	await expect(capsule.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'true');
	const steps = reply.locator('.activity-timeline');
	await expect(steps.locator('.activity-item[data-kind="note"] .ai-message')).toHaveText('收到（模型 small）。我来运行命令。');
	await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(0);
	// The thought: 思考 and what it was about, in a line; opened, all of it.
	const thought = steps.locator('.ai-thought');
	await expect(thought.locator('> .activity-head')).toHaveText('思考先看看要做什么');
	await expect(thought.locator('.ai-thought-text')).toHaveCount(0);
	await thought.locator('> .activity-head').click();
	await expect(thought.locator('.ai-thought-text')).toHaveText('先看看要做什么。');
	// The command: its ring's glyph, 命令 and itself; done (nothing said of it), the leave answered on its row; open
	// (it waited on the author once: it stays open, codeg's latch), what it printed; folded by its row.
	const run = steps.locator('.activity-item[data-kind="execute"]');
	await expect(run).toHaveAttribute('data-status', 'succeeded');
	await expect(run.locator('.rail-glyph')).toHaveClass(/lucide-square-terminal/u);
	await expect(run.locator('.activity-label')).toHaveText('命令echo hi');
	await expect(run.locator('.activity-approval')).toHaveText('已批准一次');
	// Open while it waited for the author; allowed, folded again (the author's call: not left open); opened, its output.
	await expect(run.locator('.activity-detail')).toHaveCount(0);
	await run.locator('> .activity-head').click();
	await expect(run.locator('.activity-output')).toHaveText('hi');
	// The plan, the latest of it.
	const plan = steps.locator('.activity-item[data-kind="plan"]');
	await expect(plan.locator('.activity-figure')).toHaveText('2/2');
	await plan.locator('> .activity-head').click();
	await expect(plan.locator('.ai-plan li')).toHaveClass([/is-completed/u, /is-completed/u]);
	// The change to a file: 编辑, its name, +1 −1; opened, as lines taken away and put in.
	const edit = steps.locator('.activity-item[data-kind="edit"]');
	await expect(edit.locator('.activity-label')).toHaveText('编辑index.md');
	await expect(edit.locator('.activity-diff-figure')).toHaveText('+1−1');
	await edit.locator('> .activity-head').click();
	await expect(edit.locator('.ai-diff-file')).toHaveText('index.md');
	await expect(edit.locator('.ai-diff-line .ai-diff-text')).toHaveText(['旧的一行', '新的一行']);
	await expect(edit.locator('.ai-diff-line .ai-diff-sign')).toHaveText(['−', '+']);
	// Folded from its foot: 收起 2 步 · N 秒; the capsule and the answer left.
	await expect(steps.locator('.activity-foot')).toHaveText(/^收起 2 步 · \d+ 秒$/u);
	await steps.locator('.activity-foot').click();
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect(capsule.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await expect(pane(page).locator('.ai-message')).toHaveCount(1);

	await expect(pane(page).locator('.ai-title')).toHaveText('问：跑一下');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');

	// Another model for what comes next.
	await chooseModel(page, 'Large');
	await tell(page, '再跑一下');
	await pane(page).locator('.ai-permission').last().getByRole('button', { name: '拒绝' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('好，不运行了。');
	// Not allowed: the author's choice, not a failure (the author's call, not codeg's way): not counted, its row says
	// 已拒绝 in gray, its ring not red. (Done, folded; opened from its capsule.)
	const second = pane(page).locator('.activity-reply').last();
	await expect(second.locator('.activity-capsule-summary')).toHaveText('1 步');
	await expect(second.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await second.locator('.activity-capsule-label').click();
	await expect(second.locator('.activity-item[data-kind="note"] .ai-message')).toHaveText('收到（模型 large）。我来运行命令。');
	const refused = second.locator('.activity-item[data-kind="execute"]');
	await expect(refused).toHaveAttribute('data-status', 'rejected');
	await expect(refused.locator('.activity-figure')).toHaveText('已拒绝');
	await expect(refused.locator('.activity-figure .activity-tone-danger')).toHaveCount(0);

	// The page loaded again: the same conversation, as it was.
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['跑一下', '再跑一下']);
	await expect(pane(page).locator('.ai-title')).toHaveText('问：再跑一下');
});

test('a turn’s timeline, as codeg draws it: thoughts by what they are about, a tool by its name and argument, pages refused (open by themselves, their errors in a red box), the words said between them on dots, a command by its description; its capsule counts the steps and the failures (a link to the first)', async ({ page }) => {
	await openAi(page);
	await tell(page, '抓取');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('拿到了：这一帖讲的是帖子正文。');
	const reply = pane(page).locator('.activity-reply');
	await expect(reply.locator('.activity-capsule-label')).toHaveText('执行过程');
	await expect(reply.locator('.activity-capsule-summary')).toHaveText('4 步 · 2 次失败');
	// Done, folded to its capsule; opened from it.
	await expect(reply.locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await reply.locator('.activity-capsule-label').click();
	const rows = reply.locator('.activity-timeline > .activity-item');
	await expect(rows).toHaveCount(11);
	await expect(rows.nth(0)).toHaveAttribute('data-kind', 'thought');
	await expect(rows.nth(0).locator('.activity-label')).toHaveText('思考用户想让我看看一个链接：https://linux.do/t/topic/3102523/6');
	await expect(rows.nth(0).locator('.rail-glyph')).toHaveClass(/lucide-brain/u);
	// A tool: its name in the code face, its argument after it, a wrench in its ring.
	await expect(rows.nth(1).locator('.activity-name')).toHaveText('ToolSearch: select:web_fetch');
	await expect(rows.nth(1).locator('.activity-words')).toHaveText('select:web_fetch');
	await expect(rows.nth(1).locator('.rail-glyph')).toHaveClass(/lucide-wrench/u);
	// A page refused: 抓取 and its address (no scheme), 失败 in red at its end, its ring red, its error open in a red box.
	const fetched = rows.nth(3);
	await expect(fetched).toHaveAttribute('data-status', 'failed');
	await expect(fetched.locator('.activity-label')).toHaveText('抓取linux.do/t/topic/3102523/6');
	await expect(fetched.locator('.activity-figure')).toHaveText('失败');
	await expect(fetched.locator('.activity-box')).toHaveAttribute('data-tone', 'danger');
	await expect(fetched.locator('.activity-result')).toHaveText('Error during fetch for https://linux.do/t/topic/3102523/6: Request failed with status code 403');
	const red = await fetched.locator('.activity-figure span').evaluate((node) => getComputedStyle(node).color);
	expect(await fetched.locator('.rail-glyph').evaluate((node) => getComputedStyle(node).color)).toBe(red);
	// What it said between the steps: on a dot, in the words' own colour.
	const said = rows.nth(5);
	await expect(said).toHaveAttribute('data-marker', 'dot');
	await expect(said.locator('.ai-message')).toHaveText('403 被反爬了。Discourse 论坛有 JSON API，试试换个路径。');
	await expect(said.locator('.ai-message-actions')).toHaveCount(0);
	// A command by the agent's own words of it; opened, the command itself.
	const command = rows.nth(9);
	await expect(command.locator('.activity-label')).toHaveText('命令Fetch linux.do topic JSON with browser user agent');
	await command.locator('> .activity-head').click();
	await expect(command.locator('.activity-command')).toContainText("curl -sL -A 'Mozilla/5.0'");
	// The foot folds it; the capsule's red 「2 次失败」 opens it again at the first failure.
	await reply.locator('.activity-foot').click();
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await reply.locator('button.activity-capsule-failed').click();
	await expect(reply.locator('.activity-timeline')).toHaveCount(1);
	await expect(fetched.locator('.activity-box')).toBeInViewport();
});

test('a turn is stopped from the send button; ＋ begins another conversation, the first kept in the list', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	const send = pane(page).locator('.ai-send');
	await expect(send).toHaveAttribute('aria-label', '停下');
	// What it is doing now: its row, the command going on.
	await expect(pane(page).locator('.activity-reply.is-live .activity-item[data-status="running"] .activity-label')).toHaveText('命令sleep 100');
	await send.click();
	await expect(pane(page).locator('.ai-stop')).toContainText('已停止');
	await expect(send).toHaveAttribute('aria-label', '发送');

	// What is chosen for an AI is given to its next conversation too.
	await chooseModel(page, 'Large');
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Large');
	await chooseAtFoot(page, '权限', '只做计划');
	const permission = () => picker(page).locator('.ai-picker-foot-item', { hasText: '权限' });
	await modelButton(page).click();
	await expect(permission()).toContainText('只做计划');
	await page.keyboard.press('Escape');
	await pane(page).getByRole('button', { name: '新对话' }).click();
	await expect(pane(page).locator('.ai-empty')).toBeVisible();
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Large');
	await modelButton(page).click();
	await expect(permission()).toContainText('只做计划');
	await page.keyboard.press('Escape');
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /慢慢来|还没说话/u }).first().click();
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText('慢慢来');
});

test('the input as OpenChamber\'s: the chips over the input; its footer the paperclip at the left, the AI, its model, how hard it thinks and 发送 at the right (a narrow panel too); the AI chosen from its own button', async ({ page }) => {
	await openAi(page);
	const box = pane(page).locator('.ai-composer-box');
	const top = box.locator('.ai-composer-top');
	const outerTop = box.locator('.ai-composer-outer-top');
	const bar = box.locator('.ai-composer-bar');
	const at = async (selector: string) => (await box.locator(selector).first().boundingBox())!;
	// On the outer layer over the inner box: the article open (a chip). Under it, the footer: the paperclip at its left; AI, model, effort and
	// 发送 at its right. (The two-layer card, docs/plans/ai-input-seasonal.md.)
	await expect(outerTop.locator('.ai-article-chip')).toBeVisible();
	const attach = bar.getByRole('button', { name: '附上文件', exact: true });
	await expect(attach).toBeVisible();
	for (const control of ['.ai-agent', '.ai-model', '.ai-effort', '.ai-send']) await expect(bar.locator(control)).toBeVisible();
	await expect(bar.locator('.ai-agent')).toHaveAttribute('aria-label', 'AI：Claude');
	expect((await at('.ai-composer-outer-top')).y).toBeLessThan((await at('.ai-input')).y);
	expect((await at('.ai-input')).y).toBeLessThan((await at('.ai-composer-bar')).y);
	const [agent, model, effort, send] = await Promise.all(['.ai-agent', '.ai-model', '.ai-effort', '.ai-send'].map(at));
	const clip = (await attach.boundingBox())!;
	expect(clip.x + clip.width).toBeLessThan(agent.x);
	expect(agent.x).toBeLessThan(model.x);
	expect(model.x).toBeLessThan(effort.x);
	expect(effort.x + effort.width).toBeLessThan(send.x);
	// 发送 at the inner box's right (the outer card's padding outside it), the paperclip at its left.
	const whole = (await box.boundingBox())!;
	expect(whole.x + whole.width - (send.x + send.width)).toBeLessThan(20);
	expect(clip.x - whole.x).toBeLessThan(24);

	// The paperclip: a file chosen, a chip of it in the first row.
	await box.locator('.ai-attach-file').setInputFiles({ name: 'results.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
	await expect(top.locator('.ai-chip', { hasText: 'results.csv' })).toBeVisible();

	// Narrow (the panel's own 340px, and less): all of it in the box, nothing over its edge; the AI by its logo alone.
	for (const width of [340, 300]) {
		await page.evaluate((px) => document.querySelector<HTMLElement>('.retainnote-shell')!.style.setProperty('--panel-width', `${px}px`), width);
		await expect(bar.locator('.ai-agent-label')).toBeHidden();
		const edge = (await box.boundingBox())!;
		for (const control of ['.ai-agent', '.ai-model', '.ai-effort', '.ai-send']) {
			const shown = (await bar.locator(control).boundingBox())!;
			expect(shown.x).toBeGreaterThanOrEqual(edge.x);
			expect(shown.x + shown.width).toBeLessThanOrEqual(edge.x + edge.width);
			expect(shown.y + shown.height).toBeLessThanOrEqual(edge.y + edge.height);
		}
		expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
		expect(await pane(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
	}
	await page.evaluate(() => document.querySelector<HTMLElement>('.retainnote-shell')!.style.setProperty('--panel-width', '480px'));
	await expect(bar.locator('.ai-agent-label')).toHaveText('Claude');

	// The AI chosen from its own button; the model picker no longer has 程序 (its foot keeps 权限).
	await modelButton(page).click();
	await expect(picker(page).locator('.ai-picker-foot-item', { hasText: '权限' })).toBeVisible();
	await expect(picker(page).locator('.ai-picker-foot-item', { hasText: '程序' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await chooseAgent(page, 'pi');
	await expect(modelButton(page)).toHaveAttribute('title', /（pi 运行）$/u);
	await expect(bar.locator('.ai-agent-label')).toHaveText('pi');
});

test('an agent whose adapter is missing says so where the answer would be', async ({ page }) => {
	await openAi(page);
	// The tests' Codex stand-in starts only on a service of RetainNote's (fake-agents/codex-acp): on Codex's own
	// setting, as here, it does not.
	await chooseAgent(page, 'Codex');
	await expect(pane(page).locator('.ai-status')).toContainText('Codex 没能启动');
	await expect(pane(page).locator('.ai-status')).toHaveClass(/is-error/u);
	// Tried again from there.
	await pane(page).locator('.ai-status').getByRole('button', { name: '重试' }).click();
	await expect(pane(page).locator('.ai-status')).toContainText('Codex 没能启动');
});

test('the server out of reach: said so in its words (not the browser’s), and what was said is back to be sent again', async ({ page }) => {
	await openAi(page);
	await page.route('**/api/retainnote/conversations/*/prompt', (route) => route.abort('failed'));
	await tell(page, '环境');
	await expect(pane(page).locator('.ai-status')).toContainText('连不上 RetainNote 的服务器');
	await expect(input(page)).toHaveText('环境');
	await page.unroute('**/api/retainnote/conversations/*/prompt');
	await pane(page).locator('.ai-status').getByRole('button', { name: '重试' }).click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('地址');

	// A stop that does not get through: said so, and the conversation shown as it is.
	await tell(page, '慢慢来');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
	await page.route('**/api/retainnote/conversations/*/cancel', (route) => route.abort('failed'));
	await pane(page).locator('.ai-send').click();
	await expect(page.locator('.retainnote-toast')).toContainText('连不上 RetainNote 的服务器');
	await page.unroute('**/api/retainnote/conversations/*/cancel');
	await pane(page).locator('.ai-send').click();
	await expect(pane(page).locator('.ai-stop').last()).toContainText('已停止');
});

test('⚙ 设置 › AI › Claude Code: a service of Anthropic’s API added there (what it speaks found by asking it), Claude Code’s new conversations on it; its key never comes back', async ({ page }) => {
	// A service that speaks Anthropic's API, here: it answers 「好」, and lists no models (one typed by hand).
	const asked: string[] = [];
	const service = createServer((request, response) => {
		asked.push(`${request.method} ${request.url} ${request.headers.authorization}`);
		response.writeHead(200, { 'content-type': 'application/json' });
		response.end(JSON.stringify({ content: [{ type: 'text', text: '好' }] }));
	});
	await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
	const address = `http://127.0.0.1:${(service.address() as import('node:net').AddressInfo).port}`;
	try {
		await openAi(page);
		const { sheet, services, form } = await openModels(page, 'claude');
		await services.getByRole('button', { name: '加一家' }).click();
		await services.getByTestId('service-gallery').getByRole('listitem', { name: '其他地址' }).click();
		await form.getByLabel('名字').fill('本机的 Anthropic');
		await form.getByLabel('接口地址').fill(address);
		await form.getByLabel('API key').fill('sk-test');
		// It lists none: a model typed by hand, tried by Anthropic's API.
		await form.getByLabel('手填的模型（目录里没有的，多个用逗号隔开）').fill('fake-main');
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveText('fake-main 能用：回答了「好」');
		expect(asked).toContain('POST /v1/messages Bearer sk-test');
		await form.getByRole('button', { name: '保存' }).click();
		// Saved; its catalog (none) said so, the model typed kept.
		await expect(services.locator('.ai-sheet-result').last()).toContainText('已保存「本机的 Anthropic」：Claude Code 的模型菜单里就有它。没能列出它的模型');
		// Claude Code's new conversations on it: one begun afresh with it.
		await services.getByRole('radio', { name: '新对话用 本机的 Anthropic' }).click();
		await expect(page.locator('.retainnote-toast')).toContainText('AI 面板的 Claude Code 新对话改用「本机的 Anthropic」');
		await page.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		await expect(pane(page).locator('.ai-where')).toHaveText('本机的 Anthropic');
		await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Fake Main');
		await tell(page, '环境');
		await expect(pane(page).locator('.ai-message')).toHaveText(`地址 ${address} 模型 fake-main key 有`);
		// The key stays on the server.
		const again = await openModels(page, 'claude');
		await serviceMenu(again.services, '本机的 Anthropic', '改');
		await expect(again.form.getByLabel('API key')).toHaveValue('');
		await expect(again.form.getByLabel('API key')).toHaveAttribute('placeholder', '已保存（不改就留空）');
		expect(await page.content()).not.toContain('sk-test');
	} finally {
		await clearServices(page).catch(() => {});
		service.close();
	}
});

test('⋯ › 设置 › AI opens 设置’s AI page, its AIs listed at the left, OpenCode first, the panel’s own chosen; closed, the conversation is where it was', async ({ page }) => {
	await openAi(page);
	const { sheet } = await openModels(page);
	await expect(page.locator('#settings-dialog [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	// Each AI a row, the easiest first: OpenCode (free, no login), the DeepSeek account, pi (a key), the subscriptions'.
	await expect(sheet.locator('#agents-list > li strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex']);
	// From the panel: the AI it is on chosen at the right (Claude Code here, the tests'), the others not.
	await expect(sheet.getByTestId('models-claude')).toBeVisible();
	await expect(sheet.getByTestId('models-opencode')).toBeHidden();
	await expect(sheet.getByTestId('models-pi')).toBeHidden();
	await expect(pane(page).locator('.ai-input')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
});

test('pi: a service of 服务 chosen in the model menu (its models under its name), pi started on it; its own setting a click away', async ({ page }) => {
	const stand = await fakeService({ name: '本机的', key: 'sk-pi-test', models: ['kimi-k3', 'glm-5.1'] });
	try {
		await openAi(page);
		await addServiceByApi(page, { name: '本机的', baseUrl: stand.base, apiKey: 'sk-pi-test' });
		await chooseAgent(page, 'pi');
		await expect(pane(page).locator('.ai-where')).toHaveText('');
		// Its own models by their makers; the service a tab of its own (its models, found by its name, under its name, its
		// makers' logos, paid for by a key).
		await modelButton(page).click();
		await expect(picker(page).locator('.ai-picker-source[data-source]')).toHaveText(['pi 自带', '本机的']);
		await picker(page).getByRole('textbox', { name: '搜索模型' }).fill('本机的');
		const group = picker(page).getByRole('group', { name: '本机的', exact: true });
		await expect(group.locator('.ai-pick .ai-pick-name')).toHaveText(['Kimi K3', 'GLM 5.1']);
		await expect(group.locator('.ai-pick .ai-pick-via')).toHaveText(['key', 'key']);
		await expect(group.locator('.ai-pick .ai-logo svg')).toHaveCount(2);
		await expect(picker(page).getByRole('button', { name: '加一家（中转或厂商的 key）' })).toHaveCount(0);
		// Found by typing.
		await picker(page).getByRole('textbox', { name: '搜索模型' }).fill('glm');
		await expect(picker(page).locator('.ai-pick .ai-pick-name')).toHaveText(['GLM 5.1']);
		await page.keyboard.press('Enter');
		await expect(picker(page)).toHaveCount(0);
		await expect(pane(page).locator('.ai-where')).toHaveText('本机的');
		await tell(page, '环境');
		await expect(pane(page).locator('.ai-message').last()).toHaveText(/^pi 模型 svc-[0-9a-f]{8}\/glm-5\.1 服务 svc-[0-9a-f]{8}$/u);
		// Its own setting: its tab.
		await modelButton(page).click();
		await picker(page).getByRole('tab', { name: 'pi 自带' }).click();
		await expect(pane(page).locator('.ai-where')).toHaveText('');
		await page.keyboard.press('Escape');
		await tell(page, '环境');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('pi 模型 other/one 服务 无');
	} finally {
		await clearServices(page).catch(() => {});
		await stand.close();
	}
});

test('the model menu: another service or AI goes on with the same conversation; a starred model is first in it; how hard it thinks, from the bars', async ({ page }) => {
	await openAi(page);
	// A service of Anthropic's API (here, on this machine): the conversation goes on with it from the menu.
	const stand = await fakeService({ name: '本机的', chat: false, anthropic: true, key: 'sk-test', models: ['fake-main'] });
	await addServiceByApi(page, { name: '本机的', baseUrl: stand.base, apiKey: 'sk-test' });
	// Its tab: the conversation on it at once (its first model).
	await modelButton(page).click();
	await picker(page).getByRole('tab', { name: '本机的' }).click();
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Fake Main');
	await page.keyboard.press('Escape');
	await tell(page, '环境');
	await expect(pane(page).locator('.ai-message').last()).toHaveText(`地址 ${stand.anthropic} 模型 fake-main key 有`);

	// The Claude account, another service: the same conversation, its agent started again for it.
	await modelButton(page).click();
	// The service's models listed (its tab chosen); the Claude account's tab, paid for by the account.
	await expect(picker(page).locator('.ai-picker-label')).toHaveText(['本机的']);
	await picker(page).getByRole('tab', { name: 'Claude 账号' }).click();
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Small');
	await expect(pane(page).locator('.ai-where')).toHaveText('');
	await expect(pick(page, 'Small').locator('.ai-pick-via')).toHaveText('账号');
	await page.keyboard.press('Escape');
	await tell(page, '环境');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('地址 无 模型 无 key 无');
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['环境', '环境']);

	// Starred: first in the menu, chosen from there.
	await modelButton(page).click();
	await pick(page, 'Large').hover();
	await pick(page, 'Large').getByRole('button', { name: '设为常用' }).click();
	await expect(picker(page).locator('.ai-picker-label').first()).toHaveText('常用');
	await picker(page).locator('.ai-pick').first().click();
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Large');
	// How hard it thinks: bars, a level from their menu.
	const effort = pane(page).locator('.ai-effort');
	await expect(effort).toHaveAttribute('aria-label', '思考：中');
	await effort.click();
	await menuItem(page, '高').click();
	await expect(effort).toHaveAttribute('aria-label', '思考：高');

	// Another AI: the same conversation, told its gist (what was said, the last turns) and where the whole is.
	await chooseAgent(page, 'pi');
	await expect(modelButton(page)).toHaveAttribute('title', /（pi 运行）$/u);
	await tell(page, '上下文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('另一个 AI');
	await expect(pane(page).locator('.ai-message').last()).toContainText('用户：环境');
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['环境', '环境', '上下文']);
	await clearServices(page);
	await stand.close();
});

test('a note and its selection are sent only when attached; switching notes preserves the attachment and @ references', async ({ page }) => {
	writeArticle('other-note', '---\ntitle: 另一篇笔记\npubDate: 2026-10-01\ndraft: true\n---\n\n另一篇的一段。\n');
	writeFixtureFile('ai/brief.md', '写给刚学量子化学的本科生。\n');
	try {
		await openAi(page);
		const chips = pane(page).locator('.ai-context .ai-chip-label');
		await expect(chips).toHaveText('RetainNote 测试夹具');
		await expect(articleToggle(page, 'RetainNote 测试夹具')).toHaveAttribute('aria-pressed', 'false');
		await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
		await expect(chips).toHaveText(['RetainNote 测试夹具', '选中的内容']);
		await attachNote(page, '问选中内容');
		await expect(chips).toHaveText(['RetainNote 测试夹具', '选中的内容']);
		await expect(pane(page).locator('.ai-context .ai-chip-remove')).toHaveCount(2);
		await page.locator('#article-list').getByText('另一篇笔记', { exact: true }).click();
		await expect(page.locator('#article-title-input')).toHaveValue('另一篇笔记');
		await expect(chips).toHaveText(['另一篇笔记', 'RetainNote 测试夹具', '选中的内容']);
		// @ names another article, from the list: a link to it where the @ was, in what is written.
		await input(page).fill('上下文 看看 @另一');
		await expect(pane(page).locator('.ai-mention')).toHaveCount(1);
		await input(page).press('Enter');
		await expect(input(page)).toHaveText('上下文 看看 另一篇笔记');
		await expect(input(page).locator('a')).toHaveText('另一篇笔记');
		await expect(chips).toHaveText(['另一篇笔记', 'RetainNote 测试夹具', '选中的内容']);
		// Named once: not offered again.
		await input(page).pressSequentially('和 @另一');
		await expect(pane(page).locator('.ai-mention')).toHaveCount(0);
		for (const _ of '@另一') await input(page).press('Backspace');
		await input(page).press('Enter');
		const answer = pane(page).locator('.ai-message').last();
		// Its brief by its whole path: an ordinary conversation works in a folder of its own, not in blog/ (4ee4fd75).
		await expect(answer).toContainText(`《RetainNote 测试夹具》，文件 retainnote-fixture/index.md（slug: retainnote-fixture，文件路径相对于笔记的 blog/ 目录）；它的写作要求文件是 ${join(process.env.RETAINNOTE_BLOG_DIR as string, 'retainnote-fixture', 'ai', 'brief.md')}，先读`);
		await expect(answer).toContainText('这句话选中的是《RetainNote 测试夹具》（retainnote-fixture/index.md）的第');
		await expect(answer).toContainText('结尾段落。');
		// The whole paragraph selected: no words of it said apart.
		await expect(answer).not.toContainText('其中用户选中的');
		await expect(answer).toContainText('用 @ 提到的文章：《另一篇笔记》，文件 other-note/index.md（没有 ai/brief.md，不用找）');
		await expect(answer).toContainText('上下文 看看 [另一篇笔记](/blog/other-note/) 和');
		// What was said is shown as said, what it named a link to it (not again under it).
		await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText('上下文 看看 另一篇笔记 和');
		await expect(pane(page).locator('.ai-user .ai-bubble .ai-page-link')).toHaveText('另一篇笔记');
		await expect(pane(page).locator('.ai-user-context').last()).toContainText('RetainNote 测试夹具');
		await expect(pane(page).locator('.ai-user-selection')).toContainText('结尾段落');

		await expect(chips).toHaveText('另一篇笔记');
		await attachNote(page, '问这篇');
		await expect(chips).toHaveText('另一篇笔记');
		await expect(pane(page).locator('.ai-context .ai-chip-remove')).toHaveCount(1);
		// × leaves it out: only shown again (its own × now hides it), not sent.
		await pane(page).locator('.ai-context .ai-chip-remove').click();
		await expect(articleToggle(page, '另一篇笔记')).toHaveAttribute('aria-pressed', 'false');
		await expect(pane(page).locator('.ai-context-attach')).toHaveCount(0);
		await tell(page, '上下文');
		await expect(pane(page).locator('.ai-message')).toHaveCount(2);
		await expect(pane(page).locator('.ai-message').last()).not.toContainText(/retainnote-fixture\/index\.md|other-note\/index\.md/u);
	} finally {
		removeArticle('other-note');
	}
});

test('the current article and editor selection are visible before they are attached to a message', async ({ page }) => {
	await openAi(page);
	const chips = pane(page).locator('.ai-context .ai-chip-label');
	await expect(chips).toHaveText('RetainNote 测试夹具');
	await expect(pane(page).locator('.ai-context .ai-chip-remove')).toHaveCount(1);

	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await expect(chips).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	const selectionChip = pane(page).locator('.ai-selection-chip');
	await expect(selectionChip.locator('.ai-chip-label')).toHaveAttribute('title', '结尾段落。');
	await selectionChip.locator('.ai-chip-label').click();
	await expect(page.locator('.editor-scroll .cite-flash')).toBeVisible();
	// The article's chip clicked: it attached, and what is selected with it.
	await articleToggle(page, 'RetainNote 测试夹具').click();
	await expect(articleToggle(page, 'RetainNote 测试夹具')).toHaveAttribute('aria-pressed', 'true');
	await expect(selectionChip).toHaveAttribute('data-attached', 'true');
	await expect(pane(page).locator('.ai-context .ai-chip-remove')).toHaveCount(2);
	// × on it: both left out, both only shown again; then closed.
	await pane(page).locator('.ai-context .ai-chip-remove').first().click();
	await expect(chips).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	await expect(articleToggle(page, 'RetainNote 测试夹具')).toHaveAttribute('aria-pressed', 'false');
	await expect(selectionChip).toHaveAttribute('data-attached', 'false');
	await pane(page).locator('.ai-context .ai-chip-remove').first().click();
	await expect(chips).toHaveText('选中的内容');
	await pane(page).locator('.ai-selection-chip .ai-chip-remove').click();
	await expect(pane(page).locator('.ai-context .ai-chip:not(.ai-reference-toggle)')).toHaveCount(0);
	await expect(pane(page).locator('.ai-context-attach')).toHaveCount(0);
});

test('a drag from the article margin offers the selected blocks to the AI', async ({ page }) => {
	appendToFixture('\n框选的第一段。\n\n框选的第二段。\n\n框外的第三段。\n');
	await openAi(page);
	const body = editor(page);
	const first = body.getByText('框选的第一段。', { exact: true });
	const last = body.getByText('框选的第二段。', { exact: true });
	await last.scrollIntoViewIfNeeded();
	const marginX = (await body.boundingBox())!.x + 4;
	const start = (await last.boundingBox())!;
	const end = (await first.boundingBox())!;
	await page.mouse.move(marginX, start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(end.x + 100, end.y + end.height / 2, { steps: 10 });
	await expect(page.locator('.pm-block-marquee')).toBeVisible();
	await page.mouse.up();
	await expect(body.locator('.pm-block-range')).toHaveText(['框选的第一段。', '框选的第二段。']);

	const selection = pane(page).getByRole('button', { name: '选中的内容', exact: true });
	await expect(selection).toHaveAttribute('title', '框选的第一段。\n\n框选的第二段。');
	await articleToggle(page, 'RetainNote 测试夹具').click();
	await selection.click();
	await expect(page.locator('.editor-scroll .cite-flash')).toBeVisible();
	await tell(page, '上下文');

	const answer = pane(page).locator('.ai-message').last();
	await expect(answer).toContainText('这句话选中的是《RetainNote 测试夹具》（retainnote-fixture/index.md）的第');
	await expect(answer).toContainText('框选的第一段。');
	await expect(answer).toContainText('框选的第二段。');
	await expect(answer).not.toContainText('框外的第三段。');
});

test('long article titles stay compact in the composer context chip', async ({ page }) => {
	const title = '长文章标题'.repeat(20);
	editFixture((markdown) => markdown.replace("title: 'RetainNote 测试夹具'", `title: '${title}'`));
	await openAi(page);
	const chip = pane(page).locator('.ai-page-context-chip');
	const pageTitle = chip.locator('.ai-page-chip');
	// Its title whole where the pointer rests (before what a click does).
	await expect(pageTitle).toHaveAttribute('title', new RegExp(`^${title}\n`, 'u'));
	expect(await chip.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(240);
	expect(await pageTitle.evaluate((element) => getComputedStyle(element.querySelector('.ai-page-title')!).textOverflow)).toBe('ellipsis');
});

test('the live article and selection chips can be closed before attachment', async ({ page }) => {
	await openAi(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	const chips = pane(page).locator('.ai-context .ai-chip-label');
	const remove = pane(page).locator('.ai-context .ai-chip-remove');
	await expect(chips).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	await expect(remove).toHaveCount(2);
	await remove.first().click();
	await expect(chips).toHaveText('选中的内容');
	await expect(pane(page).getByRole('button', { name: '附上选中的内容' })).toHaveCount(0);
	await pane(page).locator('.ai-selection-chip .ai-chip-remove').click();
	await expect(pane(page).locator('.ai-context .ai-chip:not(.ai-reference-toggle)')).toHaveCount(0);
	await tell(page, '普通问题');
	await expect(pane(page).locator('.ai-user-context').last()).toHaveCount(0);
});

test('an explicitly attached partial selection includes both the paragraph and the selected words', async ({ page }) => {
	await openAi(page);
	const ending = editor(page).locator('p', { hasText: '结尾段落' });
	await ending.click();
	await page.keyboard.press('End');
	// The last two characters (段落 of 结尾段落。, the full stop left).
	await page.keyboard.press('ArrowLeft');
	for (let index = 0; index < 2; index += 1) await page.keyboard.press('Shift+ArrowLeft');
	await attachNote(page, '问选中内容');
	await expect(pane(page).locator('.ai-context .ai-chip-label')).toHaveText(['RetainNote 测试夹具', '选中的内容']);
	await expect(pane(page).locator('.ai-selection-chip .ai-chip-label')).toHaveAttribute('title', '段落');
	await pane(page).locator('.ai-selection-chip .ai-chip-label').click();
	await expect(page.locator('.editor-scroll .cite-flash')).toBeVisible();
	await input(page).fill('上下文 这个词');
	await input(page).press('Enter');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer).toContainText('结尾段落。');
	await expect(answer).toContainText('其中用户选中的只是这几个字：「段落」');
});

test('@ offers recently opened pages in order, including the latest title of a renamed page', async ({ page }) => {
	writeArticle('other-note', '---\ntitle: 另一篇笔记\npubDate: 2026-10-01\ndraft: true\n---\n\n另一篇的一段。\n');
	writeArticle('third-note', '---\ntitle: 第三篇笔记\npubDate: 2026-10-01\ndraft: true\n---\n\n第三篇的一段。\n');
	try {
		await openAi(page);
		await page.locator('#article-title-input').fill('改过名的夹具');

		// Opened one after the other: the last one goes first.
		const list = page.locator('#article-list');
		await list.getByText('第三篇笔记', { exact: true }).click();
		await expect(page.locator('#article-title-input')).toHaveValue('第三篇笔记');
		await list.getByText('另一篇笔记', { exact: true }).click();
		await expect(page.locator('#article-title-input')).toHaveValue('另一篇笔记');
		await input(page).fill('@');
		const menu = pane(page).locator('.ai-mention-menu');
		await expect(menu.locator('.ai-mention-heading')).toHaveText('最近');
		await expect(menu.locator('.ai-mention .ai-mention-name').nth(0)).toHaveText('另一篇笔记');
		await expect(menu.locator('.ai-mention .ai-mention-name').nth(1)).toHaveText('第三篇笔记');
		await expect(menu.locator('.ai-mention .ai-mention-name').nth(2)).toHaveText('改过名的夹具');
		// Words typed: those that have them, the heading gone.
		await input(page).pressSequentially('笔记');
		await expect(menu.locator('.ai-mention-heading')).toHaveCount(0);
		// The pages (other conversations, if their titles have the words, after them).
		await expect(menu.locator('.ai-mention:not(.ai-mention-chat) .ai-mention-name')).toHaveText(['另一篇笔记', '第三篇笔记']);
	} finally {
		removeArticle('other-note');
		removeArticle('third-note');
	}
});

test('the articles a conversation names are links to them, as Notion’s page mentions: a card as the pointer rests on one, opened when clicked', async ({ page }) => {
	writeArticle('other-note', '---\ntitle: 另一篇笔记\ndescription: 另一篇的简介。\npubDate: 2026-10-01\ndraft: true\n---\n\n另一篇的一段。\n');
	try {
		await openAi(page);
		await attachNote(page, '问这篇');
		await tell(page, '提到');
		// By title (its 《》 kept), by a link to its file, by its path in code; a title of none, as it is.
		const answer = pane(page).locator('.ai-message').last();
		const links = answer.locator('.ai-page-link');
		await expect(links).toHaveText(['另一篇笔记', '这篇夹具', 'other-note/index.md']);
		await expect(answer).toContainText('参见《另一篇笔记》');
		await expect(answer).toContainText('《没有这篇》不是');

		// Rested on: its card (its 简介, its date); clicked, the article open.
		await links.first().hover();
		const card = page.locator('.page-peek');
		await expect(card.locator('.page-peek-title')).toHaveText('另一篇笔记');
		await expect(card.locator('.page-peek-description')).toHaveText('另一篇的简介。');
		await expect(card.locator('.page-peek-facts')).toHaveText('草稿 · 2026-10-01');
		await links.first().click();
		await expect(card).toBeHidden();
		const chips = pane(page).locator('.ai-context .ai-chip-label');
		await expect(chips).toHaveText('另一篇笔记');
		await expect(page.locator('#article-title-input')).toHaveValue('另一篇笔记');

		// What was told with what was said too: from AI 问答 whole, opened beside the conversation, which stays (1ba5c823).
		await pane(page).getByRole('button', { name: '显示方式' }).click();
		await page.getByRole('menuitem', { name: /^全屏/u }).click();
		await expect(page.locator('#chat-view')).toBeVisible();
		await pane(page).locator('.ai-user-context').getByRole('button', { name: 'RetainNote 测试夹具' }).click();
		await expect(chips).toHaveText('RetainNote 测试夹具');
		await expect(page.locator('#article-title-input')).toHaveValue('RetainNote 测试夹具');
		await expect(page.locator('.retainnote-shell')).toHaveAttribute('data-note-beside', '');
		await expect(page.locator('#chat-view')).toBeVisible();
	} finally {
		removeArticle('other-note');
	}
});

test('what the AI says is blocks: each dragged into the article, or clicked in where the caret is; all of it put in at once', async ({ page }) => {
	await openAi(page);
	await tell(page, '几块');
	const blocks = pane(page).locator('.ai-message .ai-block');
	// A paragraph, a formula, and the list an item a block, as the editor has them.
	await expect(blocks).toHaveCount(4);
	await expect(blocks.nth(1).locator('.ai-math-display')).toHaveCount(1);
	await expect(blocks.nth(2)).toHaveAttribute('data-markdown', '- 要点一');
	await expect(blocks.nth(3)).toHaveAttribute('data-markdown', '- 要点二');
	// The formula dragged onto the last paragraph: it goes after it.
	const formulas = editor(page).locator('.pm-display-math');
	const before = await formulas.count();
	await blocks.nth(1).hover();
	await blocks.nth(1).locator('.ai-block-handle').dragTo(editor(page).locator('p', { hasText: '结尾段落' }));
	await expect(formulas).toHaveCount(before + 1);
	// The list's second item put in from its handle's menu, where the caret is: on a new line after that paragraph.
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await blocks.nth(3).hover();
	await blocks.nth(3).locator('.ai-block-handle').click();
	// Its handle's menu: 插入到页面.
	await page.getByRole('menuitem', { name: '插入到页面' }).click();
	await expect(editor(page).locator('li', { hasText: '要点二' })).toHaveCount(1);
	await expect(editor(page).locator('li', { hasText: '要点一' })).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const saved = savedMarkdown();
	const at = (text: string) => saved.indexOf(text);
	expect(at('结尾段落。')).toBeGreaterThan(-1);
	expect(at('- 要点二')).toBeGreaterThan(at('结尾段落。'));
	expect(at('$$\nE = mc^2\n$$')).toBeGreaterThan(at('- 要点二'));

	// All of it, from under the answer.
	await pane(page).locator('.ai-message').hover();
	await pane(page).getByRole('button', { name: '插入到页面' }).click();
	await expect(editor(page)).toContainText('能量和质量的关系：');
});

test('a conversation is kept in chats/ as a page: there again once the page is opened again; deleted from the list, its folder too', async ({ page }) => {
	await openAi(page);
	await tell(page, '几块 记下来');
	await expect(pane(page).locator('.ai-message .ai-block')).toHaveCount(4);
	// The tests' chats/ is beside their copy of blog/.
	const chats = `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
	const kept = () => (existsSync(chats) ? readdirSync(chats) : []).find((name) => existsSync(join(chats, name, 'index.md')) && readFileSync(join(chats, name, 'index.md'), 'utf8').includes('```ask\n几块 记下来\n```')) ?? null;
	await expect.poll(kept).not.toBeNull();
	const folder = join(chats, kept()!);
	expect(readFileSync(join(folder, 'index.md'), 'utf8')).toContain('draft: true');
	// All of it, a moment after.
	await expect.poll(() => existsSync(join(folder, 'ai', 'conversation.json'))).toBe(true);

	// Opened again: the same conversation, as it was.
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText('几块 记下来');
	await expect(pane(page).locator('.ai-message .ai-block')).toHaveCount(4);

	// Deleted, once the author says yes: its folder gone, a new conversation begun.
	page.once('dialog', (dialog) => void dialog.accept());
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '删除这个对话' }).click();
	await expect(pane(page).locator('.ai-empty')).toBeVisible();
	expect(existsSync(folder)).toBe(false);
});

test('a command that ran and exited other than 0 (grep finding nothing) is said in gray, not counted failed; one not there at all fails still', async ({ page }) => {
	await openAi(page);
	await tell(page, '找一下');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('没找到。');
	// Its capsule counts the steps and only the one that failed.
	await expect(pane(page).locator('.activity-capsule-summary')).toHaveText('2 步 · 1 次失败');
	// Done, folded to its capsule; opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	// The two commands one row (codeg's): 运行了 2 条命令, 1 条失败; opened, each.
	const group = pane(page).locator('.activity-item[data-kind="commands"]');
	await expect(group.locator('> .activity-head .activity-label, > .activity-head .activity-verb').first()).toHaveText('运行了 2 条命令');
	await expect(group.locator('> .activity-head .activity-figure')).toHaveText('1 条失败');
	await group.locator('> .activity-head').click();
	const [found, missing] = [group.locator('.activity-child').first(), group.locator('.activity-child[data-kind="execute"]').last()];
	// grep finding nothing: done, said as that in gray (its code as the tip); a command not there: its failure in red.
	await expect(found).toHaveAttribute('data-status', 'succeeded');
	await expect(found.locator('.activity-figure')).toHaveText('无匹配');
	await expect(found.locator('.activity-figure span')).toHaveAttribute('title', 'exit 1');
	await expect(missing).toHaveAttribute('data-status', 'failed');
	await expect(missing.locator('.activity-figure')).toHaveText('命令不存在');
	const colour = (at: typeof found, part: string) => at.locator(part).evaluate((element) => getComputedStyle(element).color);
	expect(await colour(found, '.activity-figure span')).not.toBe(await colour(missing, '.activity-figure span'));
	// The ring of what failed red, its glyph too.
	expect(await colour(missing, '.rail-glyph')).toBe(await colour(missing, '.activity-figure span'));
	await missing.locator('> .activity-head').click();
	await expect(missing.locator('.activity-box')).toHaveAttribute('data-tone', 'danger');
	await expect(missing.locator('.activity-output')).toContainText('command not found: mail');
});

test('going on, a thought’s latest lines in a window under its row and the step going on by what it acted on, its words shining; done, the thought said by what it was about; a large piece of the answer shown a slice at a time', async ({ page }) => {
	await openAi(page);
	// Each length the answer is shown at, as it comes; what the thought's window shows, and each step going on (whether a
	// light passes over it). Watched as they come, not looked for: each is there for about 0.7 s (the fake AI's pauses),
	// less than the gaps between expect's later tries (1 s), which went past one now and then.
	await page.evaluate(() => {
		const lengths = new Set<number>();
		const thought = new Set<string>();
		const going: { words: string; light: boolean }[] = [];
		Object.assign(window, { answerLengths: lengths, thoughtSaid: thought, stepsGoing: going });
		new MutationObserver(() => {
			const last = [...document.querySelectorAll('.ai-message')].at(-1);
			if (last) lengths.add(last.textContent!.length);
			const shown = document.querySelector('#side-ai .ai-thought.is-going .ai-thinking-text')?.textContent;
			if (shown) thought.add(shown);
			const step = document.querySelector('#side-ai .activity-reply.is-live .activity-item[data-status="running"]');
			const words = step?.querySelector('.activity-target')?.textContent;
			if (!step || !words) return;
			const light = Boolean(step.querySelector('.activity-shimmer'));
			if (going.at(-1)?.words === words) going.at(-1)!.light ||= light;
			else going.push({ words, light });
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	});
	await tell(page, '慢慢想');
	const answer = '这是很长的一段回答，一次来了很多字。'.repeat(40);
	await expect(pane(page).locator('.ai-message').last()).toHaveText(answer);
	// The thought's window: its lines as they came, its emphasis marks left out; the file read going on, by its name.
	const thought = await page.evaluate(() => [...(window as unknown as { thoughtSaid: Set<string> }).thoughtSaid]);
	expect(thought.some((words) => words.startsWith('先看看配置文件里有什么'))).toBe(true);
	expect(thought.some((words) => words.includes('再看测试为什么挂了') && !words.includes('**'))).toBe(true);
	const going = await page.evaluate(() => (window as unknown as { stepsGoing: { words: string; light: boolean }[] }).stepsGoing);
	expect(going).toContainEqual({ words: 'config.json', light: true });
	// Shown in slices, not in one jump: its 720 characters in two (paced-text.ts) while the turn goes on, the rest at once
	// once it is over (the fake AI's 0.4 s after it), which with the page busy can come before the second slice.
	const lengths = await page.evaluate(() => [...(window as unknown as { answerLengths: Set<number> }).answerLengths]);
	expect(lengths.filter((length) => length > 0 && length < answer.length).length).toBeGreaterThanOrEqual(1);
	// Done: nothing turning, no light over anything; folded to its capsule, opened from it: the thought by its heading;
	// clicked, all of it.
	await expect(pane(page).locator('.activity-shimmer, .activity-working')).toHaveCount(0);
	await expect(pane(page).locator('.activity-capsule-label')).toHaveAttribute('aria-expanded', 'false');
	await pane(page).locator('.activity-capsule-label').click();
	await expect(pane(page).locator('.activity-item[data-kind="read"] .activity-label')).toHaveText('读取config.json');
	const head = pane(page).locator('.ai-thought > .activity-head');
	await expect(head).toHaveText('思考再看测试为什么挂了');
	await expect(pane(page).locator('.ai-thinking')).toHaveCount(0);
	await head.click();
	await expect(pane(page).locator('.ai-thought-text strong')).toHaveText('再看测试为什么挂了');
});

test('a long turn: all its steps on its timeline, searches one after another one 「查看」 row (codeg’s explore group); a thought opened a height of its own', async ({ page }) => {
	await openAi(page);
	await tell(page, '查很多');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('查完了。');
	await expect(pane(page).locator('.activity-capsule-summary')).toHaveText('22 步');
	// Done, folded to its capsule; opened from it.
	await pane(page).locator('.activity-capsule-label').click();
	const body = pane(page).locator('.activity-timeline');
	// 14 reads and commands by turns, each its row; 8 searches as one, opened to each, ending on its foot.
	await expect(body.locator('> .activity-item[data-tool]')).toHaveCount(14);
	const searches = body.locator('> .activity-item[data-kind="explore"]');
	await expect(searches.locator('> .activity-head .activity-label')).toHaveText('查看8 次搜索');
	await expect(searches.locator('.activity-child[data-tool]')).toHaveCount(0);
	await searches.locator('> .activity-head').click();
	await expect(searches.locator('.activity-child[data-tool]')).toHaveCount(8);
	await expect(searches.locator('.activity-child[data-tool]').first().locator('.activity-label')).toHaveText('搜索grep 能量 1');
	await searches.locator('.activity-child .activity-foot').click();
	await expect(searches.locator('.activity-child[data-tool]')).toHaveCount(0);
	// A thought opened: a height of its own (two-fifths of the conversation's), scrolled in.
	const height = await pane(page).locator('.ai-log').evaluate((element) => element.clientHeight);
	await body.locator('.ai-thought > .activity-head').first().click();
	const text = body.locator('.ai-thought-text').first();
	const box = await text.evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }));
	expect(box.scroll).toBeGreaterThan(box.client);
	expect(Math.abs(box.client - Math.max(160, height * 0.4))).toBeLessThan(2);
});

test('a conversation of before turns were kept, opened again: each turn’s steps under a capsule all the same (no time said), folded (nothing went on while it was looked at: codeg’s rounds); folded from its foot, the capsule brought back into view', async ({ page }) => {
	richConversation('chat-20261101-090000', '旧的长过程', 8, { kept: false, steps: 40 });
	await openAi(page);
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /旧的长过程/u }).first().click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 7 个回答');
	// To its start (by the wheel: the conversation, opened at its end, is let go of there).
	const scroller = pane(page).locator('.ai-transcript');
	await scroller.hover();
	await expect.poll(async () => {
		await page.mouse.wheel(0, -4000);
		return scroller.evaluate((element) => element.scrollTop);
	}).toBe(0);
	const reply = pane(page).locator('.activity-reply').first();
	const label = reply.locator('.activity-capsule-label');
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-capsule-summary')).toHaveText('41 步');
	await expect(reply.locator('.activity-capsule-time')).toHaveCount(0);
	await label.click();
	// Its 40 steps and the edit of the first turn.
	await expect(reply.locator('.activity-timeline > .activity-item[data-tool]')).toHaveCount(41);
	// Scrolled down to its foot: the capsule kept at the top all the same (sticky, ai-capsule-sticky.spec.ts); folded from
	// the foot, the capsule in view, the steps gone.
	const foot = reply.locator('.activity-foot');
	await foot.scrollIntoViewIfNeeded();
	const top = async (locator: typeof foot) => locator.evaluate((element) => element.getBoundingClientRect().top);
	const above = (await top(reply.locator('.activity-capsule'))) - (await top(scroller));
	expect(above).toBeGreaterThanOrEqual(0);
	expect(above).toBeLessThan(24);
	await foot.click();
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	await expect(reply.locator('.activity-timeline')).toHaveCount(0);
	await expect.poll(async () => (await top(reply.locator('.activity-capsule'))) - (await top(scroller))).toBeGreaterThanOrEqual(-1);
});

test('steps going on: each row as it comes, the conversation kept at its end, unless scrolled up', async ({ page }) => {
	await openAi(page);
	// Short: its rows (OpenChamber's, 28px each) more than a screen of it before it is scrolled up.
	await page.setViewportSize({ width: 1280, height: 520 });
	await tell(page, '查很多慢慢');
	const reply = pane(page).locator('.activity-reply.is-live');
	await expect(reply).toBeVisible();
	const scroller = pane(page).locator('.ai-transcript');
	const left = () => scroller.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
	const rows = reply.locator('.activity-timeline > .activity-item[data-tool]');
	// (Enough of them to be scrolled in.)
	await expect.poll(() => rows.count()).toBeGreaterThan(20);
	await expect.poll(left).toBeLessThan(5);
	// The foot: the loader of an agent at work (OpenChamber's).
	await expect(reply.locator('.activity-item[data-marker="working"] .activity-working')).toHaveCount(1);
	// Scrolled up (by the wheel): left there as more come.
	await scroller.evaluate((element) => {
		element.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true }));
		element.scrollTop -= 400;
	});
	const count = await rows.count();
	await expect.poll(() => rows.count()).toBeGreaterThan(count);
	expect(await left()).toBeGreaterThan(100);
	await expect(pane(page).locator('.ai-message').last()).toHaveText('查完了。', { timeout: 30_000 });
});

test('a turn over with nothing said (only thought) is said so; 接着说 asks for what it concluded', async ({ page }) => {
	await openAi(page);
	await tell(page, '只想不说');
	const notice = pane(page).locator('.ai-notice');
	await expect(notice).toContainText('停下了，但没有说结论');
	await notice.getByRole('button', { name: '接着说' }).click();
	await expect(pane(page).locator('.ai-user .ai-bubble').last()).toHaveText('接着说：把你刚才的结论告诉我。');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('结论是这样的。');
});

test('a picture the AI drew on this machine is shown, by its path', async ({ page }) => {
	await openAi(page);
	await tell(page, '画图');
	const picture = pane(page).locator('.ai-message img[alt="势能曲线"]');
	await expect(picture).toHaveCount(1);
	await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBeGreaterThan(0);
	// Small in the conversation, whole when clicked.
	expect((await picture.boundingBox())!.height).toBeLessThanOrEqual(300);
	await picture.click();
	const whole = page.locator('.ai-picture-viewer');
	await expect(whole).toBeVisible();
	await expect(whole.locator('.yarl__slide_current img')).toHaveAttribute('alt', '势能曲线');
	// A click beside it closes it.
	await whole.locator('.yarl__slide_current').click({ position: { x: 8, y: 8 } });
	await expect(whole).toBeHidden();
});

test('what the AI changes in the article open while it works is looked over once its turn is over, all at once', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(pane(page).locator('.activity-reply.is-live')).toBeVisible();
	editFixture((markdown) => markdown.replace('结尾段落。', '结尾段落，AI 改的。'));
	await expect(page.locator('.retainnote-toast')).toContainText('AI 在改这一页，做完后一起给你过目');
	editFixture((markdown) => markdown.replace('开头段落', '开头段落（AI 又改了）'));
	await page.waitForTimeout(1500);
	await expect(page.locator('#review-bar')).toBeHidden();
	// Its turn over (stopped here): the changes, together.
	await pane(page).locator('.ai-send').click();
	await expect(page.locator('#review-count')).toHaveText('磁盘上的页面有 2 处改动');
	await expect(editor(page)).toContainText('AI 又改了');
});

test('a picture the AI looked at is on its step’s row small (folded, on its capsule), whole when the step is opened; one it sends as an attachment is in its words', async ({ page }) => {
	await openAi(page);
	await tell(page, '看图');
	const loaded = (picture: import('@playwright/test').Locator) => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth);
	const sent = pane(page).locator('.ai-message img');
	await expect(sent).toHaveCount(1);
	await expect.poll(() => loaded(sent)).toBeGreaterThan(0);
	// Done, folded: the picture on the capsule; opened from it, small on the step's row.
	const step = pane(page).locator('.activity-item[data-kind="read"]');
	const label = pane(page).locator('.activity-capsule-label');
	await expect(label).toHaveAttribute('aria-expanded', 'false');
	const thumbnail = pane(page).locator('.activity-capsule .activity-capsule-picture');
	await expect(thumbnail).toHaveCount(1);
	await expect.poll(() => loaded(thumbnail)).toBeGreaterThan(0);
	await label.click();
	await expect(thumbnail).toHaveCount(0);
	await expect(step.locator('.activity-thumb')).toHaveCount(1);
	// Opened (by its words: its path opens the file, chat-file-view.spec.ts): whole.
	await step.locator('> .activity-head .activity-verb').click();
	await expect(step.locator('.activity-thumb')).toHaveCount(0);
	await expect.poll(() => loaded(step.locator('.ai-tool-picture'))).toBeGreaterThan(0);
});

test('an answer laid out to be read (排版样张, ai-prose.css): headings, lists in lists, code in cards with a bar and colours, tables scrolled across in the narrow panel, a quote, a rule, formulas, a molecule', async ({ page }) => {
	await openAi(page);
	await tell(page, '排版样张');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer).toContainText('排版好了');
	for (const tag of ['h1', 'h2', 'h3', 'h4', 'strong', 'em', 'del', 'blockquote', 'hr']) await expect(answer.locator(tag).first()).toBeVisible();
	await expect(answer.locator('a[href="https://example.com/"]')).toHaveText('一个链接');
	await expect(answer.locator(':not(pre) > code', { hasText: 'inline code' })).toBeVisible();
	// The top lists an item a block; a list in an item.
	await expect(answer.locator('.ai-block.is-item')).toHaveCount(6);
	await expect(answer.locator('li > ul > li')).toHaveCount(2);
	await expect(answer.locator('li > ol > li')).toHaveCount(2);
	// What follows a heading comes close under it: the headings' blocks marked.
	await expect(answer.locator('.ai-block.is-heading')).toHaveCount(4);
	await expect(answer.locator('.ai-block.is-rule')).toHaveCount(1);
	// Code: a card each, a bar with its language (代码 for none) and 复制, the code in its language's colours.
	const code = answer.locator('.ai-code.is-headed');
	await expect(code.locator('.ai-code-language')).toHaveText(['python', 'bash', 'ts', '代码']);
	await expect(code.locator('.ai-code-head .ai-copy')).toHaveCount(4);
	await expect(code.first().locator('.ai-copy')).toHaveAccessibleName('复制代码');
	await expect(code.first().locator('.tok-keyword').first()).toHaveText('def');
	await expect(code.nth(2).locator('.tok-keyword').first()).toHaveText('const');
	// Formulas, a molecule.
	await expect(answer.locator('.ai-math')).toHaveCount(2);
	await expect(answer.locator('.ai-math-display')).toHaveCount(1);
	await expect(answer.locator('.ai-preview svg').first()).toBeVisible();
	// In the narrow panel (340px): the wide table and the long line scrolled across in themselves, the answer as wide as
	// the panel; the narrow table not.
	const wider = (locator: ReturnType<typeof answer.locator>) => locator.evaluate((node) => node.scrollWidth - node.clientWidth);
	const tables = answer.locator('.ai-table-scroll');
	await expect(tables).toHaveCount(2);
	expect(await wider(tables.first())).toBeGreaterThan(0);
	expect(await wider(tables.nth(1))).toBe(0);
	expect(await wider(code.nth(1).locator('pre'))).toBeGreaterThan(0);
	// (By its blocks: 复制此块 hangs in the gutter at their right.)
	expect(await answer.evaluate((node) => Math.max(...[...node.querySelectorAll('.ai-block')].map((block) => block.getBoundingClientRect().right)) - node.getBoundingClientRect().right)).toBeLessThanOrEqual(0.5);
	// A table's long cell wrapped, the short ones on a line.
	await expect(tables.first().locator('td.is-long')).toHaveCount(1);
	expect(await tables.first().locator('td.is-long').evaluate((node) => getComputedStyle(node).whiteSpace)).toBe('normal');
	expect(await tables.first().locator('td').first().evaluate((node) => getComputedStyle(node).whiteSpace)).toBe('nowrap');
	// The panel at 13px; AI 问答 (the whole page) at 15px (smaller than ChatGPT's 14/16).
	expect(await answer.evaluate((node) => getComputedStyle(node).fontSize)).toBe('13px');
	await workspaceMenu(page, 'sidebar-chats');
	const whole = page.locator('#chat-view .ai-message').last();
	await expect(whole).toContainText('排版好了');
	expect(await whole.evaluate((node) => getComputedStyle(node).fontSize)).toBe('15px');
});

test('the plugins’ blocks in an answer are drawn as in the editor, and put in the article are those blocks; a picture of this machine is copied in', async ({ page }) => {
	await openAi(page);
	await tell(page, '组件');
	const blocks = pane(page).locator('.ai-message .ai-block');
	await expect(blocks).toHaveCount(6);
	// A molecule in 2D and in 3D, an energy diagram, a widget (nothing in it runs: drawn in the page), a bookmark's card.
	// (Drawn as they come in sight, as in the editor.)
	await blocks.nth(1).scrollIntoViewIfNeeded();
	await expect(blocks.nth(1).locator('.ai-preview svg').first()).toBeVisible();
	await blocks.nth(2).scrollIntoViewIfNeeded();
	await expect(blocks.nth(2).locator('.ai-preview canvas')).toHaveCount(1);
	await expect(blocks.nth(2).getByRole('button', { name: '保存视角到页面' })).toBeHidden();
	await expect(blocks.nth(3).locator('.note-energy')).toHaveCount(1);
	await expect(blocks.nth(4).locator('.note-widget-static #hello')).toHaveText('你好，交互模块');
	await expect(blocks.nth(4).locator('iframe')).toHaveCount(0);
	await expect(blocks.nth(5).locator('.note-bookmark')).toContainText('例子网页');
	// The 3D molecule dragged in: a block of the article.
	const molecules = await scienceBlock(page, 'XYZ').count();
	await blocks.nth(2).hover();
	await blocks.nth(2).locator('.ai-block-handle').dragTo(editor(page).locator('p', { hasText: '结尾段落' }));
	await expect(scienceBlock(page, 'XYZ')).toHaveCount(molecules + 1);

	// A picture the AI drew, put in where the caret is: copied into the article's img/, shown there.
	await tell(page, '画图');
	const picture = pane(page).locator('.ai-message .ai-block', { has: page.locator('img') });
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await picture.hover();
	await picture.locator('.ai-block-handle').click();
	await page.getByRole('menuitem', { name: '插入到页面' }).click();
	const shown = editor(page).locator('img[alt="势能曲线"]');
	await expect.poll(() => shown.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth).catch(() => 0)).toBeGreaterThan(0);
	expect(fixtureHas('img/plot.png')).toBe(true);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('](./img/plot.png)');
});

test('next-turn model reservation can be cancelled and applies before the queued question', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(placeholder(page)).toHaveText('插话：它会尽快看到（Enter）');
	await chooseModel(page, 'Large');
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：下轮使用 Large');
	await chooseModel(page, 'Small');
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Small');
	await chooseModel(page, 'Large');
	await input(page).fill('跑一下');
	await input(page).press('Meta+Enter');
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('跑一下');
	await tell(page, '继续');
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Large');
	await expect(pane(page).locator('.ai-message').last()).toContainText('收到（模型 large）');
	await expect(pane(page).locator('.ai-queued')).toHaveCount(0);
});

test('said while it works: Claude Code takes it in between; pi, once its turn is over (queued, or said now)', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(placeholder(page)).toHaveText('插话：它会尽快看到（Enter）');
	await tell(page, '换个方向');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('插话收到：换个方向');
	await expect(pane(page).locator('.ai-user-context', { hasText: '插话' })).toHaveCount(1);

	// pi (here, an adapter that takes nothing in between): what is said waits for its turn to be over.
	await chooseAgent(page, 'pi');
	await tell(page, '慢慢来');
	await expect(placeholder(page)).toHaveText('排队：它做完这一轮就发（Enter）');
	await tell(page, '环境');
	const queued = pane(page).locator('.ai-queued');
	await expect(queued.locator('.ai-queued-text')).toHaveText('环境');
	await expect(input(page)).toHaveText('');
	// Said now: what it does stopped, then said.
	await queued.getByRole('button', { name: '立刻发' }).click();
	await expect(pane(page).locator('.ai-stop').last()).toContainText('已停止');
	await expect(pane(page).locator('.ai-message').last()).toContainText('pi 模型');
	await expect(queued).toHaveCount(0);
});

test('said while Claude Code works, with something selected in the article: not in between (that goes alone), but once it is done, with what is selected', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢慢来');
	await expect(placeholder(page)).toHaveText('插话：它会尽快看到（Enter）');
	await editor(page).locator('p', { hasText: '结尾段落' }).click({ clickCount: 3 });
	await attachNote(page, '问选中内容');
	await expect(placeholder(page)).toHaveText('排队：它做完这一轮就发（Enter）');
	await tell(page, '上下文 这段');
	const queued = pane(page).locator('.ai-queued');
	await expect(queued.locator('.ai-queued-text')).toHaveText('上下文 这段');
	await queued.getByRole('button', { name: '立刻发' }).click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('这句话选中的是');
	await expect(pane(page).locator('.ai-message').last()).toContainText('结尾段落。');
});

test('a picture pasted into the input goes with what is said, shown small over it', async ({ page }) => {
	await openAi(page);
	const plot = readFileSync(new URL('./fixtures/plot.png', import.meta.url)).toString('base64');
	await input(page).evaluate((node, data) => {
		const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
		const transfer = new DataTransfer();
		transfer.items.add(new File([bytes], 'plot.png', { type: 'image/png' }));
		node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
	}, plot);
	await expect(pane(page).locator('.ai-picture-chip img')).toBeVisible();
	await tell(page, '看看这张');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('看到 1 张图（image/png）');
	await expect(pane(page).locator('.ai-picture-chip')).toHaveCount(0);
	await expect(pane(page).locator('.ai-user-picture')).toBeVisible();
	await expect.poll(() => pane(page).locator('.ai-user-picture').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test('any file pasted or dropped goes with what is said: kept in the conversation’s folder, the AI told where, and reads it', async ({ page }) => {
	await openAi(page);
	await input(page).evaluate((node) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['SCF Done: E(RHF) = -76.0107\n'], 'opt.log', { type: 'text/plain' }));
		node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
	});
	const chip = pane(page).locator('.ai-composer .ai-chip', { hasText: 'opt.log' });
	await expect(chip).toBeVisible();
	await tell(page, '看看这个输出');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('读到 opt.log：SCF Done: E(RHF) = -76.0107');
	await expect(chip).toHaveCount(0);
	// What was said shows the file it went with, by its name.
	await expect(pane(page).locator('.ai-user-files .ai-chip')).toHaveText('opt.log');
});

test('/ lists the commands its agent offers; one is sent as it is, nothing added after it', async ({ page }) => {
	await openAi(page);
	await input(page).fill('/re');
	const menu = pane(page).locator('.ai-command');
	await expect(menu).toHaveText([/^\/review/u]);
	await input(page).press('Enter');
	await expect(input(page)).toHaveText('/review');
	await input(page).pressSequentially('这段');
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('命令 /review 这段');
});

test('a question it asks is a form in the conversation: a choice, answered, said back to it', async ({ page }) => {
	await openAi(page);
	await tell(page, '问我');
	const question = pane(page).locator('.ai-question');
	await expect(question.locator('.ai-question-ask')).toHaveText('用哪个基组？');
	await question.getByRole('button', { name: /def2-TZVP/u }).click();
	await question.getByRole('button', { name: '回答' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 def2-TZVP');
	await expect(question.locator('.ai-question-answer')).toHaveText('你答：def2-TZVP');
});

test('what the AI said, selected (a formula in it taken whole, as written), quoted in what is said next', async ({ page }) => {
	await openAi(page);
	await tell(page, '公式');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer.locator('.katex')).toHaveCount(1);
	// From inside the formula to just after it: the formula whole.
	await answer.evaluate((node) => {
		const math = node.querySelector('.ai-math')!;
		const inside = document.createTreeWalker(math, NodeFilter.SHOW_TEXT).nextNode()!;
		const after = math.nextSibling!;
		const range = document.createRange();
		range.setStart(inside, 0);
		range.setEnd(after, 3);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);
		node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	await page.locator('.ai-quote-button').click();
	const quoted = pane(page).locator('.ai-quote-row .ai-quote');
	await expect(quoted.locator('.katex')).toHaveCount(1);
	await tell(page, '这是什么意思');
	const told = pane(page).locator('.ai-message').last();
	await expect(told).toContainText('> $E = mc^2$ 说明');
	await expect(told).toContainText('这是什么意思');
	await expect(pane(page).locator('.ai-quote-row')).toHaveCount(0);
	await expect(pane(page).locator('.ai-user').last().locator('.ai-user-quote .katex')).toHaveCount(1);
});

test('设置 › AI › 用量: what the conversations used, across them, from what the agent said of its turn (its tokens, its cost)', async ({ page }) => {
	await openAi(page);
	await tell(page, '用量');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('用了不少。');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	const usage = (await openSettings(page, 'ai-usage')).locator('#usage-settings');
	await expect(usage.locator('[data-range="7d"]')).toHaveAttribute('aria-checked', 'true');
	// Other tests on this server may have talked to it too: at least this turn.
	await expect(usage.locator('[data-total="turns"] dd').first()).toHaveText(/^[1-9]\d*$/u);
	await expect(usage.locator('[data-total="tokens"] dd').first()).toHaveText(/^(\d{1,3}(,\d{3})+|[\d.]+ 万)$/u);
	await expect(usage.locator('[data-total="cost"] dd').first()).toHaveText(/^\$\d+\.\d\d$/u);
	const model = usage.locator('#usage-models tr[data-row="Small"]');
	await expect(model).toContainText('Claude');
	await expect(model.locator('td').last()).toHaveText(/^\$\d+\.\d\d$/u);
	await expect(usage.locator('#usage-agents tr[data-row="Claude"]')).toBeVisible();
	await expect(usage.locator('#usage-folders tr[data-row="未分类"]')).toBeVisible();
	// When: this hour of the day has some; today's day of the year too.
	const hour = await page.evaluate(() => new Date().getHours());
	await expect(usage.locator(`#usage-hours [data-hour="${hour}"]`)).not.toHaveAttribute('data-value', '0');
	await expect(usage.locator('#usage-heatmap [data-today]')).not.toHaveAttribute('data-v', '0');
	// Ever: the same turn there too.
	await usage.locator('[data-range="all"]').click();
	await expect(usage.locator('[data-range="all"]')).toHaveAttribute('aria-checked', 'true');
	await expect(usage.locator('#usage-models tr[data-row="Small"]')).toBeVisible();
});

test('leave to change a file shows the change, to be read before it is allowed', async ({ page }) => {
	await openAi(page);
	await tell(page, '改文件');
	const asked = pane(page).locator('.ai-permission');
	await expect(asked.locator('.ai-permission-detail .ai-diff-line .ai-diff-text')).toHaveText(['旧的一行', '新的一行']);
	await asked.getByRole('button', { name: '允许', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('改好了。');
	await expect(asked.locator('.ai-permission-detail')).toHaveCount(0);
});

test('what was said: copied, or put back to be changed; what failed, said again; what is used of its context, a ring', async ({ page }) => {
	await openAi(page);
	await tell(page, '用量');
	// Under the answer, its actions there without a pointer on it.
	await expect(pane(page).locator('.ai-answer').last().getByRole('button', { name: '插入到页面' })).toBeVisible();
	// Gone back to before it (回到这里，改一改再问), asked first: not, here (the test of 回退 below goes back).
	// (Its buttons take the pointer once it rests on what was said.)
	await pane(page).locator('.ai-user').last().hover();
	await pane(page).locator('.ai-user').last().getByRole('button', { name: '回到这里，改一改再问' }).click();
	await expect(page.locator('#rewind-dialog')).toContainText('这句话和 AI 的回答会从对话里去掉');
	await page.locator('#rewind-dialog').getByRole('button', { name: '取消' }).click();
	await expect(page.locator('#rewind-dialog')).toHaveCount(0);
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);

	// Nearly full: the ring says so, and clicked, /compact is in the input; sent, a line where it was compacted.
	const ring = pane(page).locator('.ai-usage-ring');
	await expect(ring).toHaveText('85%');
	await expect(ring).toHaveClass(/is-full/u);
	await expect(ring).toHaveAttribute('title', /\$0\.42/u);
	await ring.click();
	await expect(input(page)).toHaveText('/compact');
	await pane(page).locator('.ai-send').click();
	const compacted = pane(page).locator('.ai-compaction');
	await expect(compacted.locator('summary')).toHaveText('上下文已压缩');
	await compacted.locator('summary').click();
	await expect(compacted.locator('.ai-compaction-summary')).toHaveText('之前聊了基组的选择。');
	await expect(ring).toHaveText('10%');

	// Failed: one card, what went wrong and the ways on; 重试 goes on where it broke, nothing said again, the card gone.
	await tell(page, '出错');
	const failed = pane(page).locator('.ai-failed');
	await expect(failed.locator('.ai-error')).toHaveText(/\S/u);
	await expect(failed.getByRole('button')).toHaveText(['重试', '换个模型重试', '设置 › AI']);
	await failed.getByRole('button', { name: '重试', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('接着做完了');
	await expect(failed).toHaveCount(0);
	await expect(pane(page).locator('.ai-user .ai-bubble', { hasText: '出错' })).toHaveCount(1);
});

test('refused by its service for what is in the conversation: said so, no compacting, gone back to before the turn that set it off', async ({ page }) => {
	await openAi(page);
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
	// Answered a little, then refused: said what it is; trying again in other words refused again.
	await tell(page, '读敏感文件');
	const failed = pane(page).locator('.ai-failed');
	await expect(failed.locator('.ai-failed-title')).toHaveText('被服务的内容审核拦下了');
	await expect(failed.locator('.ai-failed-why')).toContainText('回退到它们之前');
	await tell(page, '换个说法再试');
	await expect(failed).toHaveCount(2);
	await expect(failed.first().getByRole('button')).toHaveCount(0);
	// The way back: to before what set it off (not the last thing said), or another model.
	const ways = failed.last().getByRole('button');
	await expect(ways).toHaveText(['回退到「读敏感文件」之前', '换个模型重试']);
	await expect(pane(page).locator('.ai-compaction')).toHaveCount(0);
	await ways.first().click();
	const dialog = page.locator('#rewind-dialog');
	await expect(dialog).toContainText('从对话里去掉');
	await dialog.getByRole('button', { name: '回到这里' }).click();
	await expect(pane(page).locator('.ai-rewind-preview')).toContainText('撤销回退');
	await expect(failed.last()).toBeVisible();
	await expect(input(page)).toHaveText('读敏感文件');
	// Taken again after it.
	await input(page).fill('');
	await tell(page, '你好');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
	await expect(failed).toHaveCount(0);
});

test('the model tried again: one line while it is tried, its reason on hover; gone once it answers', async ({ page }) => {
	await openAi(page);
	const notices = pane(page).locator('.ai-notice');
	await tell(page, '模型一直没回应');
	await expect(notices).toHaveCount(1);
	await expect(notices).toHaveText(/^模型没回应，\d 秒后再试（第 \d\/3 次）$/u);
	await expect(notices).toHaveAttribute('title', /server_error/u);
	// Given up: one card, that said at its head, why (red) under it; no tries left in the conversation.
	const failed = pane(page).locator('.ai-failed');
	await expect(failed.locator('.ai-failed-title')).toHaveText('试了 3 次，模型还是没回应');
	await expect(failed.locator('.ai-error')).toHaveText(/\S/u);
	await expect(notices).toHaveCount(0);
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');

	await tell(page, '模型没回应');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('这次回应了。');
	await expect(notices).toHaveCount(0);
	// Not the last thing any more: what went wrong kept, the ways on gone.
	await expect(failed.locator('.ai-failed-title')).toHaveText('试了 3 次，模型还是没回应');
	await expect(failed.getByRole('button')).toHaveCount(0);
});

test('keys: Shift+Tab how hard it thinks, ⌘/ the model picker, Esc stops it; 继续 goes on where it was stopped, 换个模型重试 by the model chosen', async ({ page }) => {
	await openAi(page);
	const effort = pane(page).locator('.ai-effort');
	await expect(effort).toHaveAttribute('aria-label', '思考：中');
	await input(page).press('Shift+Tab');
	await expect(effort).toHaveAttribute('aria-label', '思考：高');
	await expect(page.locator('.retainnote-toast')).toContainText('思考强度：高');
	await input(page).press('Shift+Tab');
	await expect(effort).toHaveAttribute('aria-label', '思考：低');
	await expect(input(page)).toBeFocused();

	// ⌘/: the picker, its search taking what is typed.
	await input(page).press('ControlOrMeta+/');
	await expect(picker(page)).toBeVisible();
	await page.keyboard.type('Large');
	await page.keyboard.press('Enter');
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Large');

	// Esc while it works: stopped; 继续 goes on, nothing said again.
	await tell(page, '慢慢来');
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
	await input(page).press('Escape');
	const stop = pane(page).locator('.ai-stop');
	await expect(stop).toContainText('已停止');
	await stop.getByRole('button', { name: '继续' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('接着做完了');
	await expect(stop).toHaveCount(0);
	await expect(pane(page).locator('.ai-user .ai-bubble')).toHaveText(['慢慢来']);

	// 换个模型重试: the picker says what for; the model chosen, then gone on with by it.
	await tell(page, '出错');
	await pane(page).locator('.ai-failed').getByRole('button', { name: '换个模型重试' }).click();
	await expect(picker(page).locator('.ai-picker-purpose')).toContainText('换个模型重试');
	await pick(page, 'Small').click();
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Small');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('接着做完了');
	await expect(pane(page).locator('.ai-failed')).toHaveCount(0);
});

/** A long conversation of before, kept in the tests' chats/ (words, formulas, code, thinking, commands); its id. */
function keptConversation(turns: number): string {
	const items: ConversationItem[] = [];
	for (let turn = 0; turn < turns; turn += 1) {
		items.push({ kind: 'user', id: `u${turn}`, text: `第 ${turn} 个问题`, context: { article: null, selection: null, mentions: [] } });
		items.push({ kind: 'thought', id: `t${turn}`, text: '先看看要做什么。' });
		items.push({ kind: 'tool', id: `c${turn}`, toolKind: 'execute', title: `cat run-${turn}.out`, status: 'completed', locations: [], content: [{ type: 'content', content: { type: 'text', text: 'line\n'.repeat(20) } }], rawInput: { command: 'cat out' }, output: '', exitCode: 0 });
		items.push({ kind: 'message', id: `m${turn}`, text: `第 ${turn} 个回答：$E = mc^2$。\n\n\`\`\`python\nprint(${turn})\n\`\`\`\n\n${'说明这一步做了什么。'.repeat(8)}` });
	}
	const id = 'chat-20261117-120000';
	const folder = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id);
	mkdirSync(join(folder, 'ai'), { recursive: true });
	writeFileSync(join(folder, 'index.md'), "---\ntitle: '长对话'\npubDate: '2026-11-17'\ndraft: true\n---\n");
	const record: ConversationRecordRead = { id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: '/tmp', slug: null, title: '长对话', named: true, created: '2026-11-17T04:00:00.000Z', updated: '2026-11-17T04:00:00.000Z', service: null, configOptions: [], items };
	writeFileSync(join(folder, 'ai', 'conversation.json'), JSON.stringify(record));
	return id;
}

test('a long conversation: only the rows near the screen on the page, opened at its end, its start there when scrolled to; the right panel’s edge dragged without it all laid out again', async ({ page }) => {
	keptConversation(150);
	await openAi(page);
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /长对话/u }).first().click();
	await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', '150');
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 149 个回答');
	await expect(pane(page).locator('.ai-message').last()).toBeInViewport();
	// 450 rows (said, worked, answered), a few dozen of them on the page.
	expect(await pane(page).locator('.ai-row').count()).toBeLessThan(60);
	// Its start, scrolled to (the wheel, as the author would), and its end again by ↓: once it has settled at its end (the
	// rows near it measured as they are drawn, it goes on putting itself there a moment).
	const transcript = pane(page).locator('.ai-transcript');
	const top = () => transcript.evaluate((node) => node.scrollTop);
	await expect.poll(async () => {
		const before = await top();
		await page.waitForTimeout(300);
		return (await top()) === before;
	}).toBe(true);
	await transcript.hover();
	await expect(async () => {
		await page.mouse.wheel(0, -100_000);
		await expect(pane(page).locator('.ai-user .ai-bubble').first()).toHaveText('第 0 个问题', { timeout: 500 });
	}).toPass();
	await pane(page).locator('.ai-latest').click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('第 149 个回答');
	await expect.poll(() => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(5);

	// Dragged wider: what is in it laid out to the new width.
	const before = (await pane(page).locator('.ai-message').last().boundingBox())!.width;
	const edge = (await page.locator('.side-panel-resizer').boundingBox())!;
	await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
	await page.mouse.down();
	await page.mouse.move(edge.x - 120, edge.y + 200, { steps: 6 });
	await page.mouse.up();
	await expect.poll(async () => (await pane(page).locator('.ai-message').last().boundingBox())!.width).toBeGreaterThan(before + 100);
});

test('scrolled up, away from the end: ↓ back to it, with a dot when something came meanwhile', async ({ page }) => {
	await openAi(page);
	await page.setViewportSize({ width: 1400, height: 600 });
	for (let count = 1; count <= 8; count += 1) {
		await tell(page, '几块');
		// Said and answered (only the rows near the screen are on the page: counted by what was said).
		await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', String(count));
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	}
	const transcript = pane(page).locator('.ai-transcript');
	// Scrolled up by the author (the wheel).
	await transcript.hover();
	await page.mouse.wheel(0, -10_000);
	const latest = pane(page).locator('.ai-latest');
	await expect(latest).toBeVisible();
	await expect(latest).not.toHaveClass(/is-fresh/u);
	await tell(page, '几块');
	await expect(latest).toHaveClass(/is-fresh/u);
	await latest.click();
	await expect(latest).toBeHidden();
	await expect.poll(() => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(5);
});

test.describe('copied from what the AI said', () => {
	// Playwright's WebKit knows no clipboard permissions (the test is skipped there).
	test.use({ permissions: async ({ browserName }, use) => use(browserName === 'webkit' ? [] : ['clipboard-read', 'clipboard-write']) });

	test('code by its button; formulas have none (selecting in them is for quoting), and a click on one copies nothing', async ({ page, browserName }) => {
		test.skip(browserName === 'webkit', 'Playwright’s WebKit grants no clipboard permissions');
		await openAi(page);
		await tell(page, '代码');
		const answer = pane(page).locator('.ai-message').last();
		const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
		await answer.locator('.ai-code').hover();
		await answer.locator('.ai-code .ai-copy').click();
		await expect.poll(clipboard).toBe('print(1)');
		await expect(answer.locator('.ai-math-display .ai-copy, .ai-math .ai-copy')).toHaveCount(0);
		// Clicked where it is drawn (KaTeX's struts can leave its middle to the line around it).
		await answer.locator('.ai-math').click({ force: true });
		await page.waitForTimeout(200);
		expect(await clipboard()).toBe('print(1)');
	});
});

test('words pasted at length are a chip, sent after what is typed and folded under it', async ({ page }) => {
	await openAi(page);
	const log = Array.from({ length: 20 }, (_, at) => `line ${at + 1}`).join('\n');
	await input(page).evaluate((node, words) => {
		const transfer = new DataTransfer();
		transfer.setData('text/plain', words);
		node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
	}, log);
	await expect(input(page)).toHaveText('');
	await expect(pane(page).locator('.ai-paste-chip')).toHaveText(/已粘贴 20 行/u);
	await tell(page, '上下文 看看日志');
	const told = pane(page).locator('.ai-message').last();
	await expect(told).toContainText('上下文 看看日志');
	await expect(told).toContainText('line 20');
	await expect(pane(page).locator('.ai-paste-chip')).toHaveCount(0);
	await expect(pane(page).locator('.ai-user .ai-paste summary')).toHaveText('已粘贴 20 行');
});

test('a conversation of before, opened, is shown at its end', async ({ page }) => {
	await openAi(page);
	await page.setViewportSize({ width: 1400, height: 600 });
	for (let count = 1; count <= 8; count += 1) {
		await tell(page, '代码');
		await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', String(count));
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	}
	await pane(page).getByRole('button', { name: '新对话' }).click();
	await expect(pane(page).locator('.ai-empty')).toBeVisible();
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: /代码/u }).first().click();
	await expect(pane(page).locator('.ai-log')).toHaveAttribute('data-said', '8');
	// Its end on the page, not its start (only the rows near the screen are).
	await expect(pane(page).locator('.ai-message').last()).toBeInViewport();
	await expect(pane(page).locator('.ai-row[data-index="0"]')).toHaveCount(0);
	const transcript = pane(page).locator('.ai-transcript');
	await expect.poll(() => transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(5);
	await expect.poll(() => transcript.evaluate((node) => node.scrollTop)).toBeGreaterThan(100);
});

test('the input is written as articles are: a formula typed is drawn there, and said as written', async ({ page }) => {
	await openAi(page);
	await input(page).click();
	await input(page).pressSequentially('上下文 质能 $E=mc^2$ 是什么');
	await expect(pane(page).locator('.ai-input .katex')).toHaveCount(1);
	await expect(placeholder(page)).toHaveCount(0);
	// Back in it: drawn where it is, its source in a bar under it (as in articles).
	await pane(page).locator('.ai-input .pm-inline-math').click();
	const drawn = pane(page).locator('.ai-input .pm-math-capsule');
	const bar = pane(page).locator('.ai-input .pm-math-bar');
	await expect(drawn).toBeVisible();
	await expect(bar).toBeVisible();
	await expect(bar.locator('.pm-math-bar-source')).toHaveText('$E=mc^2$');
	expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual((await drawn.boundingBox())!.y + (await drawn.boundingBox())!.height);
	// Enter there is the formula's (done with it, as in articles); out of it, it sends.
	await input(page).press('Enter');
	await expect(bar).toHaveCount(0);
	await expect(pane(page).locator('.ai-message')).toHaveCount(0);
	await input(page).press('End');
	await input(page).press('Enter');
	const told = pane(page).locator('.ai-message').last();
	await expect(told).toContainText('上下文 质能 $E=mc^2$ 是什么');
	await expect(input(page)).toHaveText('');
	await expect(placeholder(page)).toBeVisible();
	// What was said: its formula drawn.
	await expect(pane(page).locator('.ai-user .ai-bubble .katex')).toHaveCount(1);
});

test('typing in the input leaves the article no scrollbar along its foot: the article\u2019s caret mark stays where the article is', async ({ page }) => {
	// The caret between bold and plain words: there its mark has a width (the one that made the scroller wider).
	appendToFixture('\n\n**粗体**普通尾巴\n');
	await openAi(page);
	await editor(page).getByText('普通尾巴').click();
	await page.keyboard.press('End');
	for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
	const scroller = page.locator('.editor-scroll');
	const wider = () => scroller.evaluate((node) => node.scrollWidth - node.clientWidth);
	await input(page).click();
	await input(page).pressSequentially('你好 hello @ and some more words to carry the caret along');
	expect(await wider()).toBe(0);
	// Back in the article, its caret is there again.
	await editor(page).getByText('普通尾巴').click();
	await expect(page.locator('#crepe-editor .ProseMirror')).toBeFocused();
	await expect.poll(wider).toBe(0);
});

test('an article named with @ in the input goes whole with ⌫, as a mention, and is a link in what is said', async ({ page }) => {
	writeArticle('other-note', '---\ntitle: 另一篇笔记\npubDate: 2026-10-01\ndraft: true\n---\n\n另一篇的一段。\n');
	try {
		await openAi(page);
		await input(page).click();
		await input(page).pressSequentially('@另一');
		await input(page).press('Enter');
		await expect(input(page).locator('a')).toHaveText('另一篇笔记');
		// The space after it, then it whole.
		await input(page).press('Backspace');
		await input(page).press('Backspace');
		await expect(input(page).locator('a')).toHaveCount(0);
		await expect(input(page)).toHaveText('');
	} finally {
		removeArticle('other-note');
	}
});

test('a formula with its $$ written against it (as answers write it) is drawn, and so is what follows it', async ({ page }) => {
	await openAi(page);
	await tell(page, '积分');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer.locator('.ai-math-display .katex')).toHaveCount(1);
	await expect(answer.locator('.ai-math .katex')).toHaveCount(1);
	await expect(answer.locator('p', { hasText: 'aligned' })).toHaveCount(0);
	await expect(answer.locator('.ai-block').last()).toHaveAttribute('data-markdown', /^验算一下/u);
});

test('what a turn changed listed under it, looked at, undone; gone back to before something said, its files too; another conversation from an answer; conversations searched', async ({ page }) => {
	const blog = process.env.RETAINNOTE_BLOG_DIR as string;
	const searchKey = `turn-${randomUUID().slice(0, 8)}`;
	const filename = `${searchKey}.md`;
	// Named anew each time too: one left in blog/ by a run before (its turn over after it failed), written the same,
	// would be no change.
	const other = `${searchKey}-b.md`;
	const made = (name: string) => join(blog, name);
	await openAi(page);
	await tell(page, `写文件 ${filename}：第一版`);
	const changes = pane(page).locator('.ai-changes');
	await expect(changes).toHaveCount(1);
	await expect(changes.first().locator('.ai-changes-head')).toHaveText(/改了 1 个文件\s*\+1/u);
	// Opened: each file; its change looked at.
	await changes.first().locator('.ai-changes-head').click();
	await changes.first().locator('.ai-change-path', { hasText: filename }).click();
	await expect(changes.first().locator('.ai-diff-line')).toHaveText(['1+第一版']);

	// Changed again, undone: as it was before that turn.
	await tell(page, `写文件 ${filename}：第二版`);
	await expect(changes).toHaveCount(2);
	await expect.poll(() => readFileSync(made(filename), 'utf8')).toBe('第二版\n');
	await changes.nth(1).locator('.ai-changes-head').click();
	await changes.nth(1).getByRole('button', { name: '撤销', exact: true }).click();
	await expect(changes.nth(1).locator('.ai-change-undone')).toHaveText('已撤销');
	await expect(changes.nth(1).locator('.ai-changes-head')).toContainText('撤销了 1 个');
	expect(readFileSync(made(filename), 'utf8')).toBe('第一版\n');

	// Gone back to before the second thing said: it and what came after taken out, the file made since taken away,
	// what was said there back in the input.
	await tell(page, `写文件 ${other}：别的`);
	await expect(changes).toHaveCount(3);
	const said = pane(page).locator('.ai-user');
	await said.nth(1).hover();
	await said.nth(1).getByRole('button', { name: '回到这里，改一改再问' }).click();
	const dialog = page.locator('#rewind-dialog');
	await expect(dialog).toContainText('这句话和它之后的 1 轮都会从对话里去掉');
	await expect(dialog.locator('#rewind-files li')).toHaveText([other]);
	await dialog.getByRole('button', { name: '对话和文件一起退回' }).click();
	await expect(said).toHaveCount(1);
	await expect(changes).toHaveCount(1);
	await expect(input(page)).toHaveText(`写文件 ${filename}：第二版`);
	expect(existsSync(made(other))).toBe(false);
	expect(readFileSync(made(filename), 'utf8')).toBe('第一版\n');
	await input(page).fill('');

	// Another conversation from the first answer: shown, the first left as it was.
	const first = await pane(page).locator('.ai-title').textContent();
	const firstAnswer = pane(page).locator('.ai-answer').first();
	const sourceItem = await firstAnswer.getAttribute('data-item');
	expect(sourceItem).toBeTruthy();
	await firstAnswer.getByRole('button', { name: '从这里另开对话' }).click();
	await expect(pane(page).locator('.ai-title')).toHaveText(`${first}（分支）`);
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await expect(pane(page).locator('.ai-changes')).toHaveCount(1);
	const origin = pane(page).getByRole('button', { name: '查看另开对话的原消息' });
	await expect(origin).toBeVisible();
	await page.reload();
	await expect(origin).toBeVisible();
	await origin.click();
	await expect(pane(page).locator('.ai-title')).toHaveText(first ?? '');
	await expect(pane(page).locator(`.ai-answer[data-item="${sourceItem}"]`)).toHaveClass(/is-flashed/u);
	await expect(origin).toHaveCount(0);

	// Searched by their words (≡ › 搜索对话…): both found, the first opened again.
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: '搜索对话…' }).click();
	await page.locator('#chat-search-input').fill(`${searchKey.toUpperCase()} 第一版`);
	const found = page.locator('#chat-search-results .chat-search-result');
	await expect(found).toHaveCount(2);
	await expect(found.first().locator('mark').first()).toHaveText(new RegExp(`${searchKey}|第一版`, 'u'));
	await found.filter({ hasNotText: '（分支）' }).click();
	await expect(page.locator('#chat-search-dialog')).toHaveCount(0);
	await expect(pane(page).locator('.ai-title')).toHaveText(first ?? '');
	await page.locator('#chat-search-input').waitFor({ state: 'detached' });
	rmSync(made(filename), { force: true });
});

test('问问: words selected in an answer asked of beside the conversation, in a card; asked again there; put into the conversation; nothing said in it meanwhile', async ({ page }) => {
	await openAi(page);
	await tell(page, '几块');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer.locator('.ai-block')).toHaveCount(4);
	await answer.evaluate((node) => {
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		let text = walker.nextNode();
		while (text && !text.textContent!.includes('质量')) text = walker.nextNode();
		const at = text!.textContent!.indexOf('质量');
		const range = document.createRange();
		range.setStart(text!, at);
		range.setEnd(text!, at + 2);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);
		node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	await page.locator('.ai-selection-bar').getByRole('button', { name: '问问' }).click();
	const card = page.locator('.ai-aside');
	await expect(card.locator('.ai-aside-title')).toHaveText('问问「质量」');
	const field = card.locator('textarea');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('解释一下这个');
	await field.press('Enter');
	// Told the whole conversation and the words: answered in the card.
	await expect(card.locator('.ai-aside-answer')).toHaveText('旁支回答：解释一下这个（看到了 1 句作者的话，选中「质量」）');
	await field.fill('再简单点');
	await field.press('Enter');
	await expect(card.locator('.ai-aside-question')).toHaveText(['解释一下这个', '再简单点']);
	await expect(card.locator('.ai-aside-answer').last()).toHaveText('旁支回答：再简单点');
	// Nothing of it said in the conversation.
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await expect(pane(page).locator('.ai-message')).toHaveCount(1);

	// 放进对话: the last of it quoted over the input, to go with what is said next.
	await card.getByRole('button', { name: '放进对话' }).click();
	await expect(pane(page).locator('.ai-quote-row .ai-quote')).toContainText('再简单点');
	await expect(pane(page).locator('.ai-quote-row .ai-quote')).toContainText('旁支回答：再简单点');

	// Moved by its bar, sized from its corner, folded to its bar and opened again.
	const head = card.locator('.ai-aside-head');
	const at = (await card.boundingBox())!;
	const bar = (await head.boundingBox())!;
	await page.mouse.move(bar.x + 60, bar.y + bar.height / 2);
	await page.mouse.down();
	await page.mouse.move(bar.x + 60 - 120, bar.y + bar.height / 2 + 40, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => Math.round((await card.boundingBox())!.x)).toBe(Math.round(at.x - 120));
	const moved = (await card.boundingBox())!;
	await page.mouse.move(moved.x + moved.width - 2, moved.y + moved.height - 2);
	await page.mouse.down();
	await page.mouse.move(moved.x + moved.width + 60, moved.y + moved.height + 30, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(Math.round(moved.width + 62));
	await card.getByRole('button', { name: '收起' }).click();
	await expect(field).toBeHidden();
	await expect(card.locator('.ai-aside-body')).toHaveCount(0);
	await head.dblclick();
	await expect(field).toBeVisible();

	// Esc: closed; what was asked kept under the answer, not in the conversation.
	await field.press('Escape');
	await expect(card).toHaveCount(0);
	const chip = answer.locator('xpath=ancestor::div[contains(@class,"ai-answer")]').locator('.ai-aside-chip');
	await expect(chip).toHaveText('问问「质量」2');
	// Kept after a reload too; opened again, what was asked there, and asked again it knows it.
	await page.reload();
	await expect(pane(page).locator('.ai-aside-chip')).toHaveText('问问「质量」2');
	await pane(page).locator('.ai-aside-chip').click();
	await expect(card.locator('.ai-aside-question')).toHaveText(['解释一下这个', '再简单点']);
	await expect(card.locator('textarea')).toHaveValue('');
	await card.locator('textarea').fill('还有呢');
	await card.locator('textarea').press('Enter');
	await expect(card.locator('.ai-aside-answer').last()).toHaveText('旁支回答：还有呢（看到了 1 句作者的话，选中「质量」，之前问过 2 次）');
	await expect(pane(page).locator('.ai-aside-chip')).toHaveText('问问「质量」3');
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
});

test('让另一个 AI 看看: an answer looked at by a model picked, only reading, in a card; kept under it; told the conversation’s AI with what is said next, once', async ({ page }) => {
	await openAi(page);
	await tell(page, '几块');
	const answer = pane(page).locator('.ai-answer').first();
	await expect(answer.locator('.ai-block')).toHaveCount(4);
	await answer.getByRole('button', { name: '让另一个 AI 看看' }).click();
	// Who looks, picked: the model picker, for this.
	await expect(picker(page).locator('.ai-picker-purpose')).toContainText('选谁来看这条回答');
	await expect(picker(page).locator('.ai-picker-foot')).toBeHidden();
	await pick(page, 'Large').click();
	// Asked at once: in its read-only mode, with the model picked, told the answer.
	const card = page.locator('.ai-aside');
	await expect(card.locator('.ai-aside-title')).toHaveText('Claude · Large 看看这条回答');
	await expect(card.locator('.ai-aside-question')).toHaveText('看看这个回答有没有问题');
	await expect(card.locator('.ai-aside-answer')).toHaveText('复核：看看这个回答有没有问题（plan 模式，large，看了回答）');
	await expect(card.locator('.ai-aside-note')).toHaveText('你下一句话会带给主 AI');
	await expect(card.getByRole('button', { name: '放进对话' })).toHaveCount(0);
	// The conversation as it was: its model, nothing said in it.
	await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Small');
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await card.locator('textarea').press('Escape');
	await expect(card).toHaveCount(0);

	// Kept under the answer: who looked, what it said, not yet told.
	const opinion = answer.locator('.ai-opinion');
	await expect(opinion.locator('.ai-opinion-by')).toHaveText('Claude · Large 看了看');
	await expect(opinion.locator('.ai-opinion-text')).toHaveText('复核：看看这个回答有没有问题（plan 模式，large，看了回答）');
	await expect(opinion.locator('.ai-opinion-told')).toHaveText('你下一句话会带给主 AI');
	// What is said next: told it, once; marked on what was said. Each said once the turn before is over: said while it
	// works, it would be a word in between (插话), which goes without what the RetainNote adds.
	const over = () => expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await over();
	await tell(page, '上下文');
	await expect(pane(page).locator('.ai-message').last()).toContainText('【Claude · Large】看的是你那条开头为');
	await expect(pane(page).locator('.ai-user').last()).toContainText('带上了 Claude · Large 的意见');
	await expect(opinion.locator('.ai-opinion-told')).toHaveText('已告诉主 AI');
	await over();
	await tell(page, '上下文');
	await expect(pane(page).locator('.ai-message')).toHaveCount(3);
	await expect(pane(page).locator('.ai-message').last()).not.toContainText('复核');

	// Kept after a reload; asked more in its card, by the same model, in a session begun again.
	await page.reload();
	await expect(pane(page).locator('.ai-opinion .ai-opinion-told')).toHaveText('已告诉主 AI');
	await pane(page).locator('.ai-opinion').getByRole('button', { name: '接着问' }).click();
	await expect(card.locator('.ai-aside-title')).toHaveText('Claude · Large 看看这条回答');
	await card.locator('textarea').fill('第二条呢');
	await card.locator('textarea').press('Enter');
	await expect(card.locator('.ai-aside-answer').last()).toHaveText('复核：第二条呢（plan 模式，large，看了回答）');
	await expect(pane(page).locator('.ai-opinion').getByRole('button', { name: '接着问（问过 2 次）' })).toBeVisible();
	await expect(pane(page).locator('.ai-opinion .ai-opinion-told')).toHaveText('你下一句话会带给主 AI');
});

test('the input reads Markdown as articles do: bold beside Chinese punctuation is bold there too, not stars', async ({ page }) => {
	await openAi(page);
	// Pasted as Markdown (as text copied from a page or an answer): read as the article and the answer read it.
	await input(page).click();
	await input(page).evaluate((node) => {
		const transfer = new DataTransfer();
		transfer.setData('text/plain', '**公制（mm）**微观');
		node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
	});
	await expect(input(page).locator('strong')).toHaveText('公制（mm）');
	await expect(input(page)).not.toContainText('**');
});

test('↑ in the empty input brings back what was said before, the latest first; ↓ back to what was being written; typed into, it is the author’s', async ({ page }) => {
	await openAi(page);
	// Each once the one before is answered (said while it works, it would be a word in between).
	for (const [at, said] of ['你好 一', '你好 二'].entries()) {
		await tell(page, said);
		await expect(pane(page).locator('.ai-message')).toHaveCount(at + 1);
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	}
	await input(page).click();
	await page.keyboard.press('ArrowUp');
	await expect(input(page)).toHaveText('你好 二');
	await page.keyboard.press('ArrowUp');
	await expect(input(page)).toHaveText('你好 一');
	await page.keyboard.press('ArrowUp');
	await expect(input(page)).toHaveText('你好 一');
	await page.keyboard.press('ArrowDown');
	await expect(input(page)).toHaveText('你好 二');
	await page.keyboard.press('ArrowDown');
	await expect(input(page)).toHaveText('');
	// Something written: ↑ moves in it, nothing brought back over it.
	await page.keyboard.type('写了一半');
	await page.keyboard.press('ArrowUp');
	await expect(input(page)).toHaveText('写了一半');
});

test('a long conversation’s navigator: ticks at the top right, pointed at the list of what was said; a line clicked, the conversation there', async ({ page }) => {
	await openAi(page);
	await expect(pane(page).locator('.ai-rail')).toHaveCount(0);
	// Each once the one before is answered (said while it works, it would be a word in between).
	for (const [at, said] of ['你好 第一句', '你好 第二句', '你好 第三句'].entries()) {
		await tell(page, said);
		await expect(pane(page).locator('.ai-message')).toHaveCount(at + 1);
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	}
	await expect(pane(page).locator('.ai-rail-tick')).toHaveCount(3);
	await pane(page).locator('.ai-rail-ticks').hover();
	const marks = pane(page).locator('.ai-rail-mark');
	await expect(marks).toHaveCount(3);
	await expect(marks.first()).toHaveText('你好 第一句');
	await marks.first().click();
	await expect(pane(page).locator('.ai-user[data-said].is-flashed')).toHaveText(/第一句/u);
});

test('what was asked, in one place at the bottom right: what the author said, the 问问 beside it, what the AI asked them; each gone to', async ({ page }) => {
	await openAi(page);
	const send = pane(page).locator('.ai-send');
	await tell(page, '几块');
	const answer = pane(page).locator('.ai-message').last();
	await expect(answer.locator('.ai-block')).toHaveCount(4);
	await expect(send).toHaveAttribute('aria-label', '发送');
	// A 问问 of a word in the answer, asked and shut.
	await answer.evaluate((node) => {
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		let text = walker.nextNode();
		while (text && !text.textContent!.includes('质量')) text = walker.nextNode();
		const at = text!.textContent!.indexOf('质量');
		const range = document.createRange();
		range.setStart(text!, at);
		range.setEnd(text!, at + 2);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);
		node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	});
	await page.locator('.ai-selection-bar').getByRole('button', { name: '问问' }).click();
	const card = page.locator('.ai-aside');
	await card.locator('textarea').press('Enter');
	await expect(card.locator('.ai-aside-answer')).toHaveCount(1);
	// Its answer over (Esc while it comes stops it, not shuts the card).
	await expect(card.locator('.ai-aside-send')).toHaveAttribute('aria-label', '发送');
	await card.locator('textarea').press('Escape');
	await expect(card).toHaveCount(0);
	// A question the AI asks, answered.
	await tell(page, '问我');
	const question = pane(page).locator('.ai-question');
	await question.getByRole('button', { name: /def2-TZVP/u }).click();
	await question.getByRole('button', { name: '回答' }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 def2-TZVP');
	await expect(send).toHaveAttribute('aria-label', '发送');

	const button = pane(page).getByRole('button', { name: '这段对话里的提问' });
	const list = page.getByRole('dialog', { name: '这段对话里的提问' });
	const tab = (name: RegExp) => list.getByRole('tab', { name });
	await button.click();
	await expect(list.getByRole('tab')).toHaveText(['我问的2', '问问1', 'AI 问我的1']);
	await expect(list.locator('.ai-asked-text')).toHaveText(['几块', '问我']);
	// What was said: gone to, shown a moment.
	await list.locator('.ai-asked-row').first().click();
	await expect(list).toHaveCount(0);
	await expect(pane(page).locator('.ai-user').first()).toHaveClass(/is-flashed/u);

	// A 问问: opened again, what was asked in it there.
	await button.click();
	await tab(/^问问/u).click();
	await expect(list.locator('.ai-asked-text')).toHaveText(['解释一下这个']);
	await expect(list.locator('.ai-asked-detail')).toHaveText(['问的是「质量」']);
	await list.locator('.ai-asked-row').click();
	await expect(card.locator('.ai-aside-question')).toHaveText(['解释一下这个']);
	await card.locator('textarea').press('Escape');

	// What the AI asked, and the answer given: gone to, shown a moment.
	await button.click();
	await tab(/^AI 问我的/u).click();
	await expect(list.locator('.ai-asked-text')).toHaveText(['用哪个基组？']);
	await expect(list.locator('.ai-asked-detail')).toHaveText(['你答：def2-TZVP']);
	await list.locator('.ai-asked-row').click();
	await expect(question).toHaveClass(/is-flashed/u);

	// Esc shuts it; so does a click elsewhere.
	await button.click();
	await expect(list).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(list).toHaveCount(0);
	await button.click();
	await pane(page).locator('.ai-message').first().click();
	await expect(list).toHaveCount(0);
});
