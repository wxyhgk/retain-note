import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 子 AI (多 agent 协作): tasks delegated from a conversation (delegation-manager.mjs), here by the author's own route,
// with the stand-in AIs (fake-agents/fake-acp.mjs). Their card at the end of the turn follows each task as it goes
// (queued, at work, waiting for the author, done, stopped), what it used and what it cost; a line once all are over;
// their conversations under the parent's in the list, folded, each with the way back.

const view = (page: Page) => page.locator('#chat-view');
const input = (page: Page) => view(page).locator('.ai-input .ProseMirror');
const list = (page: Page) => page.locator('#chat-list');
const row = (page: Page, id: string) => list(page).locator(`.chat-row[data-chat="${id}"]`);
const shown = (page: Page) => new URL(page.url()).searchParams.get('chat');
const card = (page: Page) => view(page).locator('.ai-team');
const teamRow = (page: Page, agent: string) => card(page).locator('.ai-team-row').filter({ has: page.locator(`.ai-team-name:text-matches("^${agent}")`) });

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.getByRole('tab', { name: 'AI 问答' }).click();
	await expect(list(page)).toBeVisible();
	await expect.poll(() => shown(page)).toMatch(/^chat-/u);
}

/** A new conversation, `text` said in it and answered: its id. */
async function begin(page: Page, text: string): Promise<string> {
	const was = shown(page);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => shown(page)).not.toBe(was);
	const id = shown(page)!;
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(row(page, id)).toHaveCount(1);
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	return id;
}

async function delegate(request: APIRequestContext, id: string, agents: Array<{ id: string }>, task: string, readOnly = true) {
	const response = await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delegations`, { data: { agents, task, readOnly } });
	expect(response.status()).toBe(201);
	return ((await response.json()) as { delegations: Array<{ id: string }> }).delegations;
}

/** Tasks written into the store as the server would have them (a state the stand-ins cannot reach: a 子 AI that did not start). */
function fabricate(parent: string, turn: string, records: Array<Record<string, unknown>>): void {
	const file = `${process.env.RETAINNOTE_BLOG_DIR}-chats/delegations.json`;
	const state = JSON.parse(readFileSync(file, 'utf8'));
	const at = new Date().toISOString();
	for (const [index, extra] of records.entries()) state.records.push({ id: `made-${index}-${parent}`, parentConversationId: parent, childConversationId: null, agentId: 'claude', agentName: 'Claude', task: '看看甲方案，花点钱', contextRefs: [], depth: 1, status: 'failed', createdAt: at, updatedAt: at, startedAt: null, endedAt: at, idempotencyKey: `made-${index}-${parent}`, result: '', error: '', revision: 1, origin: 'author', parentItemId: turn, readOnly: true, ...extra });
	writeFileSync(file, JSON.stringify(state, null, '\t'));
}
const turnOf = (parent: string): string => JSON.parse(readFileSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats/delegations.json`, 'utf8')).records.find((record: { parentConversationId: string }) => record.parentConversationId === parent).parentItemId;

let before = new Set<string>();
const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);

test.beforeEach(async ({ request }) => {
	resetFixture();
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
});

