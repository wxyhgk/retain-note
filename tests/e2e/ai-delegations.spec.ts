import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 子 AI an AI gave work to (delegate_to_agent, delegation-manager.mjs): the Claude stand-in told 「派给 <AI>：<任务>」 (a
// line each) hands each task out by its RetainNote MCP (fake-agents/fake-acp.mjs), and waits. Each task is a step of
// the turn's timeline (activity/delegate-rows.tsx), following it as it goes (at work: the step it is at; waiting for the
// author; done, what it used; failed, what went wrong; stopped), a run of them one group with 全部停止, 重试失败的,
// 并排比较, 让主 AI 汇总; a line once all are over; their conversations under the parent's in the list, each with the way back.

const view = (page: Page) => page.locator('#chat-view');
const input = (page: Page) => view(page).locator('.ai-input .ProseMirror');
const list = (page: Page) => page.locator('#chat-list');
const row = (page: Page, id: string) => list(page).locator(`.chat-row[data-chat="${id}"]`);
const shown = (page: Page) => new URL(page.url()).searchParams.get('chat');
/** A task's step on the timeline, by the words of its task. */
const step = (page: Page, task: string) => view(page).locator('li.ai-delegate').filter({ has: page.locator('.ai-delegate-task', { hasText: task }) });
const group = (page: Page) => view(page).locator('li.ai-delegate-group');

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(list(page)).toBeVisible();
	await expect.poll(() => shown(page)).toMatch(/^chat-/u);
}

/** A new conversation, the stand-in told to hand out each of `tasks` (`<AI>：<任务>`): its id. */
async function handOut(page: Page, tasks: string[]): Promise<string> {
	const was = shown(page);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => shown(page)).not.toBe(was);
	const id = shown(page)!;
	await input(page).fill(tasks.map((task) => `派给 ${task}`).join('\n'));
	await input(page).press('Enter');
	await expect(row(page, id)).toHaveCount(1);
	return id;
}

