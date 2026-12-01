import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 要点: what a conversation of the AI panel came to, in a card at its top, made by a cheap model (here a stand-in
// speaking Anthropic's API, as DeepSeek's does) when the conversation settles, or at once (现在整理). Each line clicked,
// the conversation where it was said.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

/**
 * DeepSeek's stand-in: a 要点 of the conversation (its lines pointing to the numbers it was given), one number in it
 * not as the conversation has it (6-31G**: to be left out); what 记住这条？ asks, nothing.
 */
async function fakeModel() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = String(parsed.messages?.[0]?.content ?? '');
			let answer: object = { candidates: [] };
			if (String(parsed.system).includes('要点')) {
				asked.push(content);
				const ref = (words: string) => [...content.matchAll(/^\[(a\d+)\] AI：(.*)$/gmu)].find((match) => match[2]!.includes(words))?.[1] ?? 'none';
				const first = ref('B3LYP');
				const second = ref('SCF=XQC');
				answer = {
					conclusions: [{ text: '水分子用 B3LYP/6-31G* 优化，Opt=Tight', from: first }, { text: '频率没有虚频，结构是极小点', from: second }],
					numbers: [
						{ text: '优化后能量 -76.408 Hartree', value: '-76.408 Hartree', from: first },
						{ text: '基组 6-31G**', value: '6-31G**', from: first },
						{ text: 'ZPE 0.0213 Hartree', value: '0.0213 Hartree', from: second },
					],
					commands: [{ text: '跑 Gaussian', code: 'g16 < water.gjf > water.log', from: first }],
					pitfalls: [{ problem: 'SCF 不收敛', fix: '加 SCF=XQC', from: second }],
					open: [{ text: '溶剂校正还没做', from: second }],
				};
			}
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

async function say(page: Page, text: string, answer: RegExp): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText(answer);
}

test.beforeEach(() => resetFixture());

test('要点: nothing for a short conversation; 现在整理 makes it; its lines go to where they were said', async ({ page }) => {
	const model = await fakeModel();
	try {
		await openRetainNote(page);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible();

		await say(page, '算一下水分子的结构', /B3LYP\/6-31G\*/u);
		// One turn: nothing said of 要点.
		await expect(pane(page).locator('.ai-digest-hint, .ai-digest')).toHaveCount(0);
		await say(page, '算一下频率', /SCF=XQC/u);
		const hint = pane(page).locator('.ai-digest-hint');
		await expect(hint).toHaveText('对话停下半小时后会自动整理要点 · 现在整理');
		await page.screenshot({ path: test.info().outputPath('digest-hint.png') });

		await hint.getByRole('button', { name: '现在整理' }).click();
		const card = pane(page).locator('.ai-digest');
		await expect(card.locator('.ai-digest-title')).toHaveText('要点');
		await expect(card.locator('.ai-digest-when')).toHaveText(/^截至 \d\d-\d\d \d\d:\d\d$/u);
		expect(model.asked).toHaveLength(1);
		expect(model.asked[0]).toContain('[u1] 作者：算一下水分子的结构');
		// Four lines till 展开; then all, the number not in the conversation as it was said left out.
		await expect(card.locator('.ai-digest-line')).toHaveCount(4);
		await page.screenshot({ path: test.info().outputPath('digest-folded.png') });
		await card.getByRole('button', { name: /^展开 · 还有 3 条$/u }).click();
		await expect(card.locator('.ai-digest-line')).toHaveCount(7);
		await expect(card.locator('.ai-digest-tag:not(:empty)')).toHaveText(['结论', '数字', '命令', '踩坑', '待解决']);
		await expect(card).not.toContainText('6-31G**');
		await expect(card.locator('.ai-digest-code')).toHaveText('g16 < water.gjf > water.log');
		await expect(card.locator('[data-section="pitfalls"] .ai-digest-go')).toHaveText('SCF 不收敛→ 加 SCF=XQC');
		await page.screenshot({ path: test.info().outputPath('digest-open.png') });

		// A line clicked: the answer it is from shown a moment.
		await card.locator('.ai-digest-go', { hasText: '-76.408 Hartree' }).click();
		await expect(pane(page).locator('.ai-answer.is-flashed')).toContainText('B3LYP/6-31G*');
		await page.screenshot({ path: test.info().outputPath('digest-flash.png') });
		await card.locator('.ai-digest-go', { hasText: 'ZPE' }).click();
		await expect(pane(page).locator('.ai-answer.is-flashed')).toContainText('SCF=XQC');

		// Spoken to again: stale, 更新要点 makes it anew.
		await say(page, '你好', /^你好。$/u);
		await expect(card.locator('.ai-digest-since')).toHaveText('之后又说了 1 轮');
		await page.screenshot({ path: test.info().outputPath('digest-stale.png') });
		await card.getByRole('button', { name: '更新要点' }).click();
		await expect(card.locator('.ai-digest-when')).toHaveText(/^截至 \d\d-\d\d \d\d:\d\d$/u);
		expect(model.asked).toHaveLength(2);

		// The full view (AI 问答): the same card, as wide as the conversation.
		await page.getByRole('tab', { name: 'AI 问答' }).click();
		await expect(page.locator('.ai-pane.is-full .ai-digest .ai-digest-line')).toHaveCount(7);
		await page.screenshot({ path: test.info().outputPath('digest-full.png') });
	} finally {
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => {});
		await model.close();
	}
});

test('要点 without a cheap model: nothing over the talk; ··· › 整理要点 says so and opens 设置 › 自动帮你做 › 便宜的模型', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await say(page, '算一下水分子的结构', /B3LYP\/6-31G\*/u);
	await say(page, '算一下频率', /SCF=XQC/u);
	// Worth one, none can be made: no line at the top of the conversation (it was there, over the steps).
	await page.waitForTimeout(500);
	await expect(pane(page).locator('.ai-digest-hint, .ai-digest')).toHaveCount(0);

	await pane(page).getByRole('button', { name: '更多' }).click();
	await page.getByRole('menuitem', { name: '整理要点' }).click();
	const toast = page.locator('.retainnote-toast', { hasText: '还没有便宜的模型' });
	await expect(toast).toContainText('还没有便宜的模型，整理不了要点：在「设置 › 自动帮你做 › 便宜的模型」里选一个');
	await toast.getByRole('button', { name: '去选' }).click();
	await expect(page.locator('#settings-dialog [data-settings-card="cheap-model"]')).toBeVisible();
	await expect(page.locator('#settings-dialog [data-settings-card="cheap-model"]')).toHaveClass(/is-pointed/u);
});
