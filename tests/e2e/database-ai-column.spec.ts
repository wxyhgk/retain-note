import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, deepSeekStandIn, editor, openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// AI 列 (editor/database/database-ai.tsx, server/articles/ai-columns.mjs): a database's column whose cells the cheap
// model fills from each row (here a stand-in on this machine speaking Anthropic's API, as DeepSeek's does): added and
// told what to fill; 填空白行, 全部重新生成 (asked first), a cell typed over by hand, a row that fails, 自动更新, and no
// model at all (去填 key). The values kept in the rows' pages as a text column's.

const DB = 'db-ai';
const ROWS = ['db-ai-a', 'db-ai-b', 'db-ai-c', DB];
const page = (folder: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, folder, 'index.md'), 'utf8');
const row = (slug: string, title: string, props = '') =>
	writeArticle(slug, `---\ntitle: ${title}\npubDate: 2026-10-01\ndraft: true\nparent: ${DB}\n${props ? `props: ${props}\n` : ''}---\n\n这一篇的正文。\n`);
/** The database (a 年份 column), shown at the end of the fixture, with three papers. */
function papers(): void {
	writeArticle(DB, `---\ntitle: 文献\npubDate: 2026-10-01\ndraft: true\ntype: database\nparent: retainnote-fixture\n---\n\n\`\`\`database\n${JSON.stringify({ columns: [{ name: '年份', type: 'number' }] }, null, 2)}\n\`\`\`\n`);
	appendToFixture(`\n\`\`\`database\n{"source":"${DB}"}\n\`\`\`\n`);
	row('db-ai-a', '水的结构', '{ "年份": 2024 }');
	row('db-ai-b', '冰的相变');
	row('db-ai-c', '坏掉的一篇');
}

/** Where the pictures go: AI_COLUMN_SHOTS when given (to look at them), else the test's own output. */
const shot = (name: string) => (process.env.AI_COLUMN_SHOTS ? join(process.env.AI_COLUMN_SHOTS, name) : test.info().outputPath(name));

/**
 * The stand-in model: 「结论：<title>（<年份>）」 for a row, after `delay` ms; a row whose title has 坏 refused (500). What
 * it was asked for the AI column: `asked` (the row's lines).
 */
async function fakeModel(delay = 0) {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = String(parsed.messages?.[0]?.content ?? '');
			// The RetainNote's other small jobs (the AI panel's welcome…) ask it too: nothing for them.
			if (!content.includes('这一列（')) {
				response.setHeader('content-type', 'application/json');
				response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: '{}' }], stop_reason: 'end_turn' }));
				return;
			}
			asked.push(content);
			const title = /^标题：(.*)$/mu.exec(content)?.[1] ?? '';
			const year = /^年份：(.*)$/mu.exec(content)?.[1] ?? '';
			setTimeout(() => {
				response.setHeader('content-type', 'application/json');
				if (title.includes('坏')) {
					response.statusCode = 500;
					response.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'server busy' } }));
					return;
				}
				const answer = `结论：${title}${year && year !== '（空）' ? `（${year}）` : ''}`;
				response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: answer }], stop_reason: 'end_turn' }));
			}, delay);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const block = (p: Page) => editor(p).locator('.database-block');
const cell = (p: Page, slug: string, column: string) => block(p).locator(`[data-row="${slug}"] > [data-column="${column}"]`);
const aiCell = (p: Page, slug: string) => cell(p, slug, '结论').locator('.db-ai-cell');

const openMenu = async (p: Page) => {
	await block(p).locator('[data-column-head="结论"]').click();
	await expect(p.locator('[data-database-ai-settings]')).toBeVisible();
};