/** Tasks written into the store as the server would have them (a state the stand-ins cannot reach: a 子 AI that did not start). */
function fabricate(parent: string, turn: string, records: Array<Record<string, unknown>>): void {
	const file = `${process.env.RETAINNOTE_BLOG_DIR}-chats/delegations.json`;
	const state = JSON.parse(readFileSync(file, 'utf8'));
	const at = new Date().toISOString();
	for (const [index, extra] of records.entries()) state.records.push({ id: `made-${index}-${parent}`, parentConversationId: parent, childConversationId: null, agentId: 'claude', agentName: 'Claude', task: '看看甲方案好不好，花点钱', contextRefs: [], depth: 1, status: 'failed', createdAt: at, updatedAt: at, startedAt: null, endedAt: at, idempotencyKey: `made-${index}-${parent}`, result: '', error: '', revision: 1, origin: 'agent', parentItemId: turn, ...extra });
	writeFileSync(file, JSON.stringify(state, null, '\t'));
}
const turnOf = (parent: string): string => JSON.parse(readFileSync(`${process.env.RETAINNOTE_BLOG_DIR}-chats/delegations.json`, 'utf8')).records.find((record: { parentConversationId: string }) => record.parentConversationId === parent).parentItemId;
/** The turn's steps shown (its capsule opened, when it is folded; its group of tasks too, with `group`). */
async function openTurn(page: Page, { group: alsoGroup = false } = {}): Promise<void> {
	const capsule = view(page).locator('.activity-capsule-bar button[aria-expanded]').last();
	if ((await capsule.getAttribute('aria-expanded')) !== 'true') await capsule.click();
	if (!alsoGroup) return;
	const head = group(page).locator('> .activity-row-toggle');
	if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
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

test('an AI’s tasks are steps of its timeline, following each as it goes: the step it is at, done with what it used, stopped; one group; a line once all are over, to them', async ({ page }) => {
	await openChats(page);
	await handOut(page, ['claude：慢慢查一下，一直查到停', 'pi：比较甲乙方案，花点钱']);

	// No card of their own: steps of the turn's timeline, one group 「交给 2 个 AI」, open while one is at work.
	await expect(view(page).locator('.ai-team')).toHaveCount(0);
	await expect(group(page).locator('.activity-verb').first()).toHaveText('交给 2 个 AI');
	const slow = step(page, '慢慢查一下');
	const paid = step(page, '比较甲乙方案');
	await expect(slow).toHaveAttribute('data-task', 'running');
	// At work: its latest step, as the timeline says it (from its own conversation), under its row.
	await expect(slow.locator('.ai-delegate-step')).toContainText('运行 sleep 100');
	await expect(slow.locator('.ai-delegate-time')).toContainText('秒');
	await expect(slow.locator('.ai-delegate-name')).toHaveText('Claude');
	await expect(paid).toHaveAttribute('data-task', 'completed');
	await expect(paid.locator('.ai-delegate-status')).toHaveText('完成');
	await expect(paid.locator('.ai-delegate-facts')).toHaveText('1.5K tokens · $0.420');
	await expect(group(page).locator('.ai-delegate-count')).toHaveText('1 个在跑 · 1 个完成');
	// The stand-in waits for them (get_delegation_status, going on): said by the group, not a row of its own.
	await expect(view(page).locator('[data-step-key^="wait-"]')).toHaveCount(0);
	await expect(view(page).locator('.activity-timeline')).not.toContainText('get_delegation_status');

	// Opened: what was sent to it, and what it said.
	await paid.locator('.activity-row-toggle').click();
	await expect(paid.locator('.ai-delegate-result strong')).toHaveText('甲方案');
	await paid.locator('.ai-delegate-sent summary').click();
	await expect(paid.locator('.ai-delegate-sent pre')).toContainText('比较甲乙方案，花点钱');

	// Stopped: cancelled; all over, the main AI's turn ends, and a line in the conversation, to them.
	await slow.locator('.ai-delegate-stop').click();
	await expect(slow).toHaveAttribute('data-task', 'cancelled');
	await expect(slow.locator('.ai-delegate-status')).toHaveText('已停');
	await expect(slow.locator('.ai-delegate-stop')).toHaveCount(0);
	const notice = view(page).locator('.ai-notice.is-team');
	await expect(notice).toContainText('2 个子 AI 都结束了（1 个做完）');
	// The turn over, folded: 看结果 opens it at them.
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await notice.getByRole('button', { name: '看结果' }).click();
	await expect(group(page)).toBeVisible();

	// As it was after a reload: read back from the server (all over: the group folded, as a run of commands is).
	await page.reload();
	await openTurn(page, { group: true });
	await expect(step(page, '比较甲乙方案')).toHaveAttribute('data-task', 'completed');
	await expect(step(page, '慢慢查一下')).toHaveAttribute('data-task', 'cancelled');
});

test('one waiting for the author is amber on its step, 去批准 opens its conversation (its parent’s line lit in the list), and back', async ({ page }) => {
	await openChats(page);
	const parent = await handOut(page, ['pi：跑一下 echo，看看输出']);
	const asking = step(page, '跑一下 echo');
	await expect(asking).toHaveAttribute('data-task', 'blocked');
	await expect(asking).toHaveAttribute('data-status', 'awaiting');
	await expect(asking.locator('.ai-delegate-now.is-waiting')).toBeVisible();

	// In the list: not on its own; its AI's logo at the end of its parent's line, waiting said by a dot; its parent under 要你处理.
	const team = row(page, parent).locator('.chat-row-team');
	await expect(team).toHaveAttribute('aria-label', '1 个子 AI');
	await expect(team.locator('.chat-team-dot')).toHaveAttribute('data-dot', 'attention');
	await expect(list(page).locator('[data-head="attention"]')).toBeVisible();

	// 去批准: its conversation, where it asks; the way back above it; its parent's line lit in the list.
	await asking.getByRole('button', { name: '去批准' }).click();
	await expect.poll(() => shown(page)).not.toBe(parent);
	const child = shown(page)!;
	await expect(view(page).locator('.ai-delegated-from')).toContainText('委派自');
	await expect(row(page, parent)).toHaveClass(/\bholds-shown\b/u);
	await expect(row(page, child)).toHaveCount(0);
	await view(page).locator('.ai-dock .ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(view(page).locator('.ai-message').last()).toContainText('运行完了');

	// Back: done on its step.
	await view(page).getByRole('button', { name: '回到原对话' }).click();
	await expect.poll(() => shown(page)).toBe(parent);
	await openTurn(page);
	await expect(step(page, '跑一下 echo')).toHaveAttribute('data-task', 'completed');
});

test('all over: from the group, 并排比较 side by side, 让主 AI 汇总 gives it their last words only when asked', async ({ page }) => {
	await openChats(page);
	await handOut(page, ['pi：看看甲方案好不好，花点钱', 'claude：看看乙方案好不好，花点钱']);
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await openTurn(page);
	await expect(group(page)).toHaveAttribute('data-all-done', '');
	await expect(group(page).locator('.ai-delegate-count')).toHaveText('都做完了');

	// Side by side (whole in the middle: columns, no tabs): what each said in the end (an AI's tasks: no main column).
	await group(page).getByRole('button', { name: '并排比较' }).click();
	const compare = view(page).locator('.ai-compare');
	const columns = compare.locator('.ai-compare-column');
	await expect(columns).toHaveCount(2);
	await expect(compare.locator('.ai-compare-tabs')).toBeHidden();
	await expect(columns.nth(0).locator('.ai-compare-text strong')).toHaveText('甲方案');
	await expect(columns.nth(1).locator('.ai-compare-text strong')).toHaveText('乙方案');
	await page.keyboard.press('Escape');
	await expect(compare).toHaveCount(0);

	// 汇总: said to the main AI, with each 子 AI's last words quoted (not their steps).
	await group(page).getByRole('button', { name: '让主 AI 汇总' }).click();
	const asked = view(page).locator('.ai-user').last();
	await expect(asked).toContainText('汇总一下上面这几个 AI 的结论');
	await expect(asked.locator('.ai-user-quote')).toHaveCount(2);
	await expect(asked.locator('.ai-user-quote').first()).toContainText('pi 的结论（任务：看看甲方案好不好，花点钱）');
	await expect(asked.locator('.ai-user-quote').first()).toContainText('甲方案更好');
});

test('in the narrow panel: the steps say less on their line; 并排比较 is one at a time by tabs', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await pane.locator('.ai-input .ProseMirror').fill('派给 pi：看看甲方案好不好，花点钱\n派给 claude：看看乙方案好不好，花点钱');
	await pane.locator('.ai-input .ProseMirror').press('Enter');
	await expect(pane.locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	const capsule = pane.locator('.activity-capsule-bar button[aria-expanded]').last();
	if ((await capsule.getAttribute('aria-expanded')) !== 'true') await capsule.click();
	const steps = pane.locator('li.ai-delegate');
	await expect(steps).toHaveCount(2);
	// What it used, on hover only (its line given to its task).
	await expect(steps.first().locator('.ai-delegate-facts')).toBeHidden();
	await pane.getByRole('button', { name: '并排比较' }).click();
	const compare = pane.locator('.ai-compare');
	await expect(compare.locator('.ai-compare-tab')).toHaveCount(2);
	await expect(compare.locator('.ai-compare-column').nth(0)).toBeVisible();
	await expect(compare.locator('.ai-compare-column').nth(1)).toBeHidden();
	await compare.locator('.ai-compare-tab').nth(1).click();
	await expect(compare.locator('.ai-compare-tab').nth(1)).toHaveAttribute('aria-selected', 'true');
	await expect(compare.locator('.ai-compare-column').nth(0)).toBeHidden();
	await expect(compare.locator('.ai-compare-column').nth(1)).toBeVisible();
	await compare.getByRole('button', { name: '关上比较' }).click();
	await expect(compare).toHaveCount(0);
});

test('at work, a task’s step says the step it is at; done, the files it changed (listed, looked at); 全部停止 stops those still at work', async ({ page }) => {
	const name = `team-${randomUUID().slice(0, 8)}.md`;
	const written = join(process.env.RETAINNOTE_BLOG_DIR as string, name);
	try {
		await openChats(page);
		await handOut(page, ['claude：子任务慢慢算 优化一下结构', `pi：子任务写文件 ${name}：甲方案更好`]);
		const working = step(page, '子任务慢慢算');
		const writer = step(page, '子任务写文件');
		// Its latest step, the timeline's icon and words: the command it runs (its arguments as it gave them).
		await expect(working.locator('.ai-delegate-step')).toContainText('运行 xtb input.xyz --opt --gfn 2');
		await expect(working.locator('.ai-delegate-step [data-glyph="code"]')).toBeVisible();
		// Done: what it changed, at its line's end; opened, the files, each looked at.
		await expect(writer).toHaveAttribute('data-task', 'completed');
		const changed = writer.locator('.ai-delegate-changed');
		await expect(changed).toContainText('改了 1 个文件');
		await expect(changed).toContainText('+2');
		await expect(writer).toContainText('待核对 1 项');
		await writer.locator('.activity-row-toggle').click();
		const check = writer.locator('details', { hasText: '任务输出目录外有文件变化' });
		await check.locator('summary').click();
		await expect(check.locator('pre')).toContainText('笔记 / ' + name);
		await expect(check).toContainText('也可能来自你或其他 AI');
		await expect(writer.locator('.ai-delegate-changes .ai-change-path')).toHaveText(name);
		await writer.locator('.ai-delegate-changes .ai-change-path').click();
		await expect(writer.locator('.ai-delegate-changes .ai-diff-line').first()).toContainText('甲方案更好');
		// 全部停止: only while some are at work.
		const stopAll = group(page).getByRole('button', { name: '全部停止' });
		await expect(group(page).locator('.ai-delegate-count')).toHaveText('1 个在跑 · 1 个完成');
		await stopAll.click();
		await expect(working).toHaveAttribute('data-task', 'cancelled');
		await expect(stopAll).toHaveCount(0);
		await expect(group(page).locator('.ai-delegate-count')).toHaveText('1 个完成 · 1 个已停');
	} finally {
		if (existsSync(written)) rmSync(written);
	}
});

test('a task that failed says what went wrong and what to do, the service\'s words folded, counted on the capsule; 重试 tries it again; one that did not start has 重试 where its conversation would be', async ({ page }) => {
	await openChats(page);
	const parent = await handOut(page, ['pi：子任务报错：Request timed out.']);
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	// Over, folded: the capsule says it failed; opened, the task's step.
	await expect(view(page).locator('.activity-capsule-bar').last()).toContainText('1 次失败');
	await openTurn(page);
	const timedOut = step(page, '子任务报错');
	await expect(timedOut).toHaveAttribute('data-task', 'failed');
	// Its model timed out: amber (it passes), a word at its line's end, what to do under it; not a line of red words.
	await expect(timedOut).toHaveAttribute('data-trouble', 'timeout');
	await expect(timedOut.locator('.ai-delegate-status')).toHaveText('超时');
	await expect(timedOut.locator('.ai-delegate-status')).toHaveAttribute('data-tone', 'wait');
	await expect(timedOut.locator('.ai-team-trouble-title')).toHaveText('模型那边超时了');
	await expect(timedOut.locator('.ai-team-raw')).toHaveCount(0);
	await timedOut.getByRole('button', { name: '原话' }).click();
	await expect(timedOut.locator('.ai-team-raw')).toContainText('Request timed out.');

	// One that never started (no conversation of its own), one whose key is missing: written as the server keeps them
	// (no call of the AI's found for them: at the end of its turn's timeline).
	fabricate(parent, turnOf(parent), [
		{ agentId: 'claude', agentName: 'Claude', error: 'The operation was aborted due to timeout' },
		{ agentId: 'pi', agentName: 'pi', task: '查一下文献，列出三篇', error: 'No API key found for provider deepseek', endedAt: new Date(Date.now() - 1000).toISOString() },
	]);
	await page.reload();
	await openTurn(page);
	await expect(view(page).locator('li.ai-delegate')).toHaveCount(3);
	const notStarted = view(page).locator('li.ai-delegate[data-trouble="no-start"]');
	await expect(notStarted.locator('.ai-team-trouble-title')).toHaveText('没能启动 Claude');
	await expect(notStarted.locator('.ai-delegate-status')).toHaveText('没启动');
	await expect(notStarted.getByRole('button', { name: '打开 Claude 的对话' })).toHaveCount(0);
	const noKey = view(page).locator('li.ai-delegate[data-trouble="no-key"]');
	await expect(noKey.locator('.ai-delegate-status')).toHaveAttribute('data-tone', 'bad');
	await expect(noKey.getByRole('button', { name: '去设置' })).toBeVisible();
	// (Its wait for the first between them is no step: the three one group.)
	await expect(group(page).locator('.ai-delegate-count')).toHaveText('3 个失败');
	await expect(group(page).getByRole('button', { name: '全部重试' })).toBeVisible();

	// 重试: the same task, AI and model again; the step its latest try.
	await notStarted.getByRole('button', { name: '重试', exact: true }).click();
	const again = step(page, '看看甲方案');
	await expect(again.locator('.ai-delegate-tries')).toHaveText('第 2 次');
	await expect(again).toHaveAttribute('data-task', 'completed');
	await expect(view(page).locator('li.ai-delegate')).toHaveCount(3);
	await expect(group(page).locator('.ai-delegate-count')).toHaveText('1 个完成 · 2 个失败');
	await expect(group(page).getByRole('button', { name: '重试失败的' })).toBeVisible();

	// Side by side: the failed one says what went wrong, and can be tried again there.
	await group(page).getByRole('button', { name: '并排比较' }).click();
	const failedColumn = view(page).locator('.ai-compare-column[data-status="failed"]').first();
	await expect(failedColumn.locator('.ai-team-trouble-title')).toBeVisible();
	await expect(failedColumn.getByRole('button', { name: '重试' })).toBeVisible();
});

test('any AI delegates, not only pi: the Claude stand-in hands a task to the pi stand-in by its RetainNote MCP, its call the task’s step, the result comes back', async ({ page }) => {
	await openChats(page);
	await handOut(page, ['pi：比较甲乙方案，花点钱']);
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	await openTurn(page);
	const given = step(page, '比较甲乙方案');
	await expect(given).toHaveCount(1);
	await expect(given).toHaveAttribute('data-task', 'completed');
	// Its call (mcp__retainnote__delegate_to_agent) is the task's step: not a second step of its own; its wait for the
	// result (mcp__retainnote__get_delegation_status) no step at all beside it, nor the tool's name anywhere.
	await expect(view(page).locator('[data-step-key^="delegate-"]')).toHaveCount(1);
	await expect(view(page).locator('[data-step-key^="wait-"]')).toHaveCount(0);
	await expect(view(page).locator('.activity-timeline')).not.toContainText('get_delegation_status');
	await expect(given.locator('.activity-verb')).toHaveText('交给');
	await expect(given.locator('.ai-delegate-facts')).toHaveText('1.5K tokens · $0.420');
	// What it said, back in the Claude stand-in's answer (by get_delegation_status).
	await expect(view(page).locator('.ai-message').last()).toContainText('子 AI 说：结论：');
	await expect(view(page).locator('.ai-message').last()).toContainText('甲方案');
	await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
});

test('a 子 AI that may write, done: its output folder (ai/delegations/<id>/) opened in the file view; none written yet, said so; its change looked at beside', async ({ page }) => {
	const name = `out-${randomUUID().slice(0, 8)}.md`;
	const blog = process.env.RETAINNOTE_BLOG_DIR as string;
	let output = '';
	try {
		await openChats(page);
		const parent = await handOut(page, [`pi：子任务写文件 ${name}：乙方案更好`]);
		await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
		await openTurn(page);
		const writer = step(page, '子任务写文件');
		await expect(writer).toHaveAttribute('data-task', 'completed');
		await writer.locator('.activity-row-toggle').click();
		const folder = writer.getByRole('button', { name: '打开 pi 的输出文件夹' });
		const id = (await writer.getAttribute('data-delegation'))!;
		await expect(folder).toHaveAttribute('title', `打开它的输出文件夹（ai/delegations/${id}/）`);
		// Its files are asked of its own conversation (from where it works), not of the one its step is in.
		const child = (await writer.getAttribute('data-file-of'))!;
		expect(child).toBeTruthy();
		expect(child).not.toBe(parent);
		const asked = page.waitForRequest((sent) => sent.url().includes(`/conversations/${encodeURIComponent(child)}/file?`));
		await folder.click();
		await asked;
		const fileView = page.locator('.ai-file-view');
		await expect(fileView.locator('.ai-file-note')).toHaveText('还没写任何文件');
		await page.keyboard.press('Escape');
		// Written there (from where it works: its conversation's folder, the one it was given work from: 4ee4fd75), listed,
		// and a file of it opened.
		const record = join(`${blog}-chats`, child, 'ai', 'conversation.json');
		await expect.poll(() => (existsSync(record) ? (JSON.parse(readFileSync(record, 'utf8')) as { cwd?: string }).cwd ?? '' : '')).not.toBe('');
		const works = (JSON.parse(readFileSync(record, 'utf8')) as { cwd: string }).cwd;
		output = join(works, 'ai');
		mkdirSync(join(works, 'ai', 'delegations', id), { recursive: true });
		writeFileSync(join(works, 'ai', 'delegations', id, 'report.md'), '# 报告\n\n乙方案更好。\n');
		await folder.click();
		await expect(fileView.locator('.ai-file-entry-name')).toHaveText(['report.md']);
		await fileView.locator('.ai-file-entry').click();
		await expect(fileView.locator('.ai-file-code')).toContainText('乙方案更好');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await expect(fileView).toHaveCount(0);
		// What it changed (its own conversation's turn), looked at beside.
		await writer.getByRole('button', { name: `查看 ${name}` }).click();
		await expect(fileView.locator('.ai-diff-line.is-added').first()).toContainText('乙方案更好');
	} finally {
		rmSync(join(blog, name), { force: true });
		if (output) rmSync(output, { recursive: true, force: true });
	}
});
