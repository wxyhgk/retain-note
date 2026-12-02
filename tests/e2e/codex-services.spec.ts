import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';
import { fakeResponses } from './fake-agents/fake-responses.mjs';

// Codex's services (设置 › AI › Codex): several, each a service of OpenAI's Responses API with its key, tried before it is
// saved; a conversation of Codex runs on one, chosen in the model menu, and keeps it. Codex is a stand-in here
// (fake-agents/codex-acp: it asks the service it was started for, as Codex does); the services are on this machine
// (fake-agents/fake-responses.mjs), nothing asked of the network.

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const picker = (page: Page) => page.locator('.ai-picker');
/** A model in the picker by its name as listed, had through the service `route` (none: the conversation's own). */
const pick = (page: Page, name: string, route?: string) =>
	picker(page)
		.locator('.ai-pick', { has: page.locator('.ai-pick-name', { hasText: new RegExp(`^${name}$`, 'u') }) })
		.filter(route ? { has: page.locator('.ai-pick-route', { hasText: new RegExp(`^${route}$`, 'u') }) } : {})
		.first();
const message = (page: Page) => pane(page).locator('.ai-message').last();

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** ··· › 设置 › AI, Codex chosen at its left: its services' card. */
async function openCodex(page: Page) {
	await pane(page).getByRole('button', { name: '更多', exact: true }).click();
	await page.getByRole('menuitem', { name: '设置 › AI' }).click();
	const sheet = page.locator('#settings-ai-models #config-center');
	await sheet.locator('#agents-list li[data-agent="codex"] [data-config-key]').click();
	const card = sheet.getByTestId('codex-services');
	await expect(card).toBeVisible();
	return { sheet, card, result: card.locator('.ai-sheet-result'), button: (name: string) => card.getByRole('button', { name, exact: true }) };
}

/** A service typed in (a new one): its kind, name, address, key, model. */
async function typeService(card: ReturnType<typeof openCodex> extends Promise<infer T> ? T : never, service: { preset?: string; name: string; baseUrl: string; apiKey: string; model?: string }) {
	await card.button('加一个服务').click();
	const form = card.card.getByTestId('codex-service-form');
	await form.getByLabel('哪一种服务').selectOption(service.preset ?? 'custom');
	await form.getByLabel('名字').fill(service.name);
	await form.getByLabel('接口地址').fill(service.baseUrl);
	await form.getByLabel('API key').fill(service.apiKey);
	if (service.model) await form.getByLabel('默认模型').fill(service.model);
	return form;
}

/** What the server says of Codex's services (the page's own request, as 设置 makes it). */
const shownByServer = (page: Page) => page.evaluate(async () => (await fetch('/api/retainnote/panel-models/codex')).text());

/**
 * Codex's services all let go (new conversations on Codex's own setting): before a test, and after it for those after
 * (同时问 says Codex is paid by its account).
 */
