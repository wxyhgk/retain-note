import { mkdirSync, readdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, slug } from './retainnote.ts';

// A turn as it is drawn where it is not plain (2026-12-03, a Codex turn): something said in between (插话), RetainNote
// restarted and the turn gone on with, a thought whose heading came twice, a run of commands whose last one runs. What
// must hold however a turn goes (turnTrouble): a stretch of the timeline something was said after is over (nothing 正在 in
// it, no ring turning at its end); the ring turns only at the end of the stretch being written; no thought says a line
// twice in a row; a run of commands says 「全部通过」 only when every one of them passed and nothing turns in it; the capsule
// counts the whole turn, and its time is all it worked (not only since it was gone on with). Run in Chromium
// (ai-turn-display.spec.ts) and WebKit, the Mac app's (ai-turn-display-webkit.spec.ts). Done, it folds like any turn.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const round = Date.now();
let made: string[] = [];

/** Screenshots for a person to look at (TURN_SHOTS: the folder), named by the browser and the moment. */
async function shot(page: Page, what: string, of?: Locator): Promise<void> {
	const folder = process.env.TURN_SHOTS;
	if (!folder) return;
	mkdirSync(folder, { recursive: true });
	const browser = page.context().browser()?.browserType().name() ?? 'browser';
	await (of ?? page).screenshot({ path: join(folder, `${process.env.TURN_SHOTS_TAG ?? 'after'}-${browser}-${what}.png`) });
}

/**
 * What is wrong with how the turns under `root` are drawn, each said (none: all holds). `going`: the conversation is
 * working.
 */