test('the 子 AI card follows each task as it goes: at work, done with what it used, stopped; a line once all are over', async ({ page, request }) => {
	await openChats(page);
	const parent = await begin(page, '整段 先说一句');
	await delegate(request, parent, [{ id: 'claude' }], '慢慢查一下，一直查到停');
	await delegate(request, parent, [{ id: 'pi' }], '比较甲乙方案，花点钱');

	// At the end of the turn: a row each, as it is now (not a snapshot: done once it is done).
	await expect(card(page).locator('.ai-team-row')).toHaveCount(2);
	const slow = teamRow(page, 'Claude');
	const paid = teamRow(page, 'pi');
	await expect(slow).toHaveAttribute('data-status', 'running');
	// At work: its latest step, as the timeline says it (from its own conversation).
	await expect(slow.locator('.ai-team-step')).toContainText('运行 sleep 100');
	await expect(slow.locator('.ai-team-time')).toContainText('秒');
	await expect(paid).toHaveAttribute('data-status', 'completed');
	await expect(paid.locator('.ai-team-status')).toHaveText('完成');
	await expect(paid.locator('.ai-team-facts')).toHaveText('1.5K tokens · $0.420');
	await expect(card(page).locator('.ai-team-count')).toHaveText('1 个在跑 · 1 个完成');
	await expect(card(page).locator('.ai-team-spent')).toHaveText('1.5K tokens · $0.420');
	// What the turn's 子 AI used besides, with what the turn used.
	await expect(view(page).locator('.ai-answer-team-spent')).toHaveText('子 AI 另花 1.5K tokens · $0.420');

	// Opened: what was sent to it (only reading), and what it said.
	await paid.locator('.ai-team-main').click();
	await expect(paid.locator('.ai-team-result strong')).toHaveText('甲方案');
	await expect(paid.locator('.ai-team-note')).toContainText('只读');
	await paid.locator('.ai-team-sent summary').click();
	await expect(paid.locator('.ai-team-sent pre')).toContainText('比较甲乙方案，花点钱');

	// Stopped: cancelled, and with all over, a line in the conversation, to their card.
	await slow.locator('.ai-team-stop').click();
	await expect(slow).toHaveAttribute('data-status', 'cancelled');
	await expect(slow.locator('.ai-team-status')).toHaveText('已停');
	await expect(slow.locator('.ai-team-stop')).toHaveCount(0);
	await expect(card(page)).toHaveAttribute('data-state', 'over');
	const notice = view(page).locator('.ai-notice.is-team');
	await expect(notice).toContainText('2 个子 AI 都结束了（1 个做完）');
	await expect(notice.getByRole('button', { name: '看结果' })).toBeVisible();

	// As it was after a reload: read back from the server.
	await page.reload();
	await expect(teamRow(page, 'pi')).toHaveAttribute('data-status', 'completed');
	await expect(teamRow(page, 'Claude')).toHaveAttribute('data-status', 'cancelled');
});