/** The column 结论 added (an AI one), its instruction typed in its menu; the menu left open. */
async function addAiColumn(p: Page, prompt: string): Promise<void> {
	await block(p).locator('[data-database-add-column]').click();
	await p.locator('[data-database-column-type="ai"]').click();
	const name = p.locator('[data-database-column-name]');
	await expect(name).toBeFocused();
	await name.fill('结论');
	await p.keyboard.press('Enter');
	await openMenu(p);
	await p.locator('[data-database-ai-prompt]').fill(prompt);
	await p.locator('[data-database-ai-prompt]').blur();
}

test.beforeEach(() => resetFixture());
test.afterEach(() => {
	deepSeekStandIn(false);
	for (const folder of readdirSync(process.env.RETAINNOTE_BLOG_DIR!)) if (ROWS.includes(folder) || folder.startsWith('note-')) removeArticle(folder);
});

test('an AI column: told what to fill; 填空白行 fills the empty cells one by one (a failure says why); typed over by hand, kept; 全部重新生成 asks first', async ({ page: p }) => {
	const model = await fakeModel(700);
	try {
		papers();
		deepSeekStandIn(model.url);
		await openRetainNote(p);
		await expect(block(p).locator('.database-row')).toHaveCount(3);
		await addAiColumn(p, '用一句话总结这篇文献的结论');
		// What is sent, and how much of the text, said where it is typed; the model there is.
		await expect(p.locator('[data-database-ai-settings]')).toContainText('正文只读前 4000 字');
		await expect(p.locator('[data-database-ai-model="ready"]')).toContainText('DeepSeek');
		await p.screenshot({ path: shot('ai-column-menu.png') });
		await p.locator('[data-database-ai-fill="empty"]').click();
		await expect(p.locator('.retainnote-toast')).toContainText('开始填 3 行');
		// Being filled: a turning mark over each cell asked.
		await expect(block(p).locator('.db-ai-cell.is-ai-busy').first()).toBeVisible();
		await p.screenshot({ path: shot('ai-column-filling.png') });
		await expect(aiCell(p, 'db-ai-a')).toHaveText('结论：水的结构（2024）');
		await expect(aiCell(p, 'db-ai-b')).toHaveText('结论：冰的相变');
		await expect(aiCell(p, 'db-ai-c')).toHaveAttribute('data-ai-state', 'error');
		await expect(aiCell(p, 'db-ai-c')).toContainText('DeepSeek 500');
		await p.screenshot({ path: shot('ai-column-filled.png') });
		// Kept as a text column keeps its words, in each row's page; the instruction in the database's.
		expect(page('db-ai-a')).toMatch(/^props: \{ "年份": 2024, "结论": "结论：水的结构（2024）" \}$/mu);
		expect(page(DB)).toMatch(/"type": "ai",\s+"prompt": "用一句话总结这篇文献的结论"/u);
		// Given the row's title, values and text; one row each.
		expect(model.asked).toHaveLength(3);
		expect(model.asked.find((each) => each.includes('水的结构'))).toMatch(/年份：2024[\s\S]*这一篇的正文[\s\S]*这一列（结论）的要求：用一句话总结这篇文献的结论/u);

		// Typed over by hand: kept, as any cell.
		await aiCell(p, 'db-ai-b').click();
		await p.keyboard.press('ControlOrMeta+a');
		await p.keyboard.type('我自己写的结论');
		await p.keyboard.press('Enter');
		await expect(aiCell(p, 'db-ai-b')).toHaveText('我自己写的结论');
		await expect.poll(() => page('db-ai-b')).toMatch(/"结论": "我自己写的结论"/u);
		// 填空白行 again: only the one that failed is asked.
		await openMenu(p);
		await p.locator('[data-database-ai-fill="empty"]').click();
		await expect(p.locator('.retainnote-toast')).toContainText('开始填 1 行');
		await expect(aiCell(p, 'db-ai-c')).toHaveAttribute('data-ai-state', 'error');
		expect(model.asked).toHaveLength(4);
		expect(page('db-ai-b')).toMatch(/"结论": "我自己写的结论"/u);

		// 全部重新生成: asked first; then every row, the one typed by hand too.
		await openMenu(p);
		await p.locator('[data-database-ai-fill="all"]').click();
		await expect(p.locator('[data-database-ai-confirm]')).toContainText('手改过的也会');
		await p.screenshot({ path: shot('ai-column-regenerate.png') });
		await p.locator('[data-database-ai-confirm-all]').click();
		await expect(aiCell(p, 'db-ai-b')).toHaveText('结论：冰的相变');
		await expect(aiCell(p, 'db-ai-a')).toHaveText('结论：水的结构（2024）');
		await expect(aiCell(p, 'db-ai-c')).toHaveAttribute('data-ai-state', 'error');
		expect(model.asked).toHaveLength(7);
		// One cell's ↻: that row alone.
		await aiCell(p, 'db-ai-a').hover();
		await aiCell(p, 'db-ai-a').locator('[data-database-ai-again]').click();
		await expect.poll(() => model.asked.length).toBe(8);
		await expect(aiCell(p, 'db-ai-a')).toHaveText('结论：水的结构（2024）');
	} finally {
		await model.close();
	}
});

