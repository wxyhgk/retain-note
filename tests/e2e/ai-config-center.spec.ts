import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, serviceMenu, workspaceMenu } from './retainnote.ts';
import { fakeService } from './fake-agents/fake-service.mjs';

// 设置 › AI as one place for the AIs (shell/dialogs/ModelsSettings.tsx): the AIs listed at the left, one line each
// with a small mark of where it stands; the one chosen set up at the right, its switch at its head, then one list of what
// it runs on (its own setting first, the services added for it, a radio dot for the one new conversations begin on:
// ServicesSettings.tsx, the kinds of service as a gallery). The AIs are the tests' stand-ins (RETAINNOTE_AGENTS_ON: Claude Code and Codex on); no key is
// ever sent anywhere: a key saved here only goes to the test server's settings.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const saved = () => JSON.parse(readFileSync(settingsFile(), 'utf8'));
const shots = process.env.E2E_CONFIG_SHOTS;

test.beforeEach(() => rmSync(settingsFile(), { force: true }));
test.afterEach(async ({ request }) => {
	// A sign-in begun by a deep link: given up (it is the test server's, shared by the tests after), signed out.
	await request.post('/api/retainnote/deepseek-account/cancel', { data: {} });
	await request.post('/api/retainnote/deepseek-account/sign-out', { data: {} });
	rmSync(settingsFile(), { force: true });
});

async function openCenter(page: Page): Promise<Locator> {
	await openRetainNote(page);
	await workspaceMenu(page, 'open-settings');
	await page.locator('#settings-dialog nav [data-section="ai"]').click();
	const center = page.locator('#settings-dialog #config-center');
	await expect(center).toBeVisible();
	return center;
}

const row = (center: Locator, agent: string) => center.locator(`#agents-list li[data-agent="${agent}"]`);
const standing = (center: Locator, agent: string) => row(center, agent).locator('[data-standing]');
const choose = (center: Locator, agent: string) => row(center, agent).locator('[data-config-key]').click();
/** The switch at the head of an AI's page (whether the AI panel offers it). */
const onOff = (center: Locator, pane: string) => center.locator(`[data-config-pane="${pane}"] header`).getByRole('switch');

/**
 * The buttons of what is shown that are filled black (the page's main action): a switch is not one. At most one on a
 * page, and none in a list of what an AI runs on (2026-12-03: three black blocks there competed).
 */
const blackButtons = (where: Locator) =>
	where.locator('button:visible:not([role="switch"])').evaluateAll((buttons) =>
		buttons
			.filter((button) => {
				const [r, g, b, a = 1] = (getComputedStyle(button).backgroundColor.match(/[\d.]+/gu) ?? []).map(Number);
				return a > 0.5 && 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 80;
			})
			.map((button) => button.textContent?.trim() || button.getAttribute('aria-label')),
	);