const clearServices = (page: Page) =>
	page.evaluate(async () => {
		const shown = (await (await fetch('/api/retainnote/panel-models/codex')).json()) as { services: Array<{ id: string }> };
		for (const service of shown.services) await fetch(`/api/retainnote/panel-models/codex/${service.id}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	});

test.beforeEach(() => resetFixture());

test('设置 › AI › Codex: services added, each tried as Codex talks to it; one without the Responses API said so and not saved; a conversation runs on the one chosen in the model menu and keeps it', async ({ page }) => {
	const first = await fakeResponses({ key: 'sk-first' });
	const second = await fakeResponses({ key: 'sk-second', models: ['other-model'] });
	const chatOnly = await fakeResponses({ responses: false });
	// Three services tried and saved, two conversations started on them (Codex started again with each).
	test.setTimeout(180_000);
	try {
		await openRetainNote(page);
		await clearServices(page);
		await page.locator('#side-tab-ai').click();
		await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
		const codex = await openCodex(page);
		// Codex's own setting there first, new conversations on it.
		await expect(codex.card.locator('[data-codex-service]')).toHaveCount(1);
		await expect(codex.card.locator('[data-codex-service="codex-own"] .ai-sheet-badge')).toHaveText('新对话用它');

		// A service tried, not saved: its models listed, a word asked of its Responses API with the key.
		let form = await typeService(codex, { name: '第一家', baseUrl: first.base, apiKey: 'sk-first', model: 'fake-model-2' });
		await codex.button('检查').click();
		await expect(codex.result).toHaveText('能用：fake-model-2 回答了「好（fake-model-2）」；它列出了 2 个模型：fake-model-1、fake-model-2');
		expect(first.log.map((entry) => `${entry.method} ${entry.path} ${entry.auth}`)).toEqual(['GET /v1/models Bearer sk-first', 'POST /v1/responses Bearer sk-first']);
		await codex.button('保存').click();
		await expect(codex.result).toContainText('已保存；新开的 Codex 对话用它');
		await expect(form).toBeHidden();
		await expect(codex.card.locator('[data-codex-service]').nth(1)).toContainText('第一家');
		await expect(codex.card.locator('[data-codex-service]').nth(1).locator('.ai-sheet-badge')).toHaveText('新对话用它');

		// One without the Responses API (chat completions only): said so plainly, at the check and at the save, not saved.
		form = await typeService(codex, { name: '只有 chat', baseUrl: chatOnly.base, apiKey: 'sk-chat', model: 'fake-model-1' });
		await codex.button('检查').click();
		await expect(codex.result).toHaveText('这家服务不支持 Responses 接口，Codex 用不了（POST /v1/responses 回答 404）');
		await codex.button('保存').click();
		await expect(codex.result).toHaveText('这家服务不支持 Responses 接口，Codex 用不了（POST /v1/responses 回答 404）');
		await codex.button('取消').click();
		await expect(codex.card.locator('[data-codex-service]')).toHaveCount(2);

		// Another, its model the one it lists; new conversations on it now.
		await typeService(codex, { name: '第二家', baseUrl: second.base, apiKey: 'sk-second' });
		await codex.button('保存').click();
		await expect(codex.result).toContainText('能用：other-model 回答了「好（other-model）」');
		await expect(codex.card.locator('[data-codex-service]')).toHaveCount(3);
		await expect(codex.card.locator('[data-codex-service]').nth(2).locator('.ai-sheet-badge')).toHaveText('新对话用它');

		// The keys stay on the server: never on the page, never in what it is told.
		await codex.card.locator('[data-codex-service]').nth(1).getByRole('button', { name: '改 第一家' }).click();
		await expect(codex.card.getByLabel('API key')).toHaveValue('');
		await expect(codex.card.getByLabel('API key')).toHaveAttribute('placeholder', '已保存（不改就留空）');
		await codex.button('取消').click();
		expect(await page.content()).not.toContain('sk-first');
		const told = await shownByServer(page);
		expect(told).not.toContain('sk-first');
		expect(told).not.toContain('sk-second');

		// Codex in the panel: a new conversation, on the service used last; what is said goes to it, with its key.
		await page.keyboard.press('Escape');
		await pane(page).locator('.ai-agent').click();
		await page.getByRole('menuitemradio', { name: 'Codex', exact: true }).click();
		await expect(pane(page).locator('.ai-where')).toHaveText('第二家');
		await expect(modelButton(page)).toHaveAttribute('title', 'Other Model · 第二家（Codex 运行）');
		await tell(page, '你好');
		await expect(message(page)).toHaveText('第二家 回答：好（other-model）');
		expect(second.log.filter((entry) => entry.path === '/v1/responses').at(-1)).toMatchObject({ auth: 'Bearer sk-second', model: 'other-model' });

		// The model menu: this service's model, the other service's models (by its name), Codex's own setting.
		await modelButton(page).click();
		await expect(pick(page, 'Other Model')).toBeVisible();
		await expect(pick(page, 'Fake Model 1', '第一家')).toBeVisible();
		await expect(pick(page, 'Fake Model 2', '第一家')).toBeVisible();
		await expect(pick(page, '默认模型', 'Codex 自己的设置')).toBeVisible();
		await expect(picker(page).locator('.ai-pick-name', { hasText: /^GPT/u })).toHaveCount(0);
		// Another service's model: the same conversation goes on with it.
		await pick(page, 'Fake Model 1', '第一家').click();
		await expect(pane(page).locator('.ai-where')).toHaveText('第一家');
		await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Fake Model 1');
		await tell(page, '接着说');
		await expect(message(page)).toHaveText('第一家 回答：好（fake-model-1）');
		expect(first.log.filter((entry) => entry.path === '/v1/responses').at(-1)).toMatchObject({ auth: 'Bearer sk-first', model: 'fake-model-1' });
		// Another model of the same service (Codex takes no other than its own: started again with it).
		await modelButton(page).click();
		await pick(page, 'Fake Model 2').click();
		await expect(modelButton(page)).toHaveAttribute('aria-label', '模型：Fake Model 2');
		await tell(page, '再说');
		await expect(message(page)).toHaveText('第一家 回答：好（fake-model-2）');
		await expect(pane(page).locator('.ai-message')).toHaveCount(3);

		// A new conversation: on the service used last (第一家); switched to 第二家, the first stays on its own.
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await expect(pane(page).locator('.ai-where')).toHaveText('第一家');
		await modelButton(page).click();
		await pick(page, 'Other Model', '第二家').click();
		await expect(pane(page).locator('.ai-where')).toHaveText('第二家');
		await tell(page, '第二个对话');
		await expect(message(page)).toHaveText('第二家 回答：好（other-model）');
		const kept = await page.evaluate(async () => (await (await fetch('/api/retainnote/conversations')).json()).conversations as Array<{ agent: { id: string }; service: string | null; serviceId?: string }>);
		expect(kept.filter((entry) => entry.agent.id === 'codex').map((entry) => entry.service).sort()).toEqual(['第一家', '第二家']);
	} finally {
		await clearServices(page).catch(() => {});
		await Promise.all([first.close(), second.close(), chatOnly.close()]);
	}
});

test('设置 › AI › Codex: a service deleted (asked first), its key with it; new conversations back on Codex’s own setting', async ({ page }) => {
	const service = await fakeResponses({ key: 'sk-gone' });
	try {
		await openRetainNote(page);
		await clearServices(page);
		await page.locator('#side-tab-ai').click();
		const codex = await openCodex(page);
		await typeService(codex, { name: '要删的', baseUrl: service.base, apiKey: 'sk-gone' });
		await codex.button('保存').click();
		await expect(codex.card.locator('[data-codex-service]')).toHaveCount(2);
		page.once('dialog', (dialog) => void dialog.accept());
		await codex.card.getByRole('button', { name: '删掉 要删的' }).click();
		await expect(codex.result).toHaveText('已删掉「要删的」');
		await expect(codex.card.locator('[data-codex-service]')).toHaveCount(1);
		await expect(codex.card.locator('[data-codex-service="codex-own"] .ai-sheet-badge')).toHaveText('新对话用它');
		expect(JSON.parse(await shownByServer(page))).toMatchObject({ last: 'codex-own', services: [] });
	} finally {
		await clearServices(page).catch(() => {});
		await service.close();
	}
});
