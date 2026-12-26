import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 同时问几个 AI (the author's own, AskAlso.tsx, AlsoTabs.tsx): ticked 也问 in the AI menu at the input's bottom left
// (the conversation's own AI is not among them; how each is paid for; the model each is asked with; 上次), what is said
// next goes to the main AI and to them, only reading. Their answers are tabs in that turn, over its answer, the main
// AI's first: a dot each for how it is, the chosen one's answer under them; 并排 where it is wide; one that failed says
// what went wrong and can be tried again in its tab. Old conversations' (a card then) are drawn so too.

const view = (page: Page) => page.locator('#chat-view');
const list = (page: Page) => page.locator('#chat-list');
const shown = (page: Page) => new URL(page.url()).searchParams.get('chat');
const tabs = (scope: Locator) => scope.locator('.ai-also-tab');
const tab = (scope: Locator, name: string) => scope.locator('.ai-also-tab').filter({ has: scope.page().locator('.ai-also-tab-name', { hasText: new RegExp(`^${name}$`, 'u') }) });
const menu = (page: Page) => page.locator('.ai-agent-menu');

test('individual roles travel only to the chosen read-only child, and a changed retry conflicts', async ({ page, request }) => {
	const scope = await openChats(page);
	await scope.locator('.ai-agent').click();
	await menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' }).click();
	await menu(page).getByRole('textbox', { name: 'pi 的分工' }).fill('只查单位');
	await menu(page).getByRole('menuitemcheckbox', { name: '也问 Codex' }).click();
	await menu(page).getByRole('textbox', { name: 'Codex 的分工' }).fill('只查引用');
	await page.keyboard.press('Escape');
	const sent = page.waitForResponse((res) => res.url().endsWith('/delegations') && res.request().method() === 'POST');
	await say(scope, '你好，比较这两种方案');
	const response = await sent;
	expect(response.status()).toBe(201);
	const { delegations } = await response.json();
	expect(delegations.map((child: { role: string }) => child.role)).toEqual(['只查单位', '只查引用']);
	expect(delegations.every((child: { readOnly: boolean }) => child.readOnly)).toBe(true);
	expect(delegations[0].task).not.toContain('只查引用');
	expect(delegations[1].task).not.toContain('只查单位');
	const data = response.request().postDataJSON();
	data.agents[0].role = '换个分工';
	expect((await request.post(response.url(), { data })).status()).toBe(409);
});

test('a follow-up stays in its read-only child and schedules one handoff', async ({ page, request }) => {
	const scope = await openChats(page);
	await askToo(scope, ['Codex']);
	const sent = page.waitForResponse((res) => res.url().endsWith('/delegations') && res.request().method() === 'POST');
	await say(scope, '比较甲乙方案，花点钱');
	const response = await sent;
	const { delegations: [initial] } = await response.json();
	const task = async (id: string) => (await request.get(response.url() + '/' + id)).json();
	await expect(tab(scope, 'Codex')).toHaveAttribute('data-state', 'done');
	const remote = { headers: { 'x-retainnote-remote': '1' }, data: {} };
	for (const action of ['follow-up', 'handoff']) {
		expect((await request.post(response.url() + '/' + initial.id + '/' + action, remote)).status()).toBe(403);
	}
	await tab(scope, 'Codex').click();
	const controls = scope.locator('[data-coordination="' + initial.id + '"]');
	await controls.getByRole('button', { name: '追问这个 AI' }).click();
	await controls.getByRole('textbox', { name: '追问内容' }).fill('慢慢比较乙方案，花点钱');
	const followed = page.waitForResponse((res) => res.url().endsWith('/follow-up'));
	await controls.getByRole('button', { name: '发送追问' }).click();
	const res = await followed;
	expect(res.ok()).toBe(true);
	const next = await res.json();
	expect(next).toMatchObject({ followUpOf: initial.id, readOnly: true });
	const handoff = page.waitForResponse((r) => r.url().endsWith('/handoff'));
	await controls.getByRole('button', { name: '完成后自动汇总' }).click();
	expect((await handoff).ok()).toBe(true);
	await expect.poll(async () => (await task(next.id)).status).toBe('completed');
	await expect(tab(scope, 'Codex（追问）')).toHaveAttribute('data-state', 'done');
	expect((await task(next.id)).childConversationId).toBe((await task(initial.id)).childConversationId);
	await expect.poll(async () => (await task(initial.id)).handoff).toBe('sent');
	await expect(scope.locator('[data-via="delegation-summary"]')).toHaveText('多 AI 自动汇总');
});

test('a new author message pauses a waiting handoff without interrupting the parent', async ({ page, request }) => {
	const scope = await openChats(page);
	await askToo(scope, ['pi']);
	await say(scope, '比较甲乙方案，花点钱');
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');
	await tab(scope, 'pi').click();
	await scope.getByRole('button', { name: '追问这个 AI' }).click();
	await scope.getByRole('textbox', { name: '追问内容' }).fill('子任务慢慢算');
	const followed = page.waitForResponse((res) => res.url().endsWith('/follow-up'));
	await scope.getByRole('button', { name: '发送追问' }).click();
	const response = await followed;
	const task = await response.json();
	const base = response.url().split('/' + task.followUpOf + '/follow-up')[0]!;
	await expect.poll(async () => (await (await request.get(base + '/' + task.id)).json()).status).toBe('running');
	await scope.getByRole('button', { name: '完成后自动汇总' }).click();
	await expect(scope.getByRole('button', { name: '取消自动汇总' })).toBeVisible();
	await say(scope, '只回答乙方案，花点钱');
	await expect(scope.locator('.ai-message').last()).toContainText('乙方案');
	const state = async () => (await (await request.get(base + '/' + task.followUpOf)).json()).handoff;
	await expect.poll(state).toBe('paused');
	expect((await request.post(base + '/' + task.id + '/cancel', { data: {} })).ok()).toBe(true);
	await expect(tab(scope, 'pi（追问）')).toHaveAttribute('data-state', 'stopped');
	expect(await state()).toBe('paused');
	await expect(scope.locator('[data-via="delegation-summary"]')).toHaveCount(0);
});

async function openChats(page: Page): Promise<Locator> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(list(page)).toBeVisible();
	await expect.poll(() => shown(page)).toMatch(/^chat-/u);
	const was = shown(page);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => shown(page)).not.toBe(was);
	return view(page);
}