test('the AIs at the left, one line each, where it stands a small mark; one chosen, its settings at the right; turned on and off at its head', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 860 });
	const center = await openCenter(page);
	await expect(center.locator('#agents-list > li strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex']);
	// One line each, no switch in the list (it is at the head of the AI's page).
	const heights = await center.locator('#agents-list > li').evaluateAll((rows) => rows.map((each) => Math.round(each.getBoundingClientRect().height)));
	expect(heights.every((height) => height <= 34)).toBe(true);
	await expect(center.locator('#agents-list [role="switch"]')).toHaveCount(0);
	// The tests turn on Claude Code and Codex only; pi can answer on this machine's own settings. The words (read aloud,
	// on hover) are the same few for every AI: 能用, 没打开, 要登录.
	await expect(standing(center, 'opencode')).toHaveText('没打开');
	await expect(standing(center, 'deepseek-harness')).toHaveText('没打开');
	await expect(standing(center, 'pi')).toHaveText('能用');
	await expect(standing(center, 'pi')).toHaveAttribute('title', '能用');
	await expect(standing(center, 'claude')).not.toHaveText('');
	await expect(standing(center, 'codex')).not.toHaveText('');
	// pi is always in the panel: no switch for it.
	await expect(center.locator('[data-config-pane="pi"] header [role="switch"]')).toHaveCount(0);
	// OpenCode first, at the right: off, its own button the one way to use it (no second 「打开」 saying the same), what
	// it is in a line under its name (not ⓘ).
	const opencode = center.locator('[data-config-pane="opencode"]');
	await expect(opencode).toBeVisible();
	await expect(opencode.locator('h3')).toHaveText('OpenCode');
	await expect(opencode.locator('header [data-about]')).toContainText('免费模型');
	await expect(opencode.locator('header [data-hint]')).toHaveCount(0);
	await expect(opencode).not.toContainText('AI 面板里还没有 OpenCode');
	await expect(opencode.getByRole('button', { name: '在 AI 面板里用它' })).toBeVisible();
	// Its program under its free models, the first row of its one list.
	await expect(opencode.getByTestId('agent-services-opencode').locator('[data-agent-service="opencode-own"]').getByTestId('models-opencode')).toBeVisible();
	if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-opencode.png') });

	// On from its head: there (the stand-in), it can answer.
	await onOff(center, 'opencode').click();
	await expect(standing(center, 'opencode')).toHaveText('能用');
	await expect(center.locator('#agents-status')).toContainText('已保存');
	expect(saved().agents.on).toEqual(['claude', 'codex', 'opencode']);

	// Another chosen: its settings, the first's hidden; on from its own pane.
	await choose(center, 'deepseek-harness');
	const deepseek = center.locator('[data-config-pane="deepseek"]');
	await expect(deepseek).toBeVisible();
	await expect(opencode).toBeHidden();
	await expect(row(center, 'deepseek-harness').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(deepseek.locator('h3')).toHaveText('DeepSeek推荐');
	await expect(center.getByTestId('deepseek-account')).toBeVisible();
	// (Signing in turns it on; here from the switch at its head.)
	await expect(deepseek.getByRole('button', { name: '打开', exact: true })).toHaveCount(0);
	await onOff(center, 'deepseek').click();
	await expect(standing(center, 'deepseek-harness')).toHaveText('要登录');
	await expect(deepseek.locator('header [data-standing]')).toHaveText('要登录');
	await expect(onOff(center, 'deepseek')).toBeChecked();

	// Codex: its ChatGPT account the first row of its one list (not a card of its own beside 「Codex 自己的设置」); off at its
	// head, said there and in the list; nothing of Claude Code on its page.
	await choose(center, 'codex');
	const codex = center.locator('[data-config-pane="codex"]');
	await expect(center.getByTestId('models-codex')).toBeVisible();
	await expect(codex.locator('[data-agent-service] strong')).toHaveText(['ChatGPT 账号']);
	await expect(codex).not.toContainText('Codex 自己的设置');
	await expect(codex).not.toContainText('Claude');
	await onOff(center, 'codex').click();
	await expect(standing(center, 'codex')).toHaveText('没打开');
	await expect(codex.locator('header [data-standing]')).toHaveText('没打开');
	expect(saved().agents.on).toEqual(['claude', 'deepseek-harness', 'opencode']);

	// Under the AIs, 接入更多 AI (the registry); at the foot, 识别图片, 按意思搜, 用量. No 通用 here (it is the column's
	// 通用), no page of services (each AI's are on its own page).
	await expect(center.locator('#config-more-agents [data-config-key] strong')).toHaveText(['接入更多 AI']);
	await expect(center.locator('#config-foot [data-config-key] strong')).toHaveText(['识别图片', '按意思搜', '用量']);
	await expect(center.locator('[data-config-key="general"]')).toHaveCount(0);
	await expect(center.locator('[data-config-key="ai-services"]')).toHaveCount(0);
	// At most one black button on an AI's page (DeepSeek's sign-in); none where it lists what it runs on.
	for (const agent of ['opencode', 'deepseek-harness', 'pi', 'claude', 'codex']) {
		await choose(center, agent);
		const black = await blackButtons(page.locator('#settings-dialog'));
		expect(black.length, `${agent}: ${black.join('、')}`).toBeLessThanOrEqual(agent === 'deepseek-harness' ? 1 : 0);
	}
	await center.locator('[data-config-key="ai-vision"]').click();
	await expect(center.locator('#settings-ai-vision #ai-provider')).toBeVisible();
	await center.locator('[data-config-key="ai-search"]').click();
	await expect(center.locator('#settings-ai-search #semantic-base-url')).toBeVisible();
	await center.locator('[data-config-key="ai-usage"]').click();
	await expect(center.locator('#settings-ai-usage #usage-settings')).toBeVisible();
	await center.locator('[data-config-key="catalog"]').click();
	await expect(center.locator('#agents-catalog [data-catalog-agent]').first()).toBeVisible();
	if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-catalog.png') });
});

