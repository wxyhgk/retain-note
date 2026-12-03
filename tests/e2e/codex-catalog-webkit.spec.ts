import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, webkit, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { fakeService } from './fake-agents/fake-service.mjs';
import { mockCodexCatalog } from './codex-catalog-mock.ts';

// 设置 › AI › Codex's 模型列表来源 in WebKit (the Mac app's): a service whose list answers in Codex's own shape (Codex 原生目录),
// said so in its row, each model 「供应商的目录」; a refresh Codex would not take said while the list stays; the row and its
// list inside the card (nothing spilled). codex-catalog.spec.ts has the rest; the server's side is made up for now
// (codex-catalog-mock.ts). CODEX_CATALOG_SHOTS=<folder>: screenshots there.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');
const source = (where: Locator) => where.getByRole('radiogroup', { name: '模型列表来源' });

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

async function shot(what: Locator, name: string): Promise<void> {
	const folder = process.env.CODEX_CATALOG_SHOTS;
	if (!folder) return;
	mkdirSync(folder, { recursive: true });
	await what.screenshot({ path: join(folder, `${name}-webkit.png`) });
}

test('a Codex-native list: said in the row, each model the provider’s; a list Codex would not take said while the one before stays; nothing spills out of the card', async ({ page, request }) => {
	test.setTimeout(120_000);
	const bing = await fakeService({ name: '丙', chat: true, responses: true, key: 'sk-bing-native', models: ['bing-codex', 'bing-codex-mini', 'bing-long-model-name-for-wrapping'] });
	try {
		expect((await request.put('/api/retainnote/agents', { data: { on: ['codex'] } })).ok()).toBe(true);
		const mock = await mockCodexCatalog(page);
		mock.answer('native');
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await page.getByRole('menuitem', { name: '设置 › AI' }).click();
		const center = page.locator('#settings-ai-models #config-center');
		await center.locator('#agents-list li[data-agent="codex"] [data-config-key]').click();
		const card = center.getByTestId('agent-services-codex');

		await card.getByRole('button', { name: '加一个' }).click();
		await card.getByTestId('service-gallery').getByRole('listitem', { name: '其他地址' }).click();
		const form = card.getByTestId('service-form');
		await expect(source(form).getByRole('radio', { checked: true })).toHaveText('从供应商获取（默认）');
		await form.getByLabel('名字').fill('丙');
		await form.getByLabel('接口地址').fill(bing.base);
		await form.getByLabel('API key').fill('sk-bing-native');
		await form.getByRole('button', { name: '保存' }).click();
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('已保存「丙」：Codex 的模型菜单里就有它。模型列表：从供应商获取 · 3 个（Codex 原生目录）');

		const row = card.locator('[data-service]');
		await expect(row.locator('[data-model-count]')).toHaveText('从供应商获取 · 3 个（Codex 原生目录）');
		await row.getByRole('button', { name: '展开 丙' }).click();
		const details = row.locator('[data-service-models]');
		await expect(details.locator('[data-model] [data-model-note]')).toHaveText(['供应商的目录', '供应商的目录', '供应商的目录']);
		// Hidden from the menu as before: the switch of one of them.
		await details.getByRole('switch', { name: '在模型菜单里显示 bing-codex-mini' }).click();
		await expect(details.getByRole('switch', { name: '在模型菜单里显示 bing-codex-mini' })).toHaveAttribute('aria-checked', 'false');
		await expect(details).toContainText('在模型菜单里显示 2/3 个');

		mock.failNext({ code: 'catalog_rejected', why: '检查后没有 Codex 能用的模型' });
		await row.getByRole('button', { name: '刷新 丙 的模型' }).click();
		await expect(row.locator('[data-codex-list-error]')).toHaveText('列表没更新成：Codex 用不了这份列表');
		await expect(details.locator('[data-codex-catalog-error]')).toHaveText('没更新成（Codex 用不了这份列表）：检查后没有 Codex 能用的模型。Codex 还用上次的 3 个。');
		await expect(row.locator('[data-model-count]')).toHaveText('从供应商获取 · 3 个（Codex 原生目录）');

		// Inside the card: the row's lines and the list's.
		const spilled = await row.evaluate((element) => {
			const box = element.getBoundingClientRect();
			return [...element.querySelectorAll('[data-model-count], [data-codex-list-error], [data-codex-summary], [data-codex-catalog-error], [data-model]')].filter((each) => each.getBoundingClientRect().right > box.right + 0.5).map((each) => each.outerHTML.slice(0, 80));
		});
		expect(spilled).toEqual([]);
		await shot(row, 'row-native-error');
		expect(await page.content()).not.toContain('sk-bing-native');
	} finally {
		await bing.close();
	}
});
