import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// 设置 › AI › 简报和推荐: 每天简报 and 论文推荐, each turned on, run now against stand-ins on this machine (DeepSeek's
// and arXiv's: the test server asks no other), how it went said, what it kept read in the page.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const CHAT = 'chat-20261122-081500';
const BRIEF = '**昨天做了什么**\n- 找到了苯加氢的过渡态。';

function clean(): void {
	for (const name of ['briefs', 'found', CHAT]) rmSync(join(chats(), name), { recursive: true, force: true });
	for (const name of ['daily-brief.json', 'interest-finder.json']) rmSync(join(chats(), name), { force: true });
}

/** DeepSeek's stand-in (a brief, the topics, a pick) and arXiv's (one paper); what each is asked kept. */
async function standIns() {
	const asked: string[] = [];
	const model = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const { system } = JSON.parse(body) as { system: string };
			asked.push(system);
			const text = system.includes('"picks"') ? JSON.stringify({ picks: [{ n: 1, topic: '过渡态搜索', why: '讲的就是你在做的过渡态搜索' }] }) : system.includes('"topics"') ? JSON.stringify({ topics: [{ name: '过渡态搜索', query: '"transition state"' }, { name: '机器学习势', query: '"machine learning potential"' }], own: [{ name: '溶剂化', query: 'solvation' }] }) : BRIEF;
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' }));
		});
	});
	const queries: string[] = [];
	const published = new Date(Date.now() - 86_400_000).toISOString();
	const arxiv = createServer((request, response) => {
		queries.push(new URL(request.url ?? '/', 'http://x').searchParams.get('search_query') ?? '');
		response.setHeader('content-type', 'application/atom+xml');
		response.end(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2611.04242v1</id><published>${published}</published><title>Finding transition states fast</title><summary>A method.</summary><author><name>A. Author</name></author><link href="http://arxiv.org/abs/2611.04242v1" rel="alternate" type="text/html"/></entry></feed>`);
	});
	await Promise.all([model, arxiv].map((server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))));
	const url = (server: typeof model) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return { model: url(model), arxiv: `${url(arxiv)}/api/query`, asked, queries, close: () => Promise.all([model, arxiv].map((server) => new Promise((resolve) => (server.close(resolve), server.closeAllConnections())))) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test.beforeEach(() => {
	resetFixture();
	clean();
});

test.afterAll(() => clean());

test('简报和推荐: a brief made now from the day’s conversation, read here; papers found now in the directions shown, one taken out', async ({ page }) => {
	mkdirSync(join(chats(), CHAT), { recursive: true });
	writeFileSync(join(chats(), CHAT, 'index.md'), '---\ntitle: "苯的过渡态"\n---\n\n```ask\n帮我找苯加氢的过渡态\n```\n\n找到了。\n');
	const stand = await standIns();
	try {
		await openRetainNote(page);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: stand.model, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		// The test server asks arXiv's stand-in only when the settings name one of this machine.
		const saved = JSON.parse(readFileSync(settingsFile(), 'utf8'));
		writeFileSync(settingsFile(), JSON.stringify({ ...saved, interestFinder: { arxivUrl: stand.arxiv } }));

		await workspaceMenu(page, 'open-settings');
		await page.locator('#settings-dialog nav [data-section="auto"]').click();
		const shown = page.locator('#settings-ai-brief #brief-settings');
		await expect(shown).toBeVisible();

		// 每天简报: on by default; off and on again, kept.
		const briefSwitch = shown.locator('#brief-on [role="switch"]');
		await expect(briefSwitch).toHaveAttribute('aria-checked', 'true');
		// The model it asks, in its ⓘ.
		await shown.locator('#brief-on [data-hint]').hover();
		await expect(page.locator('[data-slot="tooltip-content"]:not([data-state="closed"])')).toContainText('DeepSeek');
		await page.mouse.move(0, 0);
		await briefSwitch.click();
		await expect(briefSwitch).toHaveAttribute('aria-checked', 'false');
		expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).dailyBrief.on).toBe(false);
		await briefSwitch.click();
		await expect(briefSwitch).toHaveAttribute('aria-checked', 'true');
		await expect(shown.locator('#brief-last-run')).toHaveText('还没有生成过。');
		await expect(shown.locator('#brief-latest')).toHaveCount(0);

		await shown.locator('#brief-run').click();
		await expect(shown.locator('#brief-last-run')).toContainText('的简报', { timeout: 15_000 });
		await expect(shown.locator('#brief-last-run')).not.toHaveClass(/is-error/u);
		await shown.locator('#brief-latest').click();
		await expect(shown.locator('#brief-preview')).toContainText('找到了苯加氢的过渡态。');
		expect(stand.asked.filter((system) => system.includes('简报'))).toHaveLength(1);
		const day = readFileSync(join(chats(), 'briefs', `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}.md`), 'utf8');
		expect(day).toContain(BRIEF);

		// 论文推荐: off by default; on, a direction of the author's added, looked for now.
		const foundSwitch = shown.locator('#found-on [role="switch"]');
		await expect(foundSwitch).toHaveAttribute('aria-checked', 'false');
		await foundSwitch.click();
		await expect(foundSwitch).toHaveAttribute('aria-checked', 'true');
		await shown.locator('#found-topic-input').fill('溶剂化');
		await shown.locator('#found-topic-input').press('Enter');
		await expect(shown.locator('.found-topic[data-kind="own"]')).toHaveText(['溶剂化']);

		await shown.locator('#found-run').click();
		await expect(shown.locator('#found-last-run')).toContainText('挑出 1 篇', { timeout: 20_000 });
		expect(stand.queries).toEqual(['all:solvation', 'all:"transition state"', 'all:"machine learning potential"']);
		await expect(shown.locator('.found-topic[data-kind="made"]')).toHaveText(['过渡态搜索', '机器学习势']);
		await shown.locator('#found-latest').click();
		await expect(shown.locator('#found-preview')).toContainText('Finding transition states fast');
		await expect(shown.locator('#found-preview')).toContainText('讲的就是你在做的过渡态搜索');

		// A direction it made, taken out: gone, and put back.
		await shown.locator('.found-topic[data-topic="机器学习势"] button').click();
		await expect(shown.locator('.found-topic[data-kind="made"]')).toHaveText(['过渡态搜索']);
		await shown.locator('#found-topics-restore').click();
		await expect(shown.locator('.found-topic[data-kind="made"]')).toHaveText(['过渡态搜索', '机器学习势']);

		// Again: the paper seen, nothing new.
		await shown.locator('#found-run').click();
		await expect(shown.locator('#found-last-run')).toContainText('没有没看过的新论文', { timeout: 20_000 });
	} finally {
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => {});
		if (existsSync(settingsFile())) {
			const { dailyBrief, interestFinder, ...rest } = JSON.parse(readFileSync(settingsFile(), 'utf8'));
			writeFileSync(settingsFile(), JSON.stringify(rest));
		}
		await stand.close();
	}
});