test('自动更新: a row’s other value changed, or a row added, fills its cell again once it stays so; its own write asks nothing more', async ({ page: p }) => {
	const model = await fakeModel();
	try {
		papers();
		deepSeekStandIn(model.url);
		await openRetainNote(p);
		await addAiColumn(p, '一句话');
		await p.locator('[data-database-ai-auto]').click();
		await expect(p.locator('[data-database-ai-auto]')).toHaveAttribute('data-database-ai-auto', 'on');
		await p.keyboard.press('Escape');
		await expect.poll(() => page(DB)).toMatch(/"auto": true/u);
		expect(model.asked).toHaveLength(0);

		// 年份 typed: once it has stayed a few seconds, 结论 again.
		await cell(p, 'db-ai-a', '年份').click();
		await expect(cell(p, 'db-ai-a', '年份').locator('[data-database-input]')).toBeFocused();
		await p.keyboard.press('ControlOrMeta+a');
		await p.keyboard.type('2025');
		await p.keyboard.press('Enter');
		await expect(aiCell(p, 'db-ai-a')).toHaveText('结论：水的结构（2025）', { timeout: 15_000 });
		expect(model.asked).toHaveLength(1);

		// A row added: once its title is typed.
		await block(p).locator('[data-database-add-row]').click();
		await expect(block(p).locator('[data-database-input]')).toBeFocused();
		await p.keyboard.type('新加的一篇');
		await p.keyboard.press('Enter');
		const added = block(p).locator('.database-row', { hasText: '新加的一篇' });
		await expect(added.locator('[data-column="结论"] .db-ai-cell')).toHaveText('结论：新加的一篇', { timeout: 15_000 });
		expect(model.asked).toHaveLength(2);
		await p.screenshot({ path: shot('ai-column-auto.png') });
		// Its own writes were news too: nothing more asked for them.
		await p.waitForTimeout(6000);
		expect(model.asked).toHaveLength(2);
	} finally {
		await model.close();
	}
});

test('no cheap model: the column’s menu says so, and 填空白行 offers 去填 key', async ({ page: p }) => {
	papers();
	deepSeekStandIn(false);
	await openRetainNote(p);
	await addAiColumn(p, '一句话');
	await expect(p.locator('[data-database-ai-model="missing"]')).toContainText('还没有便宜的模型');
	await p.screenshot({ path: shot('ai-column-no-model.png') });
	await p.locator('[data-database-ai-fill="empty"]').click();
	const toast = p.locator('.retainnote-toast.is-error');
	await expect(toast).toContainText('便宜的模型');
	await toast.locator('.retainnote-toast-action', { hasText: '去填 key' }).click();
	await expect(p.locator('#cheap-model-settings')).toBeVisible();
	await expect(block(p).locator('.db-ai-cell.is-ai-busy')).toHaveCount(0);
});