test('an AI’s services: none yet, a few kinds to pick from; 加一家: the kinds it can drive as a gallery (grouped, found by name, pinyin or English, each tile’s words inside it); one added with its key (never shown back), what it speaks found; the other AIs not given it', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 860 });
	const stand = await fakeService({ name: '本机的', models: ['m-1', 'm-2'], key: 'sk-config-center-test' });
	try {
		const center = await openCenter(page);
		await choose(center, 'pi');
		const services = center.getByTestId('agent-services-pi');
		// None yet: its own setting, a line on what a service is, the most used kinds.
		await expect(services.locator('[data-agent-service] strong')).toHaveText(['pi 自己的设置（~/.pi）']);
		await expect(services.getByTestId('services-empty')).toContainText('填一次 key');
		await expect(services.locator('[data-quick-pick]')).toHaveCount(5);
		// 「＋ 加一家」 the last row of the list, not a black button above it.
		await expect(services.locator('[data-add-service]')).toBeVisible();
		await services.getByRole('button', { name: '加一家' }).click();
		const gallery = services.getByTestId('service-gallery');
		await expect(gallery.locator('[data-provider-group] h4')).toHaveText(['国内', '国外', '中转', '本机和其他']);
		await expect(gallery.getByRole('listitem', { name: 'DeepSeek', exact: true })).toBeVisible();
		// Each its maker's logo, in its own colours.
		await expect(gallery.locator('[data-provider="openai"] svg')).toHaveCount(1);
		await expect(gallery.locator('[data-provider="siliconflow"] svg')).toHaveCount(1);
		// Every tile as high as the others, its name and address inside it (not spilled over the next row).
		const tiles = await gallery.locator('[data-provider]').evaluateAll((all) =>
			all.map((tile) => {
				const box = tile.getBoundingClientRect();
				const text = tile.querySelector('[data-tile-text]')!.getBoundingClientRect();
				return { id: tile.getAttribute('data-provider'), height: Math.round(box.height), inside: text.top >= box.top && text.bottom <= box.bottom && text.left >= box.left && text.right <= box.right };
			}),
		);
		expect(tiles.filter((tile) => !tile.inside)).toEqual([]);
		expect(new Set(tiles.map((tile) => tile.height)).size).toBe(1);
		if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-services.png') });

		const search = gallery.getByRole('textbox', { name: '搜索模型服务商' });
		const found = gallery.getByRole('listitem');
		// By pinyin, by English, by its other names.
		await search.fill('qianwen');
		await expect(found).toHaveCount(2);
		await search.fill('gemini');
		await expect(found).toHaveAttribute('data-provider', 'gemini');
		await search.fill('豆包');
		await expect(found).toHaveAttribute('data-provider', 'volcengine');
		await search.fill('月之暗面');
		await expect(found).toHaveCount(2);
		await search.fill('没有这家');
		await expect(found).toHaveCount(0);
		await expect(gallery).toContainText('没有找到「没有这家」');
		// A kind chosen: its form, its address and where its key is got said.
		await search.fill('kimi');
		await gallery.getByRole('listitem', { name: 'Kimi（月之暗面）' }).click();
		const form = services.getByTestId('service-form');
		// The key first; its address filled in, under 更多.
		await expect(form.getByLabel('API key')).toBeFocused();
		await expect(form.getByRole('link', { name: '去哪里拿 key' })).toHaveAttribute('href', 'https://platform.moonshot.cn/console/api-keys');
		await expect(form.getByLabel('接口地址', { exact: true })).toBeHidden();
		await form.locator('[data-fold-trigger="service-more"]').click();
		await expect(form.getByLabel('接口地址', { exact: true })).toHaveValue('https://api.moonshot.cn/v1');
		await form.getByRole('button', { name: '取消' }).click();

		// Another address (one on this machine): tried and saved; what it speaks found, the models it lists.
		await services.getByRole('button', { name: '加一家' }).click();
		await gallery.getByRole('listitem', { name: '其他地址' }).click();
		await form.getByLabel('名字').fill('本机的');
		await form.getByLabel('接口地址').fill(stand.base);
		await form.getByLabel('API key').fill('sk-config-center-test');
		await form.getByRole('button', { name: '保存' }).click();
		await expect(services.locator('.ai-sheet-result').last()).toHaveText('已保存「本机的」：pi 的模型菜单里就有它。');
		const one = services.locator('[data-service]');
		await expect(one).toHaveCount(1);
		await expect(one.locator('[data-speaks]')).toHaveText(['Chat']);
		await expect(one.locator('[data-model-count]')).toHaveText('目录 2 个模型');
		// Tried at once once saved: it answers.
		await expect(one.locator('span[data-tone]')).toHaveText('测过能用');
		await expect(services.getByTestId('services-empty')).toHaveCount(0);
		expect(saved().aiServices.services[0]).toMatchObject({ name: '本机的', apiKey: 'sk-config-center-test', models: ['m-1', 'm-2'], protocols: { chat: true, responses: false, anthropic: false }, kinds: ['pi'] });
		// Opened: its models (listed by it, none typed), each shown in the menu or not; its model tried there.
		await one.getByRole('button', { name: '展开 本机的' }).click();
		await expect(one.locator('[data-model-part="catalog"]')).toContainText('目录（它列出的）· 2');
		await expect(one.locator('[data-model-part="typed"]')).toContainText('手填 · 0');
		await expect(one.getByRole('switch', { name: '在模型菜单里显示 m-2' })).toBeChecked();
		await one.getByRole('button', { name: '测一下 本机的 的 m-1' }).click();
		await expect(one.locator('[data-test-result]')).toHaveText('m-1 能用：回答了「好（m-1）」');
		await expect(one.locator('span[data-tone]')).toHaveText('测过能用');
		// The key: never on the page; 改 (its ⋯) shows it is there.
		await serviceMenu(one, '本机的', '改');
		await expect(form.getByLabel('API key')).toHaveValue('');
		await expect(form.getByLabel('API key')).toHaveAttribute('placeholder', '已保存（不改就留空）');
		await form.getByRole('button', { name: '取消' }).click();
		expect(await page.content()).not.toContain('sk-config-center-test');

		// pi's new conversations on it: its radio dot clicked (no button for it, no black one on the page); back on its own
		// setting the same way. Claude Code and OpenCode not given it (added for pi).
		const piServices = services;
		await expect(piServices.locator('[data-agent-service] strong')).toHaveText(['pi 自己的设置（~/.pi）', '本机的']);
		expect(await blackButtons(center.locator('[data-config-pane="pi"]'))).toEqual([]);
		await expect(piServices.getByRole('radio', { name: '新对话用 pi 自己的设置（~/.pi）' })).toHaveAttribute('aria-checked', 'true');
		await piServices.getByRole('radio', { name: '新对话用 本机的' }).click();
		await expect(piServices.getByRole('radio', { name: '新对话用 本机的' })).toHaveAttribute('aria-checked', 'true');
		await expect(piServices.getByRole('radio', { name: '新对话用 pi 自己的设置（~/.pi）' })).toHaveAttribute('aria-checked', 'false');
		await expect(piServices.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
		await expect(standing(center, 'pi')).toHaveText('能用');
		expect(saved().aiServices.last.pi).toEqual({ service: saved().aiServices.services[0].id });
		await piServices.getByRole('radio', { name: '新对话用 pi 自己的设置（~/.pi）' }).click();
		await expect(piServices.getByRole('radio', { name: '新对话用 pi 自己的设置（~/.pi）' })).toHaveAttribute('aria-checked', 'true');
		await expect.poll(() => saved().aiServices.last.pi).toEqual({ service: 'pi-own' });
		await piServices.getByRole('radio', { name: '新对话用 本机的' }).click();
		await expect.poll(() => saved().aiServices.last.pi).toEqual({ service: saved().aiServices.services[0].id });
		// Its ⋯: 改, 刷新模型, 测一下, 删掉 (Chat, its one API for pi among three, said as a tag).
		await one.getByRole('button', { name: '本机的 的更多操作' }).click();
		await expect(page.getByRole('menuitem')).toHaveText(['改', '刷新模型', '测一下', '删掉']);
		if (shots) await page.locator('#settings-dialog').screenshot({ path: join(shots, 'config-center-service-menu.png') });
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menuitem')).toHaveCount(0);
		await expect(center).toBeVisible();
		await choose(center, 'claude');
		await expect(center.getByTestId('agent-services-claude').locator('[data-agent-service] strong')).toHaveText(['Claude 账号']);
		await expect(center.getByTestId('agent-services-claude').getByTestId('services-empty')).toBeVisible();
	} finally {
		await stand.close();
	}
});