test('one waiting for the author is amber on the card, 去批准 opens its conversation (its parent’s line lit in the list), and back', async ({ page, request }) => {
	await openChats(page);
	const parent = await begin(page, '整段 先说一句');
	await delegate(request, parent, [{ id: 'claude' }], '跑一下 echo，看看输出', false);
	const asking = teamRow(page, 'Claude');
	await expect(asking).toHaveAttribute('data-status', 'blocked');
	await expect(asking.getByRole('button', { name: '去批准' })).toBeVisible();
	await expect(card(page)).toHaveAttribute('data-state', 'waiting');

	// In the list: not on its own; its AI's logo at the end of its parent's line, waiting said by a dot; its parent under 要你处理.
	const team = row(page, parent).locator('.chat-row-team');
	await expect(team).toHaveAttribute('aria-label', '1 个子 AI');
	await expect(team.locator('.chat-row-agent')).toHaveCount(1);
	await expect(team.locator('.chat-team-dot')).toHaveAttribute('data-dot', 'attention');
	await expect(list(page).locator('[data-head="attention"]')).toBeVisible();
	await expect(list(page).locator('.chat-row').first()).toHaveAttribute('data-chat', parent);

	// 去批准: its conversation, where it asks; the way back above it; its parent's line lit in the list.
	await asking.getByRole('button', { name: '去批准' }).click();
	await expect.poll(() => shown(page)).not.toBe(parent);
	const child = shown(page)!;
	await expect(view(page).locator('.ai-delegated-from')).toContainText('委派自');
	await expect(row(page, parent)).toHaveClass(/\bholds-shown\b/u);
	await expect(row(page, child)).toHaveCount(0);
	await view(page).locator('.ai-dock .ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(view(page).locator('.ai-message').last()).toContainText('运行完了');

	// Back: done on the card.
	await view(page).getByRole('button', { name: '回到原对话' }).click();
	await expect.poll(() => shown(page)).toBe(parent);
	await expect(teamRow(page, 'Claude')).toHaveAttribute('data-status', 'completed');
});

test('all over, the main AI says nothing by itself: 并排比较 side by side, 让主 AI 汇总 gives it their last words only when asked', async ({ page, request }) => {
	await openChats(page);
	const parent = await begin(page, '整段 先说一句');
	await delegate(request, parent, [{ id: 'pi' }], '看看甲方案，花点钱');
	await delegate(request, parent, [{ id: 'claude' }], '看看乙方案，花点钱');
	await expect(card(page)).toHaveAttribute('data-all-done', '');
	await expect(view(page).locator('.ai-notice.is-team')).toContainText('2 个子 AI 都做完了');
	// Not on its own: nothing more said in the conversation.
	await page.waitForTimeout(800);
	await expect(view(page).locator('.ai-user')).toHaveCount(1);

	// Side by side (whole in the middle: columns, no tabs): the main AI's answer first (the author asked them all), then
	// what each said in the end.
	await card(page).getByRole('button', { name: '并排比较' }).click();
	const compare = view(page).locator('.ai-compare');
	const columns = compare.locator('.ai-compare-column');
	await expect(columns).toHaveCount(3);
	await expect(compare.locator('.ai-compare-tabs')).toBeHidden();
	for (const at of [0, 1, 2]) await expect(columns.nth(at)).toBeVisible();
	await expect(columns.nth(0)).toHaveAttribute('data-status', 'main');
	await expect(columns.nth(0).locator('.ai-compare-text')).toContainText('算完了');
	await expect(columns.nth(1).locator('.ai-compare-text strong')).toHaveText('甲方案');
	await expect(columns.nth(2).locator('.ai-compare-text strong')).toHaveText('乙方案');
	await page.keyboard.press('Escape');
	await expect(compare).toHaveCount(0);

	// 汇总: said to the main AI, with each 子 AI's last words quoted (not their steps).
	await card(page).getByRole('button', { name: '让主 AI 汇总' }).click();
	const asked = view(page).locator('.ai-user').last();
	await expect(asked).toContainText('汇总一下上面这几个 AI 的结论');
	await expect(asked.locator('.ai-user-quote')).toHaveCount(2);
	await expect(asked.locator('.ai-user-quote').first()).toContainText('pi 的结论（任务：看看甲方案，花点钱）');
	await expect(asked.locator('.ai-user-quote').first()).toContainText('甲方案更好');
});

test('in the narrow panel, 并排比较 is one at a time by tabs', async ({ page, request }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await pane.locator('.ai-input .ProseMirror').fill('整段 先说一句');
	await pane.locator('.ai-input .ProseMirror').press('Enter');
	await expect(pane.locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await expect(pane.locator('.ai-message')).toHaveCount(1);
	const id = (await listed(request)).find((each) => !before.has(each))!;
	await delegate(request, id, [{ id: 'pi' }, { id: 'claude' }], '看看甲方案，花点钱');
	await expect(pane.locator('.ai-team')).toHaveAttribute('data-all-done', '');
	await pane.getByRole('button', { name: '并排比较' }).click();
	const compare = pane.locator('.ai-compare');
	await expect(compare.locator('.ai-compare-tab')).toHaveCount(3);
	await expect(compare.locator('.ai-compare-tab').nth(0)).toContainText('主 AI');
	await expect(compare.locator('.ai-compare-column').nth(0)).toBeVisible();
	await expect(compare.locator('.ai-compare-column').nth(1)).toBeHidden();
	await compare.locator('.ai-compare-tab').nth(1).click();
	await expect(compare.locator('.ai-compare-tab').nth(1)).toHaveAttribute('aria-selected', 'true');
	await expect(compare.locator('.ai-compare-column').nth(0)).toBeHidden();
	await expect(compare.locator('.ai-compare-column').nth(1)).toBeVisible();
	await compare.getByRole('button', { name: '关上比较' }).click();
	await expect(compare).toHaveCount(0);
});

test('同时问几个 AI: ＋AI chooses others (their logos stacked), what is said goes to the main AI and to them, only reading; side by side after', async ({ page }) => {
	await openChats(page);
	// (Said first: what the others are given as context. The stand-in AI answers 「环境」 at once.)
	const parent = await begin(page, '环境 先说一句');
	const also = view(page).locator('.ai-composer-top-end .ai-also');
	await expect(also).toHaveAttribute('aria-label', '同时问几个 AI');
	await also.click();
	const menu = page.locator('.ai-also-menu');
	await expect(menu.getByText('同时问（只读，最多 3 个）')).toBeVisible();
	// The conversation's own AI is not among them.
	await expect(menu.getByRole('menuitemcheckbox', { name: /Claude/u })).toHaveCount(0);
	await menu.getByRole('menuitemcheckbox', { name: /^pi/u }).click();
	await expect(menu.getByRole('menuitemcheckbox', { name: /^pi/u })).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await expect(also).toHaveClass(/is-on/u);
	await expect(also.locator('.ai-also-face')).toHaveCount(1);
	await expect(also).toHaveAttribute('aria-label', '也问：pi');

	await input(page).fill('比较甲乙方案，花点钱');
	await input(page).press('Enter');
	// Chosen for that message only.
	await expect(also).not.toHaveClass(/is-on/u);
	const row = teamRow(page, 'pi');
	await expect(row).toHaveAttribute('data-status', 'completed');
	await expect(card(page).locator('.ai-team-title')).toHaveText('也问了 1 个 AI');
	await expect(row.locator('.ai-team-facts')).toHaveText('1.5K tokens · $0.420');
	await row.locator('.ai-team-main').click();
	await expect(row.locator('.ai-team-note')).toContainText('只读');
	await row.locator('.ai-team-sent summary').click();
	await expect(row.locator('.ai-team-sent pre')).toContainText('比较甲乙方案，花点钱');
	// With what was said before it here, as context.
	await expect(row.locator('.ai-team-sent pre')).toContainText('环境 先说一句');
	// The main AI answered it too: side by side, its answer first.
	await expect(view(page).locator('.ai-message').last()).toContainText('甲方案');
	await card(page).getByRole('button', { name: '并排比较' }).click();
	await expect(view(page).locator('.ai-compare-column')).toHaveCount(2);
	await expect(view(page).locator('.ai-compare-column').nth(0)).toHaveAttribute('data-status', 'main');
	expect(shown(page)).toBe(parent);
});

test('at work, a 子 AI says the step it is at; done, the files it changed (listed, looked at); 全部停止 stops those still at work', async ({ page, request }) => {
	const name = `team-${randomUUID().slice(0, 8)}.md`;
	const written = join(process.env.RETAINNOTE_BLOG_DIR as string, name);
	try {
		await openChats(page);
		const parent = await begin(page, '整段 先说一句');
		await delegate(request, parent, [{ id: 'claude' }], '子任务慢慢算 优化一下结构');
		await delegate(request, parent, [{ id: 'pi' }], `子任务写文件 ${name}：甲方案更好`, false);
		const working = teamRow(page, 'Claude');
		const writer = teamRow(page, 'pi');
		// Its latest step, the timeline's icon and words: the command it runs (its arguments as it gave them).
		await expect(working.locator('.ai-team-step')).toContainText('运行 xtb input.xyz --opt --gfn 2');
		await expect(working.locator('.ai-team-step svg')).toHaveCount(1);
		// Done: what it changed, on its line; opened, the files, each looked at.
		await expect(writer).toHaveAttribute('data-status', 'completed');
		const changed = writer.locator('.ai-team-changed');
		await expect(changed).toContainText('改了 1 个文件');
		await expect(changed).toContainText('+2');
		await changed.click();
		await expect(writer.locator('.ai-team-changes .ai-change-path')).toHaveText(name);
		await writer.locator('.ai-team-changes .ai-change-path').click();
		await expect(writer.locator('.ai-team-changes .ai-diff-line').first()).toContainText('甲方案更好');
		// 全部停止: only while some are at work.
		const stopAll = card(page).getByRole('button', { name: '全部停止' });
		await expect(card(page).locator('.ai-team-count')).toHaveText('1 个在跑 · 1 个完成');
		await stopAll.click();
		await expect(working).toHaveAttribute('data-status', 'cancelled');
		await expect(stopAll).toHaveCount(0);
		await expect(card(page).locator('.ai-team-count')).toHaveText('1 个完成 · 1 个已停');
	} finally {
		if (existsSync(written)) rmSync(written);
	}
});

test('a 子 AI that failed says what went wrong and what to do, the service\'s words folded; 重试 tries it again; one that did not start has 重试 where its conversation would be', async ({ page, request }) => {
	await openChats(page);
	const parent = await begin(page, '整段 先说一句');
	await delegate(request, parent, [{ id: 'pi' }], '子任务报错：Request timed out.');
	const timedOut = teamRow(page, 'pi');
	await expect(timedOut).toHaveAttribute('data-status', 'failed');
	// Its model timed out: amber (it passes), a word on the line, what to do under it; not a line of red words.
	await expect(timedOut).toHaveAttribute('data-trouble', 'timeout');
	await expect(timedOut.locator('.ai-team-status')).toHaveText('超时');
	await expect(timedOut.locator('.ai-team-trouble-icon')).toHaveAttribute('data-tone', 'wait');
	await expect(timedOut.locator('.ai-team-trouble-title')).toHaveText('模型那边超时了');
	await expect(timedOut.locator('.ai-team-raw')).toHaveCount(0);
	await timedOut.getByRole('button', { name: '原话' }).click();
	await expect(timedOut.locator('.ai-team-raw')).toContainText('Request timed out.');
	await expect(card(page).locator('.ai-team-count')).toHaveText('1 个失败');
	await expect(card(page).getByRole('button', { name: '全部重试' })).toBeVisible();

	// One that never started (no conversation of its own), one whose key is missing: written as the server keeps them.
	fabricate(parent, turnOf(parent), [
		{ agentId: 'claude', agentName: 'Claude', error: 'The operation was aborted due to timeout' },
		{ agentId: 'pi', agentName: 'pi', task: '查一下文献', error: 'No API key found for provider deepseek', endedAt: new Date(Date.now() - 1000).toISOString() },
	]);
	await page.reload();
	await expect(card(page).locator('.ai-team-row')).toHaveCount(3);
	const notStarted = card(page).locator('.ai-team-row[data-trouble="no-start"]');
	await expect(notStarted.locator('.ai-team-trouble-title')).toHaveText('没能启动 Claude');
	await expect(notStarted.locator('.ai-team-status')).toHaveText('没启动');
	await expect(notStarted.getByRole('button', { name: '打开 Claude 的对话' })).toHaveCount(0);
	await expect(notStarted.getByRole('button', { name: '重试 Claude' })).toBeVisible();
	const noKey = card(page).locator('.ai-team-row[data-trouble="no-key"]');
	await expect(noKey.locator('.ai-team-trouble-icon')).toHaveAttribute('data-tone', 'bad');
	await expect(noKey.getByRole('button', { name: '去设置' })).toBeVisible();
	await expect(card(page).locator('.ai-team-count')).toHaveText('3 个失败');

	// 重试: the same task, AI and model again; the row its latest try.
	await notStarted.getByRole('button', { name: '重试 Claude' }).click();
	const again = teamRow(page, 'Claude');
	await expect(again.locator('.ai-team-tries')).toHaveText('第 2 次');
	await expect(again).toHaveAttribute('data-status', 'completed');
	await expect(card(page).locator('.ai-team-row')).toHaveCount(3);
	await expect(card(page).locator('.ai-team-count')).toHaveText('1 个完成 · 2 个失败');
	await expect(card(page).getByRole('button', { name: '重试失败的' })).toBeVisible();

	// Side by side: the failed one says what went wrong, and can be tried again there.
	await card(page).getByRole('button', { name: '并排比较' }).click();
	const failedColumn = view(page).locator('.ai-compare-column[data-status="failed"]').first();
	await expect(failedColumn.locator('.ai-team-trouble-title')).toHaveText('模型那边超时了');
	await expect(failedColumn.getByRole('button', { name: '重试' })).toBeVisible();
});

test('并排比较: 接着聊 quotes that answer in the input to go on here; 再问一次 asks the same AIs again', async ({ page }) => {
	await openChats(page);
	await begin(page, '环境 先说一句');
	const also = view(page).locator('.ai-composer-top-end .ai-also');
	await also.click();
	await page.locator('.ai-also-menu').getByRole('menuitemcheckbox', { name: /^pi/u }).click();
	await page.keyboard.press('Escape');
	await input(page).fill('比较甲乙方案，花点钱');
	await input(page).press('Enter');
	await expect(card(page)).toHaveAttribute('data-all-done', '');
	await card(page).getByRole('button', { name: '并排比较' }).click();
	const compare = view(page).locator('.ai-compare');
	await compare.locator('.ai-compare-column').nth(1).getByRole('button', { name: '接着聊' }).click();
	await expect(compare).toHaveCount(0);
	await expect(view(page).locator('.ai-quote')).toContainText('pi 的回答');
	await expect(view(page).locator('.ai-quote')).toContainText('甲方案');
	await view(page).getByRole('button', { name: '不引用这段' }).click();

	await card(page).getByRole('button', { name: '并排比较' }).click();
	await compare.getByRole('button', { name: '再问一次' }).click();
	await expect(view(page).locator('.ai-user')).toHaveCount(3);
	await expect(view(page).locator('.ai-user').last()).toContainText('比较甲乙方案，花点钱');
	await expect(view(page).locator('.ai-team')).toHaveCount(2);
	await expect(view(page).locator('.ai-team').last().locator('.ai-team-row')).toHaveCount(1);
	await expect(view(page).locator('.ai-team').last()).toHaveAttribute('data-all-done', '');
});

test('＋AI: how each AI is paid for; each with the model it is asked with (those it was seen to have); 上次 at the top asks them again', async ({ page }) => {
	await openChats(page);
	await begin(page, '环境 先说一句');
	const also = view(page).locator('.ai-composer-top-end .ai-also');
	const menu = page.locator('.ai-also-menu');
	await also.click();
	await expect(menu.locator('.ai-also-row[data-agent="pi"] .ai-also-billing')).toHaveText('按量');
	await expect(menu.locator('.ai-also-row[data-agent="codex"] .ai-also-billing')).toHaveText('账号');
	await expect(menu.locator('.ai-also-last')).toHaveCount(0);
	await menu.getByRole('menuitemcheckbox', { name: /^pi/u }).click();
	await page.keyboard.press('Escape');
	await input(page).fill('环境 第一次');
	await input(page).press('Enter');
	await expect(card(page)).toHaveAttribute('data-all-done', '');

	// Again: 上次 on top; pi's models known now (its conversation of before), one chosen at its right.
	await also.click();
	await expect(menu.locator('.ai-also-last')).toHaveText('上次：pi');
	const model = menu.locator('.ai-also-row[data-agent="pi"] .ai-also-model');
	await expect(model).toHaveText('默认');
	await model.click();
	await page.locator('.ai-also-models').getByRole('menuitemradio', { name: /V4 Pro/iu }).click();
	await expect(menu.getByRole('menuitemcheckbox', { name: /^pi/u })).toHaveAttribute('aria-checked', 'true');
	await expect(model).toContainText(/V4 Pro/iu);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await input(page).fill('环境 第二次');
	await input(page).press('Enter');
	const second = view(page).locator('.ai-team').last();
	await expect(second).toHaveAttribute('data-all-done', '');
	await expect(second.locator('.ai-team-name')).toContainText(/pi · .*V4 Pro/iu);
	await second.locator('.ai-team-main').click();
	await expect(second.locator('.ai-team-result')).toContainText('deepseek/deepseek-v4-pro');

	// 上次: one click, the AIs (and models) of last time chosen again.
	await also.click();
	await expect(menu.locator('.ai-also-last')).toContainText('上次：pi · ');
	await menu.locator('.ai-also-last').click();
	await expect(menu.getByRole('menuitemcheckbox', { name: /^pi/u })).toHaveAttribute('aria-checked', 'true');
	await expect(menu.locator('.ai-also-last')).toHaveCount(0);
});

test('any AI delegates, not only pi: the Claude stand-in hands a task to the pi stand-in by its RetainNote MCP, the card shows it, the result comes back', async ({ page }) => {
	await openChats(page);
	const was = shown(page);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => shown(page)).not.toBe(was);
	await input(page).fill('派给 pi：比较甲乙方案，花点钱');
	await input(page).press('Enter');

	// Its card at the end of the turn, an AI's (not the author's 同时问); the pi stand-in has no key of a paid service here,
	// so it starts at once.
	const row = teamRow(page, 'pi');
	await expect(row).toHaveCount(1);
	await expect(row).toHaveAttribute('data-status', 'completed');
	await expect(card(page).locator('.ai-team-title')).not.toHaveText(/也问了/u);
	await expect(row.locator('.ai-team-facts')).toHaveText('1.5K tokens · $0.420');
	// What it said, back in the Claude stand-in's answer (by get_delegation_status).
	await expect(view(page).locator('.ai-message').last()).toContainText('子 AI 说：结论：');
	await expect(view(page).locator('.ai-message').last()).toContainText('甲方案');
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
});

test('a 子 AI that may write, done: its output folder (ai/delegations/<id>/) opened in the file view; none written yet, said so; its change looked at beside', async ({ page, request }) => {
	const name = `out-${randomUUID().slice(0, 8)}.md`;
	const blog = process.env.RETAINNOTE_BLOG_DIR as string;
	try {
		await openChats(page);
		const parent = await begin(page, '整段 先说一句');
		await delegate(request, parent, [{ id: 'pi' }], `子任务写文件 ${name}：乙方案更好`, false);
		await delegate(request, parent, [{ id: 'claude' }], '子任务 只读看看', true);
		const writer = teamRow(page, 'pi');
		await expect(writer).toHaveAttribute('data-status', 'completed');
		// One that only reads has no folder of its own.
		await expect(teamRow(page, 'Claude').locator('.ai-team-output')).toHaveCount(0);
		const folder = writer.getByRole('button', { name: '打开 pi 的输出文件夹' });
		const id = (await writer.getAttribute('data-delegation'))!;
		await expect(folder).toHaveAttribute('title', `打开它的输出文件夹（ai/delegations/${id}/）`);
		// Its files are asked of its own conversation (from where it works), not of the one its card is in.
		const child = (await writer.getAttribute('data-file-of'))!;
		expect(child).toBeTruthy();
		expect(child).not.toBe(parent);
		const asked = page.waitForRequest((sent) => sent.url().includes(`/conversations/${encodeURIComponent(child)}/file?`));
		await folder.click();
		await asked;
		const fileView = page.locator('.ai-file-view');
		await expect(fileView.locator('.ai-file-note')).toHaveText('还没写任何文件');
		await page.keyboard.press('Escape');
		// Written there: listed, and a file of it opened.
		mkdirSync(join(blog, 'ai', 'delegations', id), { recursive: true });
		writeFileSync(join(blog, 'ai', 'delegations', id, 'report.md'), '# 报告\n\n乙方案更好。\n');
		await folder.click();
		await expect(fileView.locator('.ai-file-entry-name')).toHaveText(['report.md']);
		await fileView.locator('.ai-file-entry').click();
		await expect(fileView.locator('.ai-file-code')).toContainText('乙方案更好');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await expect(fileView).toHaveCount(0);
		// What it changed (its own conversation's turn), looked at beside.
		await writer.locator('.ai-team-changed').click();
		await writer.getByRole('button', { name: `查看 ${name}` }).click();
		await expect(fileView.locator('.ai-diff-line.is-added').first()).toContainText('乙方案更好');
	} finally {
		rmSync(join(blog, name), { force: true });
		rmSync(join(blog, 'ai'), { recursive: true, force: true });
	}
});
