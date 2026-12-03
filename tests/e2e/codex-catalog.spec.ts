import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { fakeService } from './fake-agents/fake-service.mjs';
import { mockCodexCatalog } from './codex-catalog-mock.ts';

// 设置 › AI › Codex › 用哪家的模型: where Codex's model list of a service comes from (模型列表来源: Codex 内置, or 从供应商获取),
// chosen in the form and in the opened row, said in the row (「从供应商获取 · 2 个（OpenAI 列表）」), each model with what
// it is (「参数照 gpt-5.5」), a refresh that fails said with its reason while the list before stays. Only Codex's page has
// it. What the server answers of it is made up for now (codex-catalog-mock.ts); the service is a real stand-in.
// CODEX_CATALOG_SHOTS=<folder>: screenshots of the form and the row there.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const pane = (page: Page) => page.locator('#side-ai');

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

/** ··· › 设置 › AI (opened once), `kind` chosen at its left: its card of what it runs on. */
async function openServices(page: Page, kind: 'codex' | 'pi') {
	const center = page.locator('#settings-ai-models #config-center');
	if (!(await center.isVisible())) {
		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await page.getByRole('menuitem', { name: '设置 › AI' }).click();
	}
	await center.locator(`#agents-list li[data-agent="${kind}"] [data-config-key]`).click();
	const card = center.getByTestId(`agent-services-${kind}`);
	await expect(card).toBeVisible();
	return card;
}

/** A screenshot of `what` into CODEX_CATALOG_SHOTS, when it is set. */
async function shot(what: Locator, name: string): Promise<void> {
	const folder = process.env.CODEX_CATALOG_SHOTS;
	if (!folder) return;
	mkdirSync(folder, { recursive: true });
	await what.screenshot({ path: join(folder, `${name}-${test.info().project.use.browserName ?? 'chromium'}.png`) });
}

const source = (where: Locator) => where.getByRole('radiogroup', { name: '模型列表来源' });