function turnTrouble(root: Locator, going: boolean): Promise<string[]> {
	return root.evaluate((element, going) => {
		const troubles: string[] = [];
		const text = (node: Element | null) => (node?.textContent ?? '').replace(/\s+/gu, ' ').trim();
		const replies = [...element.querySelectorAll<HTMLElement>('.activity-reply')];
		for (const reply of replies) {
			const over = !going || reply.dataset.stretch === 'over';
			const name = text(reply.querySelector('.activity-capsule')) || text(reply.querySelector('.activity-item')).slice(0, 40);
			if (over) {
				// Over: nothing in it 正在, no light passing (but over the capsule of a turn going on), no ring turning, no
				// thought's window.
				if (reply.querySelector('.activity-timeline .activity-shimmer')) troubles.push(`over, a light passing: ${name}`);
				if (!going && reply.querySelector('.activity-shimmer')) troubles.push(`done, a light passing: ${name}`);
				if (reply.querySelector('[data-marker="working"]')) troubles.push(`over, a ring turning at its end: ${name}`);
				if (reply.querySelector('.ai-thinking')) troubles.push(`over, a thought's window: ${name}`);
				for (const thought of reply.querySelectorAll('.ai-thought .activity-verb')) if (text(thought) !== '思考') troubles.push(`over, a thought says ${text(thought)}`);
			}
			// A ring turning at its end: the last thing on its rail, in the stretch being written.
			const rings = reply.querySelectorAll(':scope > .activity-timeline > [data-marker="working"]');
			if (rings.length > 1) troubles.push(`${rings.length} rings at the end: ${name}`);
		}
		if (going) {
			const rings = element.querySelectorAll('.activity-reply > .activity-timeline > [data-marker="working"]');
			if (rings.length > 1) troubles.push(`${rings.length} turning rings in the conversation`);
		}
		// No thought says a line twice in a row (its window, its body).
		for (const shown of element.querySelectorAll('.ai-thinking, .ai-thought-text')) {
			const lines = (shown.textContent ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
			const said = (shown as HTMLElement).innerText.split('\n').map((line) => line.trim()).filter(Boolean);
			for (const each of [lines, said]) each.forEach((line, at) => at > 0 && line === each[at - 1] && troubles.push(`a thought says twice: ${line}`));
		}
		// A thought's row and its body: its heading said once.
		for (const thought of element.querySelectorAll('.ai-thought')) {
			const title = text(thought.querySelector('.activity-words'));
			const body = text(thought.querySelector('.ai-thought-text'));
			if (title && body === title) troubles.push(`a thought's body says its title again: ${title}`);
		}
		// A run of commands: 「全部通过」 only with every one passed and nothing turning in it.
		for (const group of element.querySelectorAll<HTMLElement>('.activity-item[data-group][data-kind="commands"]')) {
			const said = text(group.querySelector(':scope > .activity-head .activity-figure'));
			const unfinished = group.querySelector('.activity-child[data-status="running"], .activity-child[data-status="pending"], .activity-child[data-status="awaiting"], .activity-child[data-status="cancelled"]');
			const turning = group.querySelector('[data-marker="working"]');
			if (said.includes('全部通过') && (unfinished || turning || group.dataset.status !== 'succeeded')) troubles.push(`全部通过 with ${unfinished ? `a command ${unfinished.getAttribute('data-status')}` : turning ? 'a ring turning' : `its status ${group.dataset.status}`}`);
			if (unfinished?.getAttribute('data-status') === 'running' && !text(group.querySelector('.activity-verb')).startsWith('正在运行')) troubles.push(`a command running, the run says ${text(group.querySelector('.activity-verb'))}`);
		}
		return troubles;
	}, going);
}

/** The capsule's words: 「进行中 5 步 · 12 秒」. */
const capsuleOf = (root: Locator) => root.locator('.activity-capsule').last();

export function turnDisplayTests(): void {
	test.beforeEach(() => {
		resetFixture();
		made = [];
	});
	test.afterEach(() => {
		if (!existsSync(chats())) return;
		for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
	});

	test('a turn interjected in: the stretch above the interjection over, the ring at the end of the one being written; a thought said once; a run of commands 全部通过 only once it is over; the capsule counts the whole turn', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible();
		await input(page).fill('插话中途');
		await input(page).press('Enter');
		// Thinking, its heading come twice: said once in its window.
		const first = pane(page).locator('.ai-thought').first();
		await expect(first.locator('.activity-words')).toHaveText('Waiting for process logs', { timeout: 30_000 });
		await expect(first.locator('.activity-verb')).toHaveText('正在思考');
		await expect.poll(async () => ((await first.locator('.ai-thinking').textContent()) ?? '').match(/Waiting for process logs/gu)?.length ?? 0).toBe(1);
		expect(await turnTrouble(pane(page), true)).toEqual([]);

		// Said in between: what it did before is over.
		await input(page).fill('服务器超时了？不会吧？');
		await input(page).press('Enter');
		await expect(pane(page).locator('.ai-user-context', { hasText: '插话' })).toHaveCount(1);
		await expect(pane(page).locator('.activity-item[data-tool^="mid-ssh-"]').or(pane(page).locator('.activity-child[data-tool^="mid-ssh-"]'))).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
		const stretches = pane(page).locator('.activity-reply');
		await expect(stretches).toHaveCount(2);
		await expect(stretches.first()).toHaveAttribute('data-stretch', 'over');
		await expect(stretches.last()).toHaveAttribute('data-stretch', 'going');
		await expect(first.locator('.activity-verb')).toHaveText('思考');
		await expect(stretches.first().locator('[data-marker="working"]')).toHaveCount(0);
		await expect(stretches.last().locator(':scope > .activity-timeline > [data-marker="working"]')).toHaveCount(1);
		// The run with its ssh still going: running, not 全部通过.
		const run = stretches.last().locator('.activity-item[data-group][data-kind="commands"]');
		await expect(run.locator('.activity-verb').first()).toHaveText('正在运行 3 条命令');
		await expect(run.locator(':scope > .activity-head')).not.toContainText('全部通过');
		// The capsule counts the whole turn: 2 commands before, 3 after.
		await expect(capsuleOf(pane(page))).toContainText('进行中');
		await expect(capsuleOf(pane(page))).toContainText('5 步');
		await shot(page, 'running', pane(page));
		expect(await turnTrouble(pane(page), true)).toEqual([]);

		// The ssh done, the run its last row still (a command may join it): not 全部通过 yet, a ring still turning.
		await input(page).fill('跑完');
		await input(page).press('Enter');
		await expect(run.locator('.activity-child[data-tool^="mid-ssh-"]')).toHaveAttribute('data-status', 'succeeded');
		await expect(run.locator(':scope > .activity-head')).not.toContainText('全部通过');
		expect(await turnTrouble(pane(page), true)).toEqual([]);

		// Stopped: nothing turns, nothing 正在; the run 全部通过; the capsule still counts 5.
		await pane(page).locator('.ai-send').click();
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 30_000 });
		await expect(pane(page).locator('.activity-reply.is-live')).toHaveCount(0);
		// Stopped, it folds like any turn (2026-12-03: one interjected in could not): the capsule, what was said in between
		// under it; opened again by its capsule.
		await expect(pane(page).locator('.activity-reply')).toHaveCount(1);
		await expect(pane(page).locator('.activity-timeline')).toHaveCount(0);
		await expect(pane(page).locator('.ai-user', { hasText: '服务器超时了？不会吧？' })).toBeVisible();
		await capsuleOf(pane(page)).locator('.activity-capsule-label').click();
		await expect(pane(page).locator('.activity-reply')).toHaveCount(2);
		const done = pane(page).locator('.activity-item[data-group][data-kind="commands"]').last();
		await expect(done.locator(':scope > .activity-head')).toContainText('全部通过');
		await expect(capsuleOf(pane(page))).toContainText('5 步');
		await expect(capsuleOf(pane(page))).not.toContainText('进行中');
		await shot(page, 'stopped', pane(page));
		expect(await turnTrouble(pane(page), false)).toEqual([]);
	});

	test('a turn RetainNote restarted in the middle of, gone on with, opened again: its capsule counts every step and all the time it worked; its thoughts said once; nothing turns', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		const id = seedRestarted();
		await page.goto(`/retainnote?${new URLSearchParams({ article: slug, chat: id })}`);
		const view = page.locator('#chat-view');
		await expect(view.locator('.ai-answer').first()).toBeVisible({ timeout: 20_000 });
		const capsule = capsuleOf(view);
		// 6 commands (one failed, one cut off by the restart) over both stretches; 17 minutes before the restart, 35 seconds after.
		await expect(capsule).toContainText('执行过程');
		await expect(capsule).toContainText('6 步');
		await expect(capsule).toContainText('1 次失败');
		await expect(capsule).toContainText('1 次中断');
		await expect(capsule).toContainText('17 分钟 35 秒');
		// Its answer's line says the same time.
		await expect(view.locator('.ai-answer-meta').last()).toContainText('17分35秒');
		// The thought whose heading came twice: its row says it, opened its body does not say it again.
		// Done, it is folded, interjected in or not: the capsule, what was said in between, the answer.
		await expect(view.locator('.activity-reply')).toHaveCount(1);
		await expect(view.locator('.activity-timeline')).toHaveCount(0);
		await expect(view.locator('.ai-user', { hasText: '服务器超时了？不会吧？' })).toBeVisible();
		await expect(view.locator('.ai-answer', { hasText: '连接已经通了' })).toBeVisible();
		await shot(page, 'restarted-folded', view);
		// Opened by its capsule (its words: in the middle of its line now is its red 「1 次失败」, which opens at the failure):
		// both stretches; the foot that folds it at the end of the last only, saying the whole turn.
		await capsule.locator('.activity-capsule-label').click();
		await expect(view.locator('.activity-reply')).toHaveCount(2);
		const foot = view.locator('.activity-foot');
		await expect(foot).toHaveCount(1);
		await expect(view.locator('.activity-reply').last().locator('.activity-foot')).toHaveCount(1);
		await expect(foot).toContainText('6 步');
		await expect(foot).toContainText('17 分钟 35 秒');
		const twice = view.locator('.ai-thought', { hasText: 'Waiting for process logs' });
		await expect(twice.locator('.activity-verb')).toHaveText('思考');
		await expect(twice.locator('.activity-row-toggle')).toHaveCount(0);
		await shot(page, 'restarted', view);
		expect(await turnTrouble(view, false)).toEqual([]);
		// Folded again from the foot of the last stretch: the whole turn, its capsule in view.
		await foot.click();
		await expect(view.locator('.activity-reply')).toHaveCount(1);
		await expect(view.locator('.activity-timeline')).toHaveCount(0);
		await expect(capsule).toBeInViewport();
		await expect(view.locator('.ai-user', { hasText: '服务器超时了？不会吧？' })).toBeVisible();
	});
}