test('opened for an AI (the welcome’s ways to connect): that one chosen at the left, its card pointed at', async ({ page, request, context }) => {
	// pi's new conversations on a service deleted since: the welcome offers the ways to connect.
	writeFileSync(settingsFile(), JSON.stringify({ aiServices: { services: [], last: { pi: { service: 'svc-gone' } } } }));
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const welcome = page.locator('#side-ai .ai-welcome');
	await welcome.getByRole('radio', { name: 'pi' }).click();
	const center = page.locator('#settings-dialog #config-center');

	// openSettings('ai-models', 'deepseek', true): DeepSeek chosen, its sign-in begun.
	const opened = context.waitForEvent('page');
	await welcome.getByRole('button', { name: /^用 DeepSeek 账号登录/u }).click();
	await expect(row(center, 'deepseek-harness').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(center.getByTestId('deepseek-account')).toBeVisible();
	await expect(center.getByTestId('models-opencode')).toBeHidden();
	await opened;
	await page.keyboard.press('Escape');

	// 我有 API key: pi's (the AI the welcome is for) services, its gallery open; pi says its service is gone.
	await welcome.getByRole('button', { name: /^我有 API key/u }).click();
	await expect(row(center, 'pi').locator('[data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(center.getByTestId('agent-services-pi')).toHaveClass(/is-pointed/u);
	await expect(center.getByTestId('agent-services-pi').getByTestId('service-gallery')).toBeVisible();
	await expect(standing(center, 'pi')).toHaveText('服务已删掉');
});

test('many AIs: found by a search; one connected from the registry shown with what it says of itself', async ({ page }) => {
	writeFileSync(
		settingsFile(),
		JSON.stringify({
			agents: {
				on: ['claude', 'codex', 'gemini'],
				list: [
					{ id: 'gemini', name: 'Gemini CLI', acp: 'npx --yes @example/gemini-acp@1.0.0', description: 'Google 的编程 AI（测试）', repository: 'https://example.org/gemini' },
					{ id: 'cline', name: 'Cline', acp: 'npx --yes @example/cline@1.0.0' },
				],
			},
		}),
	);
	const center = await openCenter(page);
	await expect(center.locator('#agents-list > li strong')).toHaveText(['OpenCode', 'DeepSeek', 'pi', 'Claude Code', 'Codex', 'Gemini CLI', 'Cline']);
	await expect(standing(center, 'gemini')).toHaveText('能用');
	await expect(standing(center, 'cline')).toHaveText('没打开');
	const search = center.getByRole('textbox', { name: '搜索 AI' });
	await search.fill('gem');
	await expect(center.locator('#agents-list > li strong')).toHaveText(['Gemini CLI']);
	await choose(center, 'gemini');
	const gemini = center.locator('[data-config-pane="gemini"]');
	// What it says of itself, in a line under its name.
	await expect(gemini.locator('header [data-about]')).toHaveText('Google 的编程 AI（测试）');
	await expect(gemini.getByRole('link', { name: 'https://example.org/gemini' })).toBeVisible();
	await search.fill('没有这个');
	await expect(center.locator('#agents-list > li')).toHaveCount(0);
	await expect(center).toContainText('没有找到「没有这个」');
});

test('a narrow window: the list above, what is chosen under it', async ({ page }) => {
	// Opened at the usual size (the workspace's menu is in the left column, hidden in a narrow window), then narrowed.
	const center = await openCenter(page);
	await page.setViewportSize({ width: 620, height: 900 });
	const list = await center.locator('aside').boundingBox();
	const shown = await center.locator('[data-config-pane="opencode"]').boundingBox();
	expect(list && shown && list.y + list.height <= shown.y).toBe(true);
	// Nothing wider than the dialog.
	const overflow = await page.locator('#settings-ai-models').evaluate((section) => section.scrollWidth - section.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
	// Chosen: its settings, under the list, scrolled to.
	await choose(center, 'pi');
	await expect(center.getByTestId('agent-services-pi')).toBeVisible();
	await expect(center.locator('[data-config-pane="pi"] h3')).toBeInViewport();
	if (shots) await page.screenshot({ path: join(shots, 'config-center-narrow.png'), fullPage: false });
});

test('设置 › 通用 › AI › 新对话默认用 (no 通用 of its own under the AIs): those in the panel to choose from; one chosen, kept, and the panel on it now', async ({ page }) => {
	await openCenter(page);
	const dialog = page.locator('#settings-dialog');
	await dialog.locator('nav [data-section="general"]').click();
	const general = dialog.locator('#settings-page-general #settings-ai-general');
	const picker = general.getByRole('radiogroup', { name: '新对话默认用' });
	// The tests turn on Claude Code and Codex, and the default is the first of them (the tests'); pi always there.
	await expect(picker.getByRole('radio')).toHaveText(['pi', 'Claude', 'Codex']);
	// 便宜的模型 beside it (chosen in 自动帮你做).
	await expect(general.locator('#agents-cheap-model #ai-cheap-model-go')).toBeVisible();
	await picker.getByRole('radio', { name: 'Codex' }).click();
	await expect(general.locator('#agents-status')).toContainText('已保存：新对话默认用 Codex');
	expect(saved().agents.panelDefault).toBe('codex');
	await expect(page.locator('.retainnote-toast')).toContainText('新对话默认用 Codex，AI 面板现在用它');
	await page.keyboard.press('Escape');
	await page.locator('#side-tab-ai').click();
	await expect(page.locator('#side-ai .ai-welcome-agent.is-on')).toHaveText('Codex');
});
