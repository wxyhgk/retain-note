import { expect, test, type WebSocketRoute } from '@playwright/test';
import { openRetainNote, resetFixture } from './retainnote.ts';

test('terminal find keeps keyboard shortcuts local and updates after more output', async ({ page }) => {
	resetFixture();
	let socket!: WebSocketRoute;
	const input: Array<string | Buffer> = [];
	await page.route('**/api/retainnote/terminal', route => route.fulfill({
		json: { cwd: '/fixture', url: route.request().url().replace(/^http/u, 'ws') + '/fixture' },
	}));
	await page.routeWebSocket('**/terminal/fixture', ws => {
		socket = ws;
		ws.onMessage(data => {
			if (typeof data !== 'string') input.push(data);
			else if (JSON.parse(data).type === 'resize' && !input.length) input.push('ready');
		});
	});
	await openRetainNote(page);
	await page.locator('#side-tab-terminal').click();
	await expect.poll(() => input.length).toBe(1);
	socket.send(Buffer.from('第一条记录\r\n第二条记录\r\n'));
	await expect(page.locator('#terminal-screen .xterm-rows')).toContainText('第二条记录');
	await page.locator('#terminal-screen textarea').focus();
	await page.keyboard.press('Control+Shift+f');
	const bar = page.locator('#terminal-find');
	const count = bar.locator('output');
	await expect(bar.locator('input')).toBeFocused();
	await bar.locator('input').fill('记录');
	await expect(count).toHaveText('2/2');
	await page.keyboard.press('Enter');
	await expect(count).toHaveText('1/2');
	socket.send(Buffer.from('第三条记录\r\n'));
	await expect(count).toHaveText('1/3');
	await page.keyboard.press('Shift+Enter');
	await expect(count).toHaveText('3/3');
	await page.keyboard.press('Escape');
	await expect(bar).toBeHidden();
	await expect(page.locator('#terminal-screen textarea')).toBeFocused();
	expect(input).toEqual(['ready']);
});

test('only a reported drop in cache hits is flagged on the answer', async ({ page }) => {
	resetFixture();
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const panel = page.locator('#side-ai');
	const input = panel.locator('.ai-input .ProseMirror');
	const pills = panel.locator('.ai-usage-pill');
	for (const [index, words] of ['首轮', '归零', '首轮', '缺报'].entries()) {
		await input.fill('缓存样例' + words);
		await input.press('Enter');
		await expect(pills).toHaveCount(index + 1);
		if (index === 1) {
			await expect(pills.last()).toHaveAttribute('title', '缓存命中率从 90% 降至 0%');
			await pills.last().click();
			await expect(page.locator('.ai-usage-panel .ai-cache-drop')).toHaveText('缓存命中率从 90% 降至 0%');
			await page.keyboard.press('Escape');
		} else await expect(pills.last()).toHaveAttribute('title', '这一轮用了多少');
	}
});

test('simultaneous submissions and a lost response produce one user message', async ({ page }) => {
	resetFixture();
	const path = '/api/retainnote/conversations';
	const created = await page.request.post(path, { data: { agent: 'pi' } });
	expect(created.status()).toBe(201);
	const { id } = await created.json();
	const text = '只提交一次';
	const prompt = (words = text) => page.request.post(path + '/' + id + '/prompt', { data: { text: words, requestId: 'retry-1' } });
	const responses = await Promise.all([prompt(), prompt(), prompt()]);
	for (const response of responses) expect(response.status()).toBe(202);
	expect((await prompt('changed')).status()).toBe(409);
	await page.goto('/retainnote?chat=' + encodeURIComponent(id));
	const words = page.locator('#chat-view').getByText(text, { exact: true });
	await expect(words).toHaveCount(1);
	expect((await prompt()).status()).toBe(202);
	await page.reload();
	await expect(words).toHaveCount(1);
});
