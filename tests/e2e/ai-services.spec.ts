import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, serviceMenu } from './retainnote.ts';
import { fakeService } from './fake-agents/fake-service.mjs';

// The services of 设置 › AI (server/ai/ai-services.mjs), added on an AI's own page (「Claude Code · 丙」): what each
// speaks found by asking it (Chat Completions, Responses, Anthropic Messages), its models listed by it; an AI offered
// only one it can drive, one key given to a second AI the same service; chosen per conversation in the model menu,
// several at once. The AIs are stand-ins (fake-agents/: Claude Code and
// OpenCode ask the service they were started for when told 「问服务」, Codex asks it whatever it is told, pi says the
// service and model it was started on); the services are on this machine (fake-agents/fake-service.mjs).

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const saved = () => JSON.parse(readFileSync(settingsFile(), 'utf8'));
const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const modelButton = (page: Page) => pane(page).locator('.ai-model');
const where = (page: Page) => pane(page).locator('.ai-where');
const picker = (page: Page) => page.locator('.ai-picker');
const message = (page: Page) => pane(page).locator('.ai-message').last();
/** The tabs of where the models come from (the AI's own setting, the services added for it), by their names. */
const sources = (page: Page) => picker(page).locator('.ai-picker-source[data-source]');
/** A model of a service chosen in the picker: found by its name (all the services' then), clicked under the service's name. */
async function pickIn(page: Page, group: string, model: string): Promise<void> {
	await picker(page).getByRole('textbox', { name: '搜索模型' }).fill(model);
	await picker(page)
		.getByRole('group', { name: group, exact: true })
		.locator('.ai-pick', { has: page.locator('.ai-pick-name', { hasText: new RegExp(`^${model}$`, 'iu') }) })
		.first()
		.click();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

async function chooseAgent(page: Page, name: string): Promise<void> {
	await pane(page).locator('.ai-agent').click();
	await page.getByRole('menuitemradio', { name, exact: true }).click();
	await expect(pane(page).locator('.ai-agent')).toHaveAttribute('aria-label', `AI：${name}`);
	// Its conversation started (no longer busy starting), its models under the input.
	await expect(modelButton(page)).toHaveAttribute('title', new RegExp(`（${name} 运行）$`, 'u'));
	await expect(pane(page).locator('.ai-agent')).toBeEnabled();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

const AI_NAMES = { pi: 'pi', claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' } as const;
type Kind = keyof typeof AI_NAMES;

/** ··· › 设置 › AI (opened once), `kind` chosen at its left: its card of what it runs on. */
async function openServices(page: Page, kind: Kind = 'pi') {
	const center = page.locator('#settings-ai-models #config-center');
	if (!(await center.isVisible())) {
		await pane(page).getByRole('button', { name: '更多', exact: true }).click();
		await page.getByRole('menuitem', { name: '设置 › AI' }).click();
	}
	await center.locator(`#agents-list li[data-agent="${kind}"] [data-config-key]`).click();
	const card = center.getByTestId(`agent-services-${kind}`);
	await expect(card).toBeVisible();
	return { center, card };
}

/**
 * A service of another address added for `kind` from the gallery: its name, address, key; the API chosen when asked
 * (`protocol`), its model tried first when asked (`test`: that model typed as the default, 测一下); saved unless `stay`.
 */
async function addService(card: Locator, kind: Kind, service: { name: string; base: string; key: string }, { protocol = '', test = '', stay = false } = {}) {
	await card.getByRole('button', { name: '加一家' }).click();
	await card.getByTestId('service-gallery').getByRole('listitem', { name: '其他地址' }).click();
	const form = card.getByTestId('service-form');
	await form.getByLabel('名字').fill(service.name);
	await form.getByLabel('接口地址').fill(service.base);
	await form.getByLabel('API key').fill(service.key);
	if (protocol) await form.getByRole('radio', { name: protocol }).click();
	if (test) {
		await form.getByLabel('默认模型').fill(test);
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toBeVisible();
	}
	if (stay) return form;
	await form.getByRole('button', { name: '保存' }).click();
	await expect(card.locator('.ai-sheet-result').last()).toHaveText(`已保存「${service.name}」：${AI_NAMES[kind]} 的模型菜单里就有它。`);
	return form;
}

/** The services all let go (through the page's own requests, as 设置 makes them). */
const clearServices = (page: Page) =>
	page.evaluate(async () => {
		const shown = (await (await fetch('/api/retainnote/ai-services')).json()) as { services: Array<{ id: string }> };
		for (const service of shown.services) await fetch(`/api/retainnote/ai-services/${service.id}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	});

const conversations = (page: Page) => page.evaluate(async () => (await (await fetch('/api/retainnote/conversations')).json()).conversations as Array<{ id: string; agent: { id: string }; service: string | null; serviceId?: string }>);

test.beforeEach(() => {
	resetFixture();
	rmSync(settingsFile(), { force: true });
});
test.afterEach(() => rmSync(settingsFile(), { force: true }));

test('three services of three kinds added on the AIs’ pages: the API chosen (and the AIs it suits), its catalog listed apart from models typed, a model tried (one it has not said so, a test gone stale after an edit); a key typed again for a second AI the same service; a catalog that fails keeps the old one; each AI’s menu offers those added for it; four conversations on them at once', async ({ page, request }) => {
	test.setTimeout(240_000);
	const jia = await fakeService({ name: '甲', key: 'sk-jia-123', models: ['jia-small', 'jia-large'] });
	const yi = await fakeService({ name: '乙', chat: true, responses: true, key: 'sk-yi-456', models: ['yi-model'] });
	const bing = await fakeService({ name: '丙', chat: false, anthropic: true, key: 'sk-bing-789', keyStyle: 'x-api-key', models: ['bing-pro', 'bing-mini'] });
	try {
		// OpenCode on besides Claude Code and Codex (the tests'), so all four are there.
		expect((await request.put('/api/retainnote/agents', { data: { on: ['claude', 'codex', 'opencode'] } })).ok()).toBe(true);
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		await expect(modelButton(page)).toHaveAttribute('title', /（Claude 运行）$/u);
		const { center, card } = await openServices(page, 'pi');

		// The first: its API (Chat Completions, pi's first; OpenCode speaks it too), its catalog listed, a model tried.
		const form = await addService(card, 'pi', { name: '甲', base: jia.base, key: 'sk-jia-123' }, { stay: true });
		await expect(form.getByRole('radio', { name: 'Chat Completions' })).toHaveAttribute('aria-checked', 'true');
		await expect(form.locator('[data-compatible]')).toHaveText('这个接口 OpenCode 也能用');
		await form.getByRole('button', { name: '列出模型' }).click();
		await expect(form.locator('[data-catalog]')).toHaveText('它列出了 2 个模型');
		// Asked as OpenAI lists them (no embedding model), with the key.
		expect(jia.log.filter((entry) => entry.method === 'GET').map((entry) => `${entry.path} ${entry.auth}`)).toEqual(['/v1/models Bearer sk-jia-123']);
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveText('jia-small 能用：回答了「好（jia-small）」');
		// A model it has not (as gpt-5.5 was): said so for that model; the test before it stale once the model is changed.
		await form.getByLabel('默认模型').fill('gpt-5.5');
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-stale', 'true');
		await expect(form).toContainText('设置改过了，再测一下');
		await form.getByRole('button', { name: '测一下' }).click();
		await expect(form.locator('[data-test-result]')).toHaveAttribute('data-test-result', 'model_unavailable');
		await expect(form.locator('[data-test-result]')).toContainText('gpt-5.5 用不了：这家没有这个模型');
		await expect(form.locator('[data-test-result]')).not.toHaveAttribute('data-stale', 'true');
		await form.getByLabel('默认模型').fill('');
		await form.getByRole('button', { name: '保存' }).click();
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('已保存「甲」：pi 的模型菜单里就有它。');
		await addService(card, 'pi', { name: '乙', base: yi.base, key: 'sk-yi-456' });
		// 丙: Anthropic's API (its key taken as x-api-key, found by trying it).
		await addService(card, 'pi', { name: '丙', base: bing.base, key: 'sk-bing-789' }, { protocol: 'Anthropic Messages', test: 'bing-pro' });
		const rows = card.locator('[data-service]');
		await expect(rows.locator('strong')).toHaveText(['甲', '乙', '丙']);
		await expect(rows.nth(2).locator('[data-speaks]')).toHaveText(['Anthropic']);
		await expect(rows.locator('[data-model-count]')).toHaveText(['目录 2 个模型', '目录 1 个模型', '目录 2 个模型']);
		await expect(rows.locator('[data-used-by]')).toHaveCount(0);

		// A catalog that fails now: the one before kept, said why.
		jia.setListing(false);
		await serviceMenu(rows.nth(0), '甲', '刷新模型');
		await expect(card.locator('.ai-sheet-result').last()).toContainText('「甲」没列出模型，目录还是原来的：');
		await expect(rows.nth(0).locator('[data-model-count]')).toHaveText('目录 2 个模型');
		expect(saved().aiServices.services[0].models).toEqual(['jia-small', 'jia-large']);
		jia.setListing(true);

		// Claude Code: Anthropic's API only; 甲 (none) tried, said so; 丙 (its key typed again): the same service.
		const claudeCard = (await openServices(page, 'claude')).card;
		await claudeCard.getByRole('button', { name: '加一家' }).click();
		// Its gallery: only the kinds that speak Anthropic's API (and another address).
		await expect(claudeCard.getByTestId('service-gallery').locator('[data-provider="openai"]')).toHaveCount(0);
		await expect(claudeCard.getByTestId('service-gallery').locator('[data-provider="deepseek"]')).toHaveCount(1);
		await claudeCard.getByRole('button', { name: '返回' }).click();
		const refused = await addService(claudeCard, 'claude', { name: '甲', base: jia.base, key: 'sk-jia-123' }, { test: 'jia-small', stay: true });
		await expect(refused.getByRole('radio')).toHaveCount(0);
		await expect(refused.locator('[data-service-protocol]')).toContainText('Anthropic Messages');
		await expect(refused.locator('[data-test-result]')).toHaveAttribute('data-test-result', 'unsupported');
		await refused.getByRole('button', { name: '取消' }).click();
		await addService(claudeCard, 'claude', { name: '丙', base: bing.base, key: 'sk-bing-789' });
		await expect(claudeCard.locator('[data-service] strong')).toHaveText(['丙']);
		await expect(claudeCard.locator('[data-service] [data-used-by]')).toHaveText('pi 也在用');
		// Codex: 乙; OpenCode: 甲.
		await addService((await openServices(page, 'codex')).card, 'codex', { name: '乙', base: yi.base, key: 'sk-yi-456' });
		// The same service now speaks Responses too (chosen for Codex).
		expect(saved().aiServices.services[1].protocols).toEqual({ chat: true, responses: true, anthropic: false });
		await addService((await openServices(page, 'opencode')).card, 'opencode', { name: '甲', base: jia.base, key: 'sk-jia-123' });
		expect(saved().aiServices.services.map((service: { name: string; kinds: string[] }) => [service.name, service.kinds])).toEqual([['甲', ['pi', 'opencode']], ['乙', ['codex', 'pi']], ['丙', ['claude', 'pi']]]);
		await openServices(page, 'pi');
		await expect(rows.locator('[data-used-by]')).toHaveText(['OpenCode 也在用', 'Codex 也在用', 'Claude Code 也在用']);
		// 丙 took its key as x-api-key only: Claude Code is given it so.
		expect(saved().aiServices.services.map((service: { keyStyle: string }) => service.keyStyle)).toEqual(['bearer', 'bearer', 'x-api-key']);
		// The keys stay on the server: never on the page, never in what it is told.
		expect(await page.content()).not.toMatch(/sk-(jia|yi|bing)-/u);
		expect(await page.evaluate(async () => (await fetch('/api/retainnote/ai-services')).text())).not.toMatch(/sk-(jia|yi|bing)-/u);

		// Codex: its own login is not on the test machine; its new conversations on 乙.
		await center.locator('#agents-list li[data-agent="codex"] [data-config-key]').click();
		const codexServices = center.getByTestId('agent-services-codex');
		// Its own setting is its ChatGPT account (the first row); the one new conversations begin on, a radio dot.
		await expect(codexServices.locator('[data-agent-service] strong')).toHaveText(['ChatGPT 账号', '乙']);
		await codexServices.getByRole('radio', { name: '新对话用 乙' }).click();
		await expect(codexServices.getByRole('radio', { name: '新对话用 乙' })).toHaveAttribute('aria-checked', 'true');
		await expect(codexServices.getByRole('radio', { name: '新对话用 ChatGPT 账号' })).toHaveAttribute('aria-checked', 'false');
		await page.keyboard.press('Escape');

		// Claude Code: the menu offers its own models and 丙's (the one added for it), not 甲's or 乙's.
		await modelButton(page).click();
		await expect(sources(page)).toHaveText(['Claude 账号', '丙']);
		await pickIn(page, '丙', 'Bing Pro');
		await expect(where(page)).toHaveText('丙');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丙 收到（bing-pro）');
		expect(bing.log.filter((entry) => entry.path === '/v1/messages').at(-1)).toMatchObject({ apiKey: 'sk-bing-789', auth: null, model: 'bing-pro' });
		const claudeConversation = (await conversations(page)).find((entry) => entry.agent.id === 'claude' && entry.service === '丙')!;
		expect(claudeConversation).toBeTruthy();
		// Its other model: Claude Code started again with it, the conversation going on.
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Mini');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丙 收到（bing-mini）');

		// A new conversation with Claude Code: on the service and model used last.
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await expect(where(page)).toHaveText('丙');
		await tell(page, '环境');
		await expect(message(page)).toHaveText(`地址 ${bing.anthropic} 模型 bing-mini key 无`);

		// Codex (another conversation, at the same time): on 乙; its menu has 乙's model and its own setting, nothing else.
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await chooseAgent(page, 'Codex');
		await expect(where(page)).toHaveText('乙');
		await tell(page, '你好');
		await expect(message(page)).toHaveText('乙 回答：好（yi-model）');
		expect(yi.log.filter((entry) => entry.path === '/v1/responses').at(-1)).toMatchObject({ auth: 'Bearer sk-yi-456', model: 'yi-model' });
		await modelButton(page).click();
		await expect(sources(page)).toHaveText(['Codex 自带', '乙']);
		await page.keyboard.press('Escape');

		// OpenCode: its free models, and 甲 (the one added for it); 甲's chosen.
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await chooseAgent(page, 'OpenCode');
		await modelButton(page).click();
		await expect(sources(page)).toHaveText(['OpenCode 免费', '甲']);
		await pickIn(page, '甲', 'Jia Large');
		await expect(where(page)).toHaveText('甲');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：甲 收到（jia-large）');
		expect(jia.log.filter((entry) => entry.path === '/v1/chat/completions').at(-1)).toMatchObject({ auth: 'Bearer sk-jia-123', model: 'jia-large' });

		// pi: all three; 乙's chosen, pi started on it (its key read from the settings, not given in its environment).
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await chooseAgent(page, 'pi');
		await modelButton(page).click();
		await expect(sources(page)).toHaveText(['pi 自带', '甲', '乙', '丙']);
		await pickIn(page, '乙', 'Yi Model');
		await expect(where(page)).toHaveText('乙');
		const yiId = saved().aiServices.services[1].id;
		await tell(page, '环境');
		await expect(message(page)).toHaveText(`pi 模型 ${yiId}/yi-model 服务 ${yiId}`);

		// Four conversations, each on its own service, kept with it.
		const kept = await conversations(page);
		const services = Object.fromEntries(['claude', 'codex', 'opencode', 'pi'].map((agent) => [agent, [...new Set(kept.filter((entry) => entry.agent.id === agent && entry.service).map((entry) => entry.service))]]));
		expect(services).toEqual({ claude: ['丙'], codex: ['乙'], opencode: ['甲'], pi: ['乙'] });
		// The first is on 丙 still, its model the one chosen last, answering.
		const first = await page.evaluate(async (id) => (await (await fetch(`/api/retainnote/conversations/${id}/summary`)).json()), claudeConversation.id);
		expect(first).toMatchObject({ service: '丙', serviceId: saved().aiServices.services[2].id });
		// What each AI's new conversations begin on, kept.
		expect(saved().aiServices.last).toMatchObject({ claude: { service: saved().aiServices.services[2].id, model: 'bing-mini' }, codex: { service: yiId }, opencode: { service: saved().aiServices.services[0].id, model: 'jia-large' }, pi: { service: yiId, model: 'yi-model' } });
	} finally {
		await clearServices(page).catch(() => {});
		await Promise.all([jia.close(), yi.close(), bing.close()]);
	}
});

test('another model of the same service chosen, and said at once: sent only once it is changed, answered by the new one; not changed, not sent', async ({ page }) => {
	const bing = await fakeService({ name: '丙', chat: false, anthropic: true, key: 'sk-wait-1', models: ['bing-pro', 'bing-mini'] });
	try {
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		const { card } = await openServices(page, 'claude');
		await addService(card, 'claude', { name: '丙', base: bing.base, key: 'sk-wait-1' });
		await page.keyboard.press('Escape');
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Pro');
		await expect(where(page)).toHaveText('丙');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丙 收到（bing-pro）');
		await expect(pane(page).getByRole('button', { name: '发送' })).toBeVisible();

		// The change answered late.
		const order: string[] = [];
		await page.route('**/api/retainnote/conversations/*/options', async (route) => {
			order.push('options');
			await new Promise((resolve) => setTimeout(resolve, 1500));
			const response = await route.fetch();
			order.push('changed');
			await route.fulfill({ response });
		});
		page.on('request', (request) => {
			if (/\/conversations\/[^/]+\/prompt$/u.test(new URL(request.url()).pathname)) order.push('prompt');
		});
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Mini');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丙 收到（bing-mini）');
		expect(order).toEqual(['options', 'changed', 'prompt']);

		// Refused: what was said is back in the input, not answered by the model left.
		await page.unroute('**/api/retainnote/conversations/*/options');
		await page.route('**/api/retainnote/conversations/*/options', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 800));
			await route.fulfill({ status: 500, json: { error: '换不了' } });
		});
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Pro');
		await tell(page, '问服务');
		await expect(pane(page).getByText('没有发出：换不了')).toBeVisible();
		await expect(input(page)).toHaveText('问服务');
		expect(order).toEqual(['options', 'changed', 'prompt']);
	} finally {
		await clearServices(page).catch(() => {});
		await bing.close();
	}
});

test('two relays for Claude Code: a tab each in the model menu; a tab clicked, the conversation on that one at once, the model kept; ＋ opens 设置 at the kinds to add', async ({ page }) => {
	const bing = await fakeService({ name: '丙', chat: false, anthropic: true, key: 'sk-tab-1', models: ['bing-pro', 'bing-mini'] });
	const ding = await fakeService({ name: '丁', chat: false, anthropic: true, key: 'sk-tab-2', models: ['bing-pro', 'ding-only'] });
	try {
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		const { card } = await openServices(page, 'claude');
		await addService(card, 'claude', { name: '丙', base: bing.base, key: 'sk-tab-1' });
		// Saved: tried at once, its row says it answers (not 「没测过」).
		await expect(card.locator('[data-service]').first()).toContainText('测过能用');
		await addService(card, 'claude', { name: '丁', base: ding.base, key: 'sk-tab-2' });
		await page.keyboard.press('Escape');

		// On the account: its models listed, the others' not (their tabs).
		await modelButton(page).click();
		await expect(sources(page)).toHaveText(['Claude 账号', '丙', '丁']);
		await expect(picker(page).getByRole('tab', { name: 'Claude 账号' })).toHaveAttribute('aria-selected', 'true');
		await expect(picker(page).locator('[data-service-group]')).toHaveCount(0);
		// 丙's tab: the conversation on 丙 at once, its first model; the menu open on its models.
		await picker(page).getByRole('tab', { name: '丙' }).click();
		await expect(where(page)).toHaveText('丙');
		await expect(picker(page).getByRole('tab', { name: '丙' })).toHaveAttribute('aria-selected', 'true');
		await expect(picker(page).locator('.ai-pick .ai-pick-name')).toHaveText(['Bing Pro', 'Bing Mini']);
		await expect(picker(page).locator('.ai-pick.is-current .ai-pick-name')).toHaveText('Bing Pro');
		// 丁's: the same model, kept.
		await picker(page).getByRole('tab', { name: '丁' }).click();
		await expect(where(page)).toHaveText('丁');
		await expect(picker(page).locator('.ai-pick.is-current .ai-pick-name')).toHaveText('Bing Pro');
		await page.keyboard.press('Escape');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丁 收到（bing-pro）');
		// Back on the account.
		await modelButton(page).click();
		await picker(page).getByRole('tab', { name: 'Claude 账号' }).click();
		await expect(where(page)).toHaveText('');
		// Searched: every source's models.
		await picker(page).getByRole('textbox', { name: '搜索模型' }).fill('only');
		await expect(sources(page)).toHaveCount(0);
		await expect(picker(page).locator('.ai-pick .ai-pick-name')).toHaveText(['Ding Only']);
		// ＋: 设置 › AI, Claude Code's page, at the kinds to add.
		await picker(page).getByRole('textbox', { name: '搜索模型' }).fill('');
		await picker(page).getByRole('button', { name: '加一家（中转或厂商的 key）' }).click();
		await expect(card.getByTestId('service-gallery')).toBeVisible();
	} finally {
		await clearServices(page).catch(() => {});
		await Promise.all([bing.close(), ding.close()]);
	}
});

test('a service deleted from the AI it was added for (asked first): the conversation on it says so, not put on another; new ones begin on the AI’s own setting', async ({ page }) => {
	const bing = await fakeService({ name: '丙', chat: false, anthropic: true, key: 'sk-gone-1', models: ['bing-pro', 'bing-mini'] });
	try {
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		const { card } = await openServices(page, 'claude');
		await addService(card, 'claude', { name: '丙', base: bing.base, key: 'sk-gone-1' });
		await page.keyboard.press('Escape');
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Pro');
		await expect(where(page)).toHaveText('丙');
		await tell(page, '问服务');
		await expect(message(page)).toHaveText('问到：丙 收到（bing-pro）');

		await openServices(page, 'claude');
		await serviceMenu(card, '丙', '删掉');
		await page.locator('#ask-confirm [data-confirm="yes"]').click();
		await expect(card.locator('.ai-sheet-result').last()).toHaveText('已删掉「丙」');
		await expect(card.locator('[data-service]')).toHaveCount(0);
		expect(saved().aiServices).toEqual({ services: [], last: { claude: { service: 'claude-account' } } });
		await page.keyboard.press('Escape');

		// The conversation started again (another of its models): said, not on the Claude account instead.
		await modelButton(page).click();
		await pickIn(page, '丙', 'Bing Mini');
		await expect(page.locator('.retainnote-toast')).toContainText('这个对话用的服务「丙」已经删掉了：在模型菜单里换一个');
		await expect(where(page)).toHaveText('丙');
		// A new one: on the Claude account.
		await pane(page).getByRole('button', { name: '新对话', exact: true }).click();
		await expect(where(page)).toHaveText('');
		await tell(page, '环境');
		await expect(message(page)).toHaveText('地址 无 模型 无 key 无');
	} finally {
		await clearServices(page).catch(() => {});
		await bing.close();
	}
});

test('settings of before taken in: Claude Code’s service, pi’s key and Codex’s services one list (keys kept, never shown); each AI on what it used', async ({ page }) => {
	const claudeOld = await fakeService({ name: '旧 Claude', chat: false, anthropic: true, key: 'sk-old-claude', models: ['old-main'] });
	const codexOld = await fakeService({ name: '旧 Codex', responses: true, key: 'sk-old-codex', models: ['old-codex'] });
	try {
		writeFileSync(
			settingsFile(),
			JSON.stringify({
				panelModels: {
					provider: 'custom',
					services: { custom: { apiKey: 'sk-old-claude', baseUrl: claudeOld.anthropic, main: 'old-main' } },
					pi: { provider: 'pi-own', keys: { deepseek: 'sk-old-pi' } },
					codex: { last: 'codex-0a1b2c3d', services: [{ id: 'codex-0a1b2c3d', preset: 'custom', name: '旧的 Codex 服务', baseUrl: codexOld.base, apiKey: 'sk-old-codex', model: 'old-codex', models: ['old-codex'] }] },
				},
			}),
		);
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		// Claude Code's new conversation: on the service it had.
		const host = new URL(claudeOld.anthropic).host;
		await expect(where(page)).toHaveText(host);
		await tell(page, '环境');
		await expect(message(page)).toHaveText(`地址 ${claudeOld.anthropic} 模型 old-main key 有`);

		// Kept as every AI's that can (none said then): pi's page has all three.
		const { center, card } = await openServices(page, 'pi');
		await expect(card.locator('[data-service] strong')).toHaveText(['旧的 Codex 服务', host, 'DeepSeek']);
		await expect(card.locator('[data-service]').nth(2)).toContainText('没测过');
		// Written as now, the old shape gone; the keys kept, never on the page.
		const now = saved();
		expect(now.panelModels).toBeUndefined();
		expect(now.aiServices.services.map((service: { id: string; apiKey: string }) => [service.id, service.apiKey])).toEqual([['codex-0a1b2c3d', 'sk-old-codex'], ['svc-custom', 'sk-old-claude'], ['svc-deepseek', 'sk-old-pi']]);
		expect(now.aiServices.last).toEqual({ codex: { service: 'codex-0a1b2c3d' }, claude: { service: 'svc-custom' }, pi: { service: 'pi-own' } });
		expect(await page.content()).not.toMatch(/sk-old-/u);
		// Each AI's settings say which its new conversations begin on.
		await center.locator('#agents-list li[data-agent="codex"] [data-config-key]').click();
		await expect(center.getByTestId('agent-services-codex').locator('[data-agent-service="codex-0a1b2c3d"] [role="radio"]')).toHaveAttribute('aria-checked', 'true');
		await center.locator('#agents-list li[data-agent="pi"] [data-config-key]').click();
		await expect(center.getByTestId('agent-services-pi').locator('[data-agent-service="pi-own"] [role="radio"]')).toHaveAttribute('aria-checked', 'true');
		await expect(center.getByTestId('agent-services-pi').locator('[data-agent-service] strong')).toHaveText(['pi 自己的设置（~/.pi）', '旧的 Codex 服务', host, 'DeepSeek']);
	} finally {
		await clearServices(page).catch(() => {});
		await Promise.all([claudeOld.close(), codexOld.close()]);
	}
});
