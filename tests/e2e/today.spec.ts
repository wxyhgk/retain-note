import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openStudio, resetFixture, slug, writeFixtureFile } from './studio.ts';

// 今天 and the status line (src/studio/today/), shown on main's layout by their temporary mounting (⌘K 「今天」, `?today`;
// the status line at the foot of the middle): calculations, today's brief, papers found and the memory's proposals
// seeded as the Studio keeps them; a conversation of the fake agent (fake-agents/fake-acp.mjs) asking leave, or at work.

const chats = () => `${process.env.STUDIO_BLOG_DIR}-chats`;
const pane = (page: Page) => page.locator('#side-ai');
const dashboard = (page: Page) => page.locator('#today-dashboard');
const section = (page: Page, kind: string) => dashboard(page).locator(`[data-section="${kind}"]`);
const line = (page: Page) => page.locator('#status-line');
const two = (value: number) => String(value).padStart(2, '0');
const day = (date = new Date()) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function clean(): void {
	for (const name of ['briefs', 'found']) rmSync(join(chats(), name), { recursive: true, force: true });
	rmSync(join(chats(), 'memory-dream.json'), { force: true });
}

/** A run of a calculation of the fixture, as job-runs.mjs keeps it (not followed by this server: it stays as written). */
function seedRun(id: string, run: string, record: Record<string, unknown>): void {
	writeFixtureFile(`assets/jobs/${id}/${run}/run.json`, JSON.stringify({ format: 1, id, run, program: 'xtb', host: 'local', hostLabel: '本机', created: ago(30), started: null, finished: null, error: null, ...record }));
}

function seedToday(): void {
	seedRun('ts', '20261123-140000', { title: '过渡态', molecule: 'C6H8', state: 'running', started: ago(25) });
	seedRun('opt', '20261123-090000', { title: '预优化', state: 'done', started: ago(9), finished: ago(5) });
	seedRun('freq', '20261123-100000', { title: '频率', state: 'failed', started: ago(8), finished: ago(4), error: 'SCF 不收敛' });
	mkdirSync(join(chats(), 'briefs'), { recursive: true });
	writeFileSync(join(chats(), 'briefs', `${day()}.md`), `# 简报 ${day()}\n\n**昨天做了什么**\n- 找到了苯加氢的过渡态。\n\n**今天要注意**\n- 组会报告后天交。\n\n**建议**\n先把频率算完。\n`);
	mkdirSync(join(chats(), 'found'), { recursive: true });
	writeFileSync(join(chats(), 'found', `${day()}.md`), `# 可能感兴趣的 ${day()}\n\n1. **[Finding transition states fast](https://arxiv.org/abs/2611.04242v1)**\n   A. Author · ${day()} · arXiv\n   为什么和你有关（过渡态搜索）：讲的就是过渡态搜索\n`);
	writeFileSync(join(chats(), 'memory-dream.json'), JSON.stringify({ lastRun: null, readThrough: null, rejected: [], proposals: [{ id: 'p-today', file: 'MEMORY.md', action: 'add', old: '', new: '- 2026-11-23 苯的项目：过渡态找到了', why: '对话里说找到了', source: 'chat-x', evidence: '找到了', created: Date.now() }] }));
}

async function tell(page: Page, text: string): Promise<void> {
	const input = pane(page).locator('.ai-input .ProseMirror');
	await input.fill(text);
	await input.press('Enter');
}