/**
 * A conversation of a turn RetainNote restarted in the middle of (made up, as the real one went): steps and a thought
 * whose heading came twice; the author's interjection; the notice it was gone on with; a thought, words, three
 * commands, the answer. It worked 17 minutes before the restart, 35 seconds after.
 */
function seedRestarted(): string {
	const id = `chat-19990606-000001-${round}`;
	const at = Date.parse('2026-12-03T06:00:00.000Z');
	const after = at + 20 * 60_000;
	const context = { article: null, selection: null, mentions: [] };
	const command = (key: string, line: string, status: string, begun: number, fields: Record<string, unknown> = {}) => ({ kind: 'tool', id: key, title: line, toolKind: 'execute', status, content: [], locations: [], rawInput: { command: line }, output: '', exitCode: null, startedAt: begun, ...(status === 'interrupted' ? {} : { endedAt: begun + 500 }), ...fields });
	const items = [
		{ kind: 'user', id: 'u1', text: '试试看', context, turn: { startedAt: after, endedAt: after + 35_000, ended: 'done', worked: 17 * 60_000, agent: { id: 'codex', name: 'Codex' }, model: { value: 'm', name: 'M' } } },
		command('c1', 'ls logs', 'completed', at + 1000),
		command('c2', 'ssh -o ConnectTimeout=8 compute-node true', 'failed', at + 60_000, { exitCode: 255 }),
		command('c3', 'python3 run.py', 'interrupted', at + 16 * 60_000),
		{ kind: 'thought', id: 't1', text: '\n\n**Waiting for process logs**\n\n**Waiting for process logs**', startedAt: at + 16 * 60_000 + 30_000, endedAt: at + 17 * 60_000 },
		{ kind: 'user', id: 's1', text: '服务器超时了？不会吧？', context, steer: true },
		{ kind: 'notice', id: 'n1', severity: 'info', title: 'RetainNote 重启了，接着做', description: '上一轮做到一半被打断了；已经叮嘱它先确认做过的步骤，不要重复做。' },
		{ kind: 'thought', id: 't2', text: '\n\n**Checking the connection**', startedAt: after + 1000, endedAt: after + 1010 },
		{ kind: 'message', id: 'm1', text: '上次超时的是那条连接，我先复查一遍再接着做。' },
		command('c4', 'date', 'completed', after + 2000),
		command('c5', 'grep -c done logs/run.log', 'completed', after + 2100),
		command('c6', 'ssh -o ConnectTimeout=10 compute-node true', 'completed', after + 2200),
		{ kind: 'message', id: 'm2', text: '连接已经通了，作业还在跑。' },
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '重启后接着做'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'codex', name: 'Codex' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null, title: '重启后接着做', named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	made.push(id);
	return id;
}