async function say(scope: Locator, text: string): Promise<void> {
	await scope.locator('.ai-input .ProseMirror').fill(text);
	await scope.locator('.ai-input .ProseMirror').press('Enter');
	await expect(scope.locator('.ai-send')).toHaveAttribute('aria-label', '发送');
}

/** 也问 ticked for each of `names` in the AI menu, the menu shut. */
async function askToo(scope: Locator, names: string[]): Promise<void> {
	const page = scope.page();
	await scope.locator('.ai-agent').click();
	for (const name of names) await menu(page).getByRole('menuitemcheckbox', { name: `也问 ${name}` }).click();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
}

const store = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats/delegations.json`;
/** Tasks written into the store as the server would have them (one that did not start; one of an old conversation). */
function fabricate(parent: string, turn: string, records: Array<Record<string, unknown>>): void {
	const state = existsSync(store()) ? JSON.parse(readFileSync(store(), 'utf8')) : { version: 2, records: [], events: [], nextEventId: 1 };
	const at = new Date().toISOString();
	for (const [index, extra] of records.entries()) state.records.push({ id: `made-${index}-${parent}`, parentConversationId: parent, childConversationId: null, agentId: 'pi', agentName: 'pi', task: '比较甲乙方案，花点钱', contextRefs: [], depth: 1, status: 'failed', createdAt: at, updatedAt: at, startedAt: null, endedAt: at, idempotencyKey: `made-${index}-${parent}`, result: '', error: 'The operation was aborted due to timeout', revision: 1, origin: 'author', parentItemId: turn, readOnly: true, ...extra });
	writeFileSync(store(), JSON.stringify(state, null, '\t'));
}

let before = new Set<string>();
const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);
test.beforeEach(async ({ request }) => {
	resetFixture();
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
});

test('也问 ticked in the AI menu (the logos stacked, 「Claude + pi」); what is said goes to the main AI and to them, only reading; one turn, tabs over its answer, the main AI’s first; switched between', async ({ page, request }) => {
	const scope = await openChats(page);
	// (Said first: what the others are given as context. The stand-in AI answers 「环境」 at once.)
	await say(scope, '环境 先说一句');
	const picker = scope.locator('.ai-agent');
	await expect(picker).toHaveAttribute('aria-label', 'AI：Claude');
	// No ＋AI of its own any more.
	await expect(scope.locator('.ai-also')).toHaveCount(0);
	await picker.click();
	await expect(menu(page).getByText('也问：只读，只对下一句，最多 3 个')).toBeVisible();
	// The conversation's own AI is chosen, not asked too.
	await expect(menu(page).getByRole('menuitemradio', { name: 'Claude', exact: true })).toHaveAttribute('aria-checked', 'true');
	await expect(menu(page).getByRole('menuitemcheckbox', { name: '也问 Claude' })).toHaveCount(0);
	await menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' }).click();
	await expect(menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' })).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await expect(picker).toHaveClass(/is-also/u);
	await expect(picker.locator('.ai-also-face')).toHaveCount(2);
	await expect(picker.locator('.ai-agent-label')).toHaveText('Claude + pi');
	await expect(picker).toHaveAttribute('aria-label', 'AI：Claude，也问 pi');

	await say(scope, '比较甲乙方案，花点钱');
	// Chosen for that message only.
	await expect(picker).not.toHaveClass(/is-also/u);
	// One turn: its tabs, the main AI's first and chosen; no card at its end, no line that they are done.
	await expect(tabs(scope)).toHaveCount(2);
	await expect(tabs(scope).nth(0)).toHaveAttribute('aria-selected', 'true');
	await expect(tabs(scope).nth(0)).toContainText('Claude');
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');
	await expect(scope.locator('.ai-team')).toHaveCount(0);
	await expect(scope.locator('.ai-notice.is-team')).toHaveCount(0);
	await expect(scope.locator('.ai-message').last()).toContainText('甲方案');
	const answers = await scope.locator('.ai-message').count();
	// 让 Claude 汇总 under the main AI's answer, once one asked too has answered.
	await expect(scope.locator('.ai-also-foot.is-main').getByRole('button', { name: '让 Claude 汇总' })).toBeVisible();

	// pi's tab: its answer drawn as an answer is, the main AI's not drawn meanwhile; what it used.
	await tab(scope, 'pi').click();
	await expect(tab(scope, 'pi')).toHaveAttribute('aria-selected', 'true');
	const answer = scope.locator('.ai-also-answer');
	await expect(answer.locator('.ai-also-text strong')).toHaveText('甲方案');
	await expect(answer.locator('.ai-also-facts')).toContainText('1.5K tokens · $0.420');
	await expect(scope.locator('.ai-message')).toHaveCount(answers - 1);
	await expect(answer.getByRole('button', { name: '接着和它聊' })).toBeVisible();
	await expect(answer.getByRole('button', { name: '让 Claude 汇总' })).toBeVisible();
	// ← back to the main AI's, by the keys.
	await tab(scope, 'pi').press('ArrowLeft');
	await expect(tabs(scope).nth(0)).toHaveAttribute('aria-selected', 'true');
	await expect(scope.locator('.ai-message')).toHaveCount(answers);

	// Only reading, with what was said before it here as context (as the server keeps it).
	const id = shown(page)!;
	const records = ((await (await request.get(`/api/retainnote/conversations/${encodeURIComponent(id)}/delegations`)).json()) as { delegations: Array<{ readOnly: boolean; sent: string; origin: string }> }).delegations;
	expect(records).toHaveLength(1);
	expect(records[0]!.origin).toBe('author');
	expect(records[0]!.readOnly).toBe(true);
	expect(records[0]!.sent).toContain('比较甲乙方案，花点钱');
	expect(records[0]!.sent).toContain('环境 先说一句');
});

test('team review requires an explicit choice, then runs a single read-only child with the selected model', async ({ page, request }) => {
	const scope = await openChats(page);
	await askToo(scope, ['pi']);
	await say(scope, '比较甲乙方案，花点钱');
	await expect(scope.locator('.ai-message')).toContainText('甲方案');
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');
	await scope.locator('.ai-also-side').click();
	const compare = scope.locator('.ai-compare');
	const review = compare.getByRole('button', { name: '交叉复核' });
	await expect(review).toBeDisabled();
	await compare.getByRole('combobox', { name: '选择复核模型' }).selectOption({ label: 'Claude · Large' });
	await expect(review).toBeEnabled();
	const results = async () => (await (await request.get(`/api/retainnote/conversations/${shown(page)}/delegations`)).json()).delegations;
	expect(await results()).toHaveLength(1);
	await review.click();
	await expect(compare.locator('.ai-compare-column')).toHaveCount(3);
	await expect(compare.locator('.ai-compare-column').last()).toHaveAttribute('data-status', 'completed');
	await expect(review).toHaveCount(0);
	const tasks = await results();
	expect(tasks).toHaveLength(2);
	expect(tasks.find((item: { reviewOf?: string[] }) => item.reviewOf)).toMatchObject({ readOnly: true, model: 'large', status: 'completed' });
});

test('并排 in AI 问答 puts them side by side, the main AI’s first', async ({ page }) => {
	const scope = await openChats(page);
	await say(scope, '环境 先说一句');
	await askToo(scope, ['pi']);
	await say(scope, '比较甲乙方案，花点钱');
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');
	await scope.locator('.ai-also-side').click();
	const compare = scope.locator('.ai-compare');
	const columns = compare.locator('.ai-compare-column');
	await expect(columns).toHaveCount(2);
	await expect(compare.locator('.ai-compare-tabs')).toBeHidden();
	await expect(columns.nth(0)).toHaveAttribute('data-status', 'main');
	await expect(columns.nth(0).locator('.ai-compare-text')).toContainText('甲方案');
	await expect(columns.nth(1).locator('.ai-compare-text strong')).toHaveText('甲方案');
	await page.keyboard.press('Escape');
	await expect(compare).toHaveCount(0);

});

test('in the narrow side panel: the tabs only (no 并排), one answer at a time', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await say(pane, '环境 先说一句');
	// The AI menu, opened at the panel's left, whole inside the window (not cut at its right edge).
	await pane.locator('.ai-agent').click();
	const opened = (await menu(page).boundingBox())!;
	const width = page.viewportSize()!.width;
	expect(opened.x).toBeGreaterThanOrEqual(0);
	expect(opened.x + opened.width).toBeLessThanOrEqual(width - 8);
	expect(await menu(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await askToo(pane, ['pi']);
	await expect(pane.locator('.ai-agent-label')).toBeHidden();
	await expect(pane.locator('.ai-agent .ai-also-face')).toHaveCount(2);
	await say(pane, '比较甲乙方案，花点钱');
	await expect(tabs(pane)).toHaveCount(2);
	await expect(tab(pane, 'pi')).toHaveAttribute('data-state', 'done');
	await expect(pane.locator('.ai-also-side')).toBeHidden();
	await tab(pane, 'pi').click();
	await expect(pane.locator('.ai-also-answer .ai-also-text strong')).toHaveText('甲方案');
});

test('a tab that failed: its dot and a word, what went wrong under it (去设置, 原话); 重试 tries it again in its tab', async ({ page }) => {
	const scope = await openChats(page);
	await say(scope, '环境 先说一句');
	await say(scope, '比较甲乙方案，花点钱');
	// Both stand-ins can start now. Keep this case independent of available adapters and earlier tests.
	const id = shown(page)!;
	const turn = await scope.locator('.ai-user').last().getAttribute('data-said');
	fabricate(id, turn!, [{ agentId: 'codex', agentName: 'Codex', errorKind: 'start' }, {}]);
	await page.reload();
	const codex = tab(scope, 'Codex');
	await expect(codex).toHaveAttribute('data-state', 'failed');
	await expect(codex.locator('.ai-also-dot')).toHaveAttribute('data-state', 'failed');
	await expect(codex.locator('.ai-also-tab-state')).toHaveText('没答出来');
	await codex.click();
	const answer = scope.locator('.ai-also-answer');
	await expect(answer).toHaveAttribute('data-trouble', 'no-start');
	await expect(answer.locator('.ai-team-trouble-title')).toHaveText('没能启动 Codex');
	await expect(answer.getByRole('button', { name: '去设置' })).toBeVisible();
	await answer.getByRole('button', { name: '原话' }).click();
	await expect(answer.locator('.ai-team-raw')).toBeVisible();

	// One that did not start, of an AI that starts now: 重试 in its tab, the same question again; the tab kept, done.
	const pi = tab(scope, 'pi');
	await expect(pi).toHaveAttribute('data-state', 'failed');
	await pi.click();
	await expect(scope.locator('.ai-also-answer .ai-team-trouble-title')).toHaveText('没能启动 pi');
	await scope.locator('.ai-also-answer').getByRole('button', { name: '重试', exact: true }).click();
	await expect(pi).toHaveAttribute('data-state', 'done');
	await expect(pi).toHaveAttribute('aria-selected', 'true');
	await expect(scope.locator('.ai-also-answer .ai-also-text strong')).toHaveText('甲方案');
	await expect(tabs(scope)).toHaveCount(3);
});

test('an old conversation’s 「也问了 N 个 AI」 (its tasks as they were kept) is drawn as tabs', async ({ page }) => {
	const scope = await openChats(page);
	await say(scope, '整段 先说一句');
	const id = shown(page)!;
	const turn = await scope.locator('.ai-user').last().getAttribute('data-said');
	const done = new Date().toISOString();
	fabricate(id, turn!, [
		{ status: 'completed', childConversationId: 'chat-old-pi', startedAt: done, error: null, result: '结论：**甲方案**更好。', usage: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, cost: null } },
		{ agentId: 'codex', agentName: 'Codex', modelName: 'GPT-5', status: 'completed', childConversationId: 'chat-old-codex', startedAt: done, error: null, result: '结论：**乙方案**更好。' },
	]);
	await page.reload();
	await expect(tabs(scope)).toHaveCount(3);
	await expect(scope.locator('.ai-team')).toHaveCount(0);
	await expect(tabs(scope).nth(0)).toHaveAttribute('aria-selected', 'true');
	await expect(scope.locator('.ai-message').last()).toContainText('算完了');
	await tab(scope, 'Codex').click();
	await expect(scope.locator('.ai-also-answer .ai-also-text strong')).toHaveText('乙方案');
	await expect(scope.locator('.ai-also-answer .ai-also-facts')).toContainText('GPT-5');
});

test('接着和它聊 goes on in its own conversation; ⋯: its answer quoted in the input, 再问一次 the same AIs again', async ({ page }) => {
	const scope = await openChats(page);
	await say(scope, '环境 先说一句');
	const parent = shown(page)!;
	await askToo(scope, ['pi']);
	await say(scope, '比较甲乙方案，花点钱');
	await tab(scope, 'pi').click();
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');

	// ⋯: quoted in the input, to go on here.
	await scope.locator('.ai-also-more').click();
	await page.getByRole('menuitem', { name: '引用 pi 的回答到输入框' }).click();
	await expect(scope.locator('.ai-quote')).toContainText('pi 的回答');
	await expect(scope.locator('.ai-quote')).toContainText('甲方案');
	await scope.getByRole('button', { name: '不引用这段' }).click();

	// 再问一次: the same words to the main AI and pi, a turn of its own with its tabs.
	await scope.locator('.ai-also-more').click();
	await page.getByRole('menuitem', { name: '再问一次' }).click();
	await expect(scope.locator('.ai-user')).toHaveCount(3);
	await expect(scope.locator('.ai-user').last()).toContainText('比较甲乙方案，花点钱');
	await expect(scope.locator('.ai-also-turn')).toHaveCount(2);
	await expect(scope.locator('.ai-also-turn').last().locator('.ai-also-tab')).toHaveCount(2);

	// 接着和它聊: its own conversation (it has the question and what it said), the way back above it.
	await tab(scope.locator('.ai-also-turn').first(), 'pi').click();
	await scope.locator('.ai-also-answer').getByRole('button', { name: '接着和它聊' }).click();
	await expect.poll(() => shown(page)).not.toBe(parent);
	await expect(scope.locator('.ai-delegated-from')).toContainText('委派自');
	await expect(scope.locator('.ai-message').last()).toContainText('甲方案');
});

test('the AI menu: how each AI is paid for; the model each is asked with (those it was seen to have); 上次 at its foot asks them again; chosen as the conversation’s own, no longer asked too', async ({ page }) => {
	const scope = await openChats(page);
	await say(scope, '环境 先说一句');
	await scope.locator('.ai-agent').click();
	await expect(menu(page).locator('.ai-pick-row[data-agent="pi"] .ai-also-billing')).toHaveText('按量');
	await expect(menu(page).locator('.ai-pick-row[data-agent="codex"] .ai-also-billing')).toHaveText('账号');
	await expect(menu(page).locator('.ai-also-last')).toHaveCount(0);
	await menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' }).click();
	await page.keyboard.press('Escape');
	await say(scope, '环境 第一次');
	await expect(tab(scope, 'pi')).toHaveAttribute('data-state', 'done');

	// Again: 上次 at the foot; pi's models known now (its conversation of before), one chosen at its right.
	await scope.locator('.ai-agent').click();
	await expect(menu(page).locator('.ai-also-last')).toHaveText('上次：pi');
	const model = menu(page).locator('.ai-pick-row[data-agent="pi"] .ai-also-model');
	await expect(model).toHaveText('默认');
	await model.click();
	await page.locator('.ai-also-models').getByRole('menuitemradio', { name: /V4 Pro/iu }).click();
	await expect(menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' })).toHaveAttribute('aria-checked', 'true');
	await expect(model).toContainText(/V4 Pro/iu);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await say(scope, '环境 第二次');
	await expect(scope.locator('.ai-also-turn')).toHaveCount(2);
	const second = scope.locator('.ai-also-turn').last();
	await expect(tab(second, 'pi')).toHaveAttribute('data-state', 'done');
	await tab(second, 'pi').click();
	await expect(second.locator('.ai-also-text')).toContainText('deepseek/deepseek-v4-pro');
	await expect(second.locator('.ai-also-facts')).toContainText(/V4 Pro/iu);

	// 上次: one click, the AIs (and models) of last time chosen again.
	await scope.locator('.ai-agent').click();
	await expect(menu(page).locator('.ai-also-last')).toContainText('上次：pi · ');
	await menu(page).locator('.ai-also-last').click();
	await expect(menu(page).getByRole('menuitemcheckbox', { name: '也问 pi' })).toHaveAttribute('aria-checked', 'true');
	await expect(menu(page).locator('.ai-also-last')).toHaveCount(0);
	// pi chosen as the conversation's own: no longer asked too.
	await menu(page).getByRole('menuitemradio', { name: 'pi', exact: true }).click();
	await expect(scope.locator('.ai-agent')).toHaveAttribute('aria-label', 'AI：pi');
	await expect(scope.locator('.ai-agent')).not.toHaveClass(/is-also/u);
});
