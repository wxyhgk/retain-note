import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote } from './retainnote.ts';

// The AI panel with nothing said yet (panel/Welcome.tsx, after codeg's welcome, kept short): a greeting; when the AI
// chosen can answer, a few lines of what to ask, made from the author's notes (server/ai/welcome-suggestions.mjs: put
// together from the titles, or made by a model: here the panel's stand-in AI, never a real one), each putting its
// sentence in the input, ↻ for others; the ways to connect one when it cannot.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
/** Where the lines a model made are kept (beside the conversations). */
const keptFile = () => join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, 'welcome-suggestions.json');
const pane = (page: Page) => page.locator('#side-ai');
const welcome = (page: Page) => pane(page).locator('.ai-welcome');
const ideas = (page: Page) => welcome(page).locator('.ai-welcome-idea');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const shots = process.env.E2E_WELCOME_SHOTS;

const clean = () => {
	rmSync(settingsFile(), { force: true });
	rmSync(keptFile(), { force: true });
};
test.beforeEach(clean);
test.afterEach(clean);

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(welcome(page)).toBeVisible();
}

test('an AI that can answer: a greeting and a few lines from the notes’ titles (no model: put together), the open page’s first; one’s sentence goes in the input; ↻ others', async ({ page }) => {
	await openAi(page);
	await expect(welcome(page).locator('.ai-welcome-title')).toHaveText(/^(早上好|下午好|晚上好)，想问点什么？$/u);
	// Kept short: no line of what the AI does, no cards, no tip.
	await expect(welcome(page).locator('.ai-welcome-lead, .ai-welcome-card, .ai-welcome-tip, .ai-welcome-bar')).toHaveCount(0);
	await expect(pane(page).locator('.ai-input-placeholder')).toHaveText('问点什么…');
	// Four lines, no model on the test server: put together from the titles, the open page's first.
	await expect(ideas(page)).toHaveCount(4);
	await expect(ideas(page).first()).toHaveText('总结《RetainNote…》');
	await expect(ideas(page).nth(1)).toHaveText('检查《RetainNote…》');
	for (const idea of await ideas(page).all()) await expect(idea).toHaveAttribute('data-source', 'composed');
	// The AIs there are, one click from another: the one in use named, the others by their logo.
	const pills = welcome(page).locator('.ai-welcome-agent');
	await expect(pills).toHaveCount(3);
	await expect(welcome(page).locator('.ai-welcome-agent.is-on')).toHaveText('Claude');
	await expect(welcome(page).locator('.ai-welcome-agent:not(.is-on)')).toHaveText(['', '']);
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-side.png') });
	// A line: its whole sentence in the input, the page it names a link to it (as @ makes one); nothing sent.
	await ideas(page).first().click();
	await expect(input(page)).toHaveText('总结一下RetainNote 测试夹具这一页讲了什么');
	await expect(input(page).locator('a[href="/blog/retainnote-fixture/"]')).toHaveText('RetainNote 测试夹具');
	await expect(welcome(page)).toBeVisible();
	// ↻: others in their place.
	const before = await ideas(page).allTextContents();
	const refreshed = page.waitForResponse((response) =>
		response.url().endsWith('/welcome/suggestions') && response.request().method() === 'POST' && response.request().postDataJSON().force);
	await welcome(page).getByRole('button', { name: '换一批' }).click();
	expect((await refreshed).ok()).toBe(true);
	await expect.poll(() => ideas(page).allTextContents()).not.toEqual(before);
	await expect(ideas(page)).toHaveCount(4);
	await welcome(page).getByRole('radio', { name: 'Codex' }).click();
	await expect(welcome(page).locator('.ai-welcome-agent.is-on')).toHaveText('Codex');
	await expect(pane(page).locator('.ai-model')).toHaveAttribute('title', /（Codex 运行）$/u);
});

test('made by the panel’s AI (turned on for the test, a stand-in): its lines in place of those put together, kept for the next time; ↻ asks it again; the page’s only of a free one (OpenCode)', async ({ page, request }) => {
	writeFileSync(settingsFile(), JSON.stringify({ welcomeSuggestions: { agent: true } }));
	await openAi(page);
	// Claude Code (it costs): the day's lines of it; the page's put together (not asked at each page).
	const paid = ['总结《RetainNote…》', '检查《RetainNote…》', '假 AI：理一理最近', '假 AI：接着聊'];
	await expect(ideas(page)).toHaveText(paid, { timeout: 30_000 });
	await expect(ideas(page).nth(0)).toHaveAttribute('data-source', 'composed');
	await expect(ideas(page).nth(2)).toHaveAttribute('data-source', 'agent');
	// Kept: opened again, there at once.
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await expect(ideas(page)).toHaveText(paid);
	await expect(ideas(page).nth(2)).toHaveAttribute('data-source', 'agent');
	// ↻: asked again (spinning meanwhile), its lines again.
	const again = welcome(page).getByRole('button', { name: '换一批' });
	await again.click();
	await expect(again).toBeEnabled({ timeout: 30_000 });
	await expect(ideas(page).nth(2)).toHaveText('假 AI：理一理最近');

	// OpenCode on its free model: the page's lines of it too.
	expect((await request.post('/api/retainnote/opencode/use', { data: {} })).ok()).toBe(true);
	await page.reload();
	await page.locator('#side-tab-ai').click();
	await welcome(page).getByRole('radio', { name: 'OpenCode' }).click();
	const made = ['假 AI：讲这页', '假 AI：挑错', '假 AI：理一理最近', '假 AI：接着聊'];
	await expect(ideas(page)).toHaveText(made, { timeout: 30_000 });
	for (const idea of await ideas(page).all()) await expect(idea).toHaveAttribute('data-source', 'agent');
	await ideas(page).first().click();
	await expect(input(page)).toHaveText('讲讲RetainNote 测试夹具的思路');
	await expect(input(page).locator('a[href="/blog/retainnote-fixture/"]')).toHaveCount(1);
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-agent.png') });
});

