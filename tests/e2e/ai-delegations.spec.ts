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