async function openAi(page: Page): Promise<void> {
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

test.beforeEach(() => {
	resetFixture();
	clean();
});

test.afterAll(() => clean());

test('今天: what waits on the author first, then what runs, what ended today, the brief, papers, proposals, pages; live; each opens where it is', async ({ page }) => {
	seedToday();
	await openStudio(page);
	// The fake agent asks leave to run a command.
	await openAi(page);
	await tell(page, '跑一下');
	await expect(pane(page).locator('.ai-permission')).toBeVisible();

	// ⌘K 「今天」: in place of the editor.
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>今天');
	await page.locator('#quick-find-dialog [cmdk-item]', { hasText: '今天' }).first().click();
	await expect(dashboard(page)).toBeVisible();
	await expect(page.locator('.editor-panel')).toBeHidden();
	await expect(dashboard(page).locator('h1')).toHaveText(/^(夜深了|早上好|中午好|下午好|晚上好)$/u);
	await expect(page.locator('#today-date')).toHaveText(/^\d{1,2}月\d{1,2}日 · 星期[日一二三四五六]$/u);

	// In order, each only as it has something (no tasks today: none).
	await expect(dashboard(page).locator('[data-section]')).toHaveCount(7);
	expect(await dashboard(page).locator('[data-section]').evaluateAll((sections) => sections.map((each) => (each as HTMLElement).dataset.section))).toEqual(['waiting', 'running', 'done', 'brief', 'found', 'memory', 'recent']);
	await expect(section(page, 'waiting').locator('button').filter({ hasText: '等你允许' })).toContainText('echo hi');
	const running = section(page, 'running').locator(`[data-job="${slug}/ts"]`);
	await expect(running).toContainText('过渡态 · C6H8');
	await expect(running).toContainText('《Studio 测试夹具》 · 本机 · 运行中');
	await expect(running).toContainText(/2\d 分钟/u);
	await expect(running.locator('.today-progress')).toHaveCount(1);
	await expect(section(page, 'done').locator(`[data-job="${slug}/opt"]`)).toContainText('预优化');
	await expect(section(page, 'done').locator(`[data-job="${slug}/freq"]`)).toContainText('失败：SCF 不收敛');
	// The brief: its first lines, all of it with 展开, in place.
	const brief = section(page, 'brief');
	await expect(brief).toContainText('找到了苯加氢的过渡态。');
	await expect(brief).not.toContainText('先把频率算完。');
	await brief.getByRole('button', { name: '展开' }).click();
	await expect(brief).toContainText('先把频率算完。');
	await expect(brief.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
	const paper = section(page, 'found').getByRole('link', { name: /Finding transition states fast/u });
	await expect(paper).toHaveAttribute('href', 'https://arxiv.org/abs/2611.04242v1');
	await expect(paper).toHaveAttribute('target', '_blank');
	await expect(section(page, 'memory')).toContainText('1 条建议等你看');
	await expect(section(page, 'recent').locator(`[data-slug="${slug}"]`)).toContainText('Studio 测试夹具');

	// Leave given in the panel: no longer waiting, said here without asking again.
	await pane(page).locator('.ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(section(page, 'waiting')).toHaveCount(0);

	// 记忆整理: 设置 › AI › 记忆 at the proposals.
	await section(page, 'memory').getByRole('button').click();
	await expect(page.locator('#memory-proposals .memory-proposal')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(page.locator('#memory-proposals')).toHaveCount(0);

	// A page written lately: opened, 今天 gone.
	await section(page, 'recent').locator(`[data-slug="${slug}"]`).click();
	await expect(dashboard(page)).toHaveCount(0);
	await expect(page.locator('.editor-panel')).toBeVisible();
});

test('the status line: a calculation running, the AI at work and for how long, then waiting on the author; each opens where it is', async ({ page }) => {
	seedRun('ts', '20261123-140000', { title: '过渡态', molecule: 'C6H8', state: 'running', started: ago(3) });
	seedRun('irc', '20261123-141000', { title: 'IRC', state: 'queued', started: null });
	await openStudio(page);
	await expect(line(page)).toBeVisible();
	expect((await line(page).boundingBox())?.height).toBeLessThanOrEqual(27);

	// Two calculations: how many; hovered, each.
	const jobs = line(page).locator('[data-part="jobs"]');
	await expect(jobs).toContainText('2 个计算在跑');
	await jobs.hover();
	await expect(jobs.locator('[data-part="jobs-list"] button')).toHaveText([/^过渡态 · C6H8《Studio 测试夹具》 · 本机\d+ 分钟$/u, /^IRC《Studio 测试夹具》 · 本机\d+ 分钟$/u]);

	// The AI at work: its conversation, what it does, how long.
	await openAi(page);
	await tell(page, '慢慢来');
	const ai = line(page).locator('[data-part="ai"]');
	await expect(ai).toContainText('sleep 100');
	await expect(ai).not.toHaveAttribute('data-waiting');
	await expect(ai.locator('.today-dot')).toHaveAttribute('data-tone', 'busy');
	await expect(ai).toContainText(/\d+ 秒/u);
	// Clicked: shown in AI 问答.
	await ai.click();
	await expect(page.locator('.studio-shell')).toHaveAttribute('data-view', 'chat');
	await page.locator('#chat-view .ai-send[aria-label="停下"]').click();
	await expect(ai).toHaveCount(0);
	await expect(line(page)).toBeVisible();

	// Asking leave: waiting on the author, said first.
	await tell(page, '跑一下');
	await expect(ai).toHaveAttribute('data-waiting', '');
	await expect(ai).toContainText('等你允许');
	await page.locator('#chat-view .ai-permission').getByRole('button', { name: '拒绝', exact: true }).click();
	// Answered, its turn over: nothing of the AI said.
	await expect(ai).toHaveCount(0);
});