test('an AI that cannot answer yet (pi on a service deleted since): the ways to connect one first, each opening its setting (DeepSeek’s sign-in begun at once)', async ({ page, request, context }) => {
	// pi's new conversations on a service deleted since (not there).
	writeFileSync(settingsFile(), JSON.stringify({ aiServices: { services: [], last: { pi: { service: 'svc-gone' } } } }));
	await openAi(page);
	await welcome(page).getByRole('radio', { name: 'pi' }).click();
	const cards = welcome(page).locator('.ai-welcome-cards.is-connect .ai-welcome-card-title');
	await expect(cards).toHaveText(['免费用 OpenCode推荐', '用 DeepSeek 账号登录', '用 ChatGPT 或 Claude 账号', '我有 API key']);
	await expect(welcome(page).locator('.ai-welcome-lead')).toHaveText('先连上一个 AI，它才能回答你。选一种：');
	// What to ask is not offered while nothing could answer it.
	await expect(ideas(page)).toHaveCount(0);
	if (shots) await pane(page).screenshot({ path: join(shots, 'welcome-connect.png') });
	// One click: the DeepSeek card, pointed at, its sign-in begun (DeepSeek's page opened), not a second click there.
	const opened = context.waitForEvent('page');
	await welcome(page).getByRole('button', { name: /^用 DeepSeek 账号登录/u }).click();
	await expect(page.locator('#settings-dialog [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.getByTestId('deepseek-account')).toHaveClass(/is-pointed/u);
	await expect((await opened).getByRole('heading')).toHaveText('DeepSeek 登录（测试）');
	await expect(page.getByTestId('deepseek-account').getByRole('status').first()).toHaveText('在浏览器里登录你的 DeepSeek 账号；登录好了会自动回到这里。');
	await page.keyboard.press('Escape');
	// The sign-in given up (it goes on in the server, and a test after this one on the same server begins signed out).
	expect((await request.post('/api/retainnote/deepseek-account/cancel', { data: {} })).ok()).toBe(true);
	// 我有 API key: where pi's keys go (the AI the welcome is for), the kinds of service shown at once.
	await welcome(page).getByRole('button', { name: /^我有 API key/u }).click();
	await expect(page.getByTestId('agent-services-pi')).toHaveClass(/is-pointed/u);
	await expect(page.getByTestId('agent-services-pi').getByTestId('service-gallery')).toBeVisible();
	await page.keyboard.press('Escape');
	// 用 ChatGPT 或 Claude 账号: Claude Code chosen (its account), Codex one click from there (in the list: its page says
	// nothing of the other AI).
	await welcome(page).getByRole('button', { name: /^用 ChatGPT 或 Claude 账号/u }).click();
	await expect(page.locator('#settings-dialog [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('#agents-list li[data-agent="claude"] [data-config-key]')).toHaveAttribute('aria-current', 'true');
	await expect(page.getByTestId('models-claude')).toBeVisible();
	await expect(page.locator('[data-config-pane="claude"]')).not.toContainText('去 Codex 登录');
	await page.locator('#agents-list li[data-agent="codex"] [data-config-key]').click();
	await expect(page.getByTestId('models-codex')).toBeVisible();
});

test('the welcome mascot animates, stretches on click, sleeps when idle and wakes on input', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.clock.install();
	await openAi(page);
	const mascot = welcome(page).locator('.ai-mascot');
	const svg = mascot.locator('svg');
	await expect(svg).toHaveAttribute('viewBox', '596 701 1840 1149');
	await expect(svg.locator('path').first()).toBeAttached();
	const first = await svg.innerHTML();
	await expect.poll(async () => (await svg.innerHTML()) !== first).toBe(true);
	await mascot.click();
	await expect(mascot).toHaveAttribute('data-state', 'stretch');
	await expect(svg.locator('path').first()).toBeAttached();
	await page.clock.fastForward(1300);
	await expect(mascot).toHaveAttribute('data-state', 'typing');
	await page.clock.fastForward(61_000);
	await expect(mascot).toHaveAttribute('data-state', 'sleep');
	await expect(svg.locator('path').first()).toBeAttached();
	await page.keyboard.press('Shift');
	await expect(mascot).toHaveAttribute('data-state', 'typing');
});

test('the welcome mascot stays on its first frame with reduced motion', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.clock.install();
	await openAi(page);
	const svg = welcome(page).locator('.ai-mascot-stage svg');
	await expect(svg).toHaveAttribute('viewBox', '596 701 1840 1149');
	await expect(svg.locator('path').first()).toBeAttached();
	const first = await svg.innerHTML();
	await page.clock.runFor(700);
	expect((await svg.innerHTML()) === first).toBe(true);
});
