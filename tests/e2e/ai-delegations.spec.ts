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
	await expect(slow.locator('.ai-team-status')).toHaveText('运行中');
	await expect(slow.locator('.ai-team-time')).toContainText('秒');
	await expect(paid).toHaveAttribute('data-status', 'completed');
	await expect(paid.locator('.ai-team-status')).toHaveText('完成');
	await expect(paid.locator('.ai-team-facts')).toHaveText('1.5K tokens · $0.420');
	await expect(card(page).locator('.ai-team-count')).toHaveText('1/2 完成');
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
	await expect(slow.locator('.ai-team-status')).toHaveText('已取消');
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

test('one waiting for the author is amber on the card, 去批准 opens its conversation (under its parent in the list), and back', async ({ page, request }) => {
	await openChats(page);
	const parent = await begin(page, '整段 先说一句');
	await delegate(request, parent, [{ id: 'claude' }], '跑一下 echo，看看输出', false);
	const asking = teamRow(page, 'Claude');
	await expect(asking).toHaveAttribute('data-status', 'blocked');
	await expect(asking.locator('.ai-team-status')).toHaveText('等你处理');
	await expect(card(page)).toHaveAttribute('data-state', 'waiting');

	// In the list: not on its own, under its parent, folded.
	const team = row(page, parent).locator('.chat-team');
	await expect(team.locator('.chat-team-toggle')).toContainText('1 个子 AI');
	await expect(team.locator('.chat-team-toggle')).toHaveAttribute('aria-expanded', 'false');
	await expect(list(page).locator('.chat-team-row')).toHaveCount(0);

	// 去批准: its conversation, where it asks; the way back above it; unfolded under its parent now.
	await asking.getByRole('button', { name: '等你处理 · 去批准' }).click();
	await expect.poll(() => shown(page)).not.toBe(parent);
	const child = shown(page)!;
	await expect(view(page).locator('.ai-delegated-from')).toContainText('委派自');
	await expect(team.locator(`.chat-team-row[data-chat="${child}"]`)).toBeVisible();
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