test('Codex’s model list of a service: chosen in the form (each kind its default), said in the row, switched in place, a failed refresh said while the list before stays; only on Codex’s page', async ({ page, request }) => {
	test.setTimeout(120_000);
	const yi = await fakeService({ name: '乙', chat: true, responses: true, key: 'sk-yi-catalog', models: ['yi-chat', 'yi-coder'] });
	try {
		expect((await request.put('/api/retainnote/agents', { data: { on: ['codex'] } })).ok()).toBe(true);
		const mock = await mockCodexCatalog(page);
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		const card = await openServices(page, 'codex');

		// OpenAI's: Codex's own by default (its models are Codex's), those listed in the form.
		await card.getByRole('button', { name: '加一个' }).click();
		await card.getByTestId('service-gallery').getByRole('listitem', { name: 'OpenAI', exact: true }).click();
		let form = card.getByTestId('service-form');
		await expect(source(form).getByRole('radio', { checked: true })).toHaveText('Codex 内置（默认）');
		await expect(form.locator('[data-catalog]')).toHaveText('Codex 自带 3 个：gpt-5.5、gpt-5.6-sol、gpt-6-luna');
		await expect(form.getByRole('button', { name: '列出模型' })).toHaveCount(0);
		await shot(form, 'form-openai-builtin');
		await form.getByRole('button', { name: '取消' }).click();

		// Another address: the service's own list by default; listed, saved, made into Codex's.
		await card.getByRole('button', { name: '加一个' }).click();
		await card.getByTestId('service-gallery').getByRole('listitem', { name: '其他地址' }).click();
		form = card.getByTestId('service-form');
		await expect(source(form).getByRole('radio', { checked: true })).toHaveText('从供应商获取（默认）');
		await expect(form.locator('[data-codex-source]')).toContainText('参数照最接近的官方模型');
		await form.getByLabel('名字').fill('乙');
		await form.getByLabel('接口地址').fill(yi.base);
		await form.getByLabel('API key').fill('sk-yi-catalog');
		await form.getByRole('button', { name: '列出模型' }).click();
		await expect(form.locator('[data-catalog]')).toHaveText('它列出了 2 个模型');
		await expect(form).toContainText('保存后整理成 Codex 的列表。');
		// Where the list comes from is not what a test tried: switching it leaves a test as it was.
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-test-result', 'ok');
		await source(form).getByRole('radio', { name: /^Codex 内置/u }).click();
		await source(form).getByRole('radio', { name: /^从供应商获取/u }).click();
		await expect(form.locator('[data-test-result]')).not.toHaveAttribute('data-stale', 'true');
		await shot(form, 'form-provider');
		await form.getByRole('button', { name: '保存' }).click();
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('已保存「乙」：Codex 的模型菜单里就有它。模型列表：从供应商获取 · 2 个（OpenAI 列表）');
		expect(mock.calls.find((call) => call.path === '/configure')?.body).toMatchObject({ kind: 'codex', codexCatalog: 'provider' });
		expect(mock.calls.find((call) => call.path.endsWith('/refresh'))?.body).toEqual({ protocol: 'responses', kind: 'codex' });

		const row = card.locator('[data-service]');
		await expect(row.locator('[data-model-count]')).toHaveText('从供应商获取 · 2 个（OpenAI 列表）');
		await row.getByRole('button', { name: '展开 乙' }).click();
		const details = row.locator('[data-service-models]');
		await expect(source(details).getByRole('radio', { checked: true })).toHaveText('从供应商获取（默认）');
		await expect(details.locator('[data-codex-summary]')).toHaveText('从供应商获取 · 2 个（OpenAI 列表） · 刚刚更新');
		await expect(details.locator('[data-model-part="catalog"] > span').first()).toHaveText('Codex 的列表 · 2');
		await expect(details.locator('[data-model] [data-model-note]')).toHaveText(['参数照 gpt-5.5', '参数照 gpt-5.5']);
		await shot(row, 'row-provider');

		// Switched in place to Codex's own: saved, published again.
		await source(details).getByRole('radio', { name: /^Codex 内置/u }).click();
		await expect(row.locator('[data-model-count]')).toHaveText('Codex 内置 · 3 个');
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('「乙」：Codex 内置 · 3 个');
		await expect(details.locator('[data-model] [data-model-note]')).toHaveText(['Codex 官方', 'Codex 官方', 'Codex 官方']);
		expect(mock.calls.filter((call) => call.path === '/configure').at(-1)?.body).toEqual({ kind: 'codex', id: expect.any(String), codexCatalog: 'builtin' });

		// A refresh that fails: why, in the row and the list; the list before still Codex's.
		mock.failNext({ code: 'unauthorized', why: 'HTTP 401：Incorrect API key provided', status: 401 });
		await row.getByRole('button', { name: '刷新 乙 的模型' }).click();
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('「乙」没更新成 Codex 的列表（不认这个 key），还用原来的：HTTP 401：Incorrect API key provided');
		await expect(row.locator('[data-codex-list-error]')).toHaveText('列表没更新成：不认这个 key');
		await expect(details.locator('[data-codex-catalog-error]')).toHaveText('没更新成（不认这个 key）：HTTP 401：Incorrect API key provided。Codex 还用上次的 3 个。');
		await expect(row.locator('[data-model-count]')).toHaveText('Codex 内置 · 3 个');
		await shot(row, 'row-error');

		// Codex would not take what the service listed: said in its own words.
		await source(details).getByRole('radio', { name: /^从供应商获取/u }).click();
		await expect(row.locator('[data-model-count]')).toHaveText('从供应商获取 · 2 个（OpenAI 列表）');
		mock.failNext({ code: 'catalog_rejected', why: '检查后没有 Codex 能用的模型' });
		await row.getByRole('button', { name: '刷新 乙 的模型' }).click();
		await expect(row.locator('[data-codex-list-error]')).toHaveText('列表没更新成：Codex 用不了这份列表');

		// The form of it, opened again: the source as saved, the error with it.
		await row.getByRole('button', { name: '改 乙' }).click();
		form = card.getByTestId('service-form');
		await expect(source(form).getByRole('radio', { checked: true })).toHaveText('从供应商获取（默认）');
		await expect(form.locator('[data-catalog]')).toHaveText('从供应商获取 · 2 个（OpenAI 列表）');
		await expect(form.locator('[data-codex-catalog-error]')).toContainText('Codex 用不了这份列表');
		await shot(form, 'form-edit-error');
		await form.getByRole('button', { name: '取消' }).click();

		// pi's page: the same service (given to pi too), nothing of Codex's list.
		const id = await row.getAttribute('data-service');
		await page.evaluate(async (service) => {
			await fetch(`/api/retainnote/ai-services/${service}/add`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'pi' }) });
		}, id);
		await page.keyboard.press('Escape');
		const piCard = await openServices(page, 'pi');
		await expect(piCard.locator('[data-service] [data-model-count]')).toHaveText('目录 2 个模型');
		await piCard.getByRole('button', { name: '展开 乙' }).click();
		await expect(source(piCard)).toHaveCount(0);
		await piCard.getByRole('button', { name: '改 乙' }).click();
		await expect(source(piCard.getByTestId('service-form'))).toHaveCount(0);
		expect(await page.content()).not.toContain('sk-yi-catalog');
	} finally {
		await yi.close();
	}
});
