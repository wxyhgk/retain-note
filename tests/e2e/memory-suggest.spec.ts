import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

// 记住这条？: a preference said in the AI panel, found after the turn by a cheap model (here a stand-in speaking
// Anthropic's API, as DeepSeek's does), offered in a gray card; 记住 writes it into the notes' preferences
// (the tests' copy: <blog>-agents/memory/preferences.md).

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const RULE = '以后 Python 都用四格缩进';
const preferences = () => join(`${process.env.RETAINNOTE_BLOG_DIR}-agents`, 'memory', 'preferences.md');

/** DeepSeek's stand-in: the preference of a turn that has one, none otherwise; what it is asked kept. */
async function fakeModel() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const turn = String(JSON.parse(body).messages?.[0]?.content ?? '');
			asked.push(turn);
			const candidates = turn.includes('四格缩进') ? [{ text: 'Python 代码一律用四个空格缩进。', quote: RULE, confidence: 'high' }] : [];
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ candidates }) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test.beforeEach(() => {
	resetFixture();
	rmSync(preferences(), { force: true });
});

test('a preference said: 记住这条？ after the turn, the author’s words under it; 记住 writes it into preferences.md', async ({ page }) => {
	const model = await fakeModel();
	try {
		await openRetainNote(page);
		// A DeepSeek key (Claude Code's), its address the stand-in's; Claude's account chosen again, as the tests have it.
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible();

		// Small talk: nothing asked, nothing offered.
		await input(page).fill('你好');
		await input(page).press('Enter');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
		await input(page).fill(RULE);
		await input(page).press('Enter');
		await expect(pane(page).locator('.ai-message').last()).toHaveText('好的，以后照这样做。');

		const card = pane(page).locator('.ai-memory');
		await expect(card).toHaveCount(1);
		await expect(card.locator('.ai-memory-ask')).toHaveText('记住这条？');
		await expect(card.locator('.ai-memory-text')).toHaveText('Python 代码一律用四个空格缩进。');
		await expect(card.locator('.ai-memory-quote')).toHaveText(`「${RULE}」`);
		expect(model.asked).toHaveLength(1);
		expect(existsSync(preferences())).toBe(false);

		await card.getByRole('button', { name: '记住', exact: true }).click();
		await expect(pane(page).locator('.ai-memory.is-kept')).toHaveText('已记住：Python 代码一律用四个空格缩进。');
		await expect.poll(() => (existsSync(preferences()) ? readFileSync(preferences(), 'utf8') : '')).toMatch(/^# 作者的偏好\n\n- \d{4}-\d\d-\d\d Python 代码一律用四个空格缩进。（来源 [^；]+；已确认）\n$/u);
	} finally {
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => {});
		await model.close();
	}
});
