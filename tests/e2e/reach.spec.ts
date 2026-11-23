import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { qqStandIn } from '../../src/studio/server/notify/qq-stand-in.mjs';
import { openSettings, openStudio, resetFixture } from './studio.ts';

// 设置 › 连接 › QQ 和主动消息: the author's QQ bot, made by scanning a code or by its AppID and AppSecret typed, bound to
// the author's QQ, a test message sent. QQ is a stand-in on this machine (qq-stand-in.mjs), its addresses in the
// Studio's settings; the test server speaks to nothing else (localOnly).

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.studio-settings.json');
let qq: Awaited<ReturnType<typeof qqStandIn>>;

test.beforeEach(async () => {
	resetFixture();
	qq = await qqStandIn();
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	writeFileSync(settingsFile(), JSON.stringify({ ...kept, qqBot: { tokenBase: qq.base, apiBase: qq.base, portalBase: qq.base } }));
});

/** The bot let go (the Studio's server keeps it while it runs), the settings as they were. */
test.afterEach(async ({ page }) => {
	await page.evaluate(() => fetch('/api/retainnote/qq', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: false }) }));
	await page.evaluate(() => fetch('/api/retainnote/qq/login/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
	await qq.close();
	const kept = JSON.parse(readFileSync(settingsFile(), 'utf8'));
	delete kept.qqBot;
	delete kept.notify;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

test('QQ by its AppID and AppSecret: connected, the author bound by the code, a test message received; the secret never shown', async ({ page }) => {
	await openStudio(page);
	const shown = await openSettings(page, 'reach');
	await expect(shown.locator('#qq-state')).toContainText('还没有机器人');
	await expect(shown.locator('#qq-on')).toBeDisabled();
	await shown.locator('#qq-manual summary').click();
	await shown.locator('#qq-app-id').fill(qq.appId);
	await shown.locator('#qq-secret').fill(qq.secret);
	await shown.locator('#qq-save').click();
	await expect(shown.locator('#qq-state')).toHaveText('连接：已连接，还没绑定你的 QQ');
	await expect(shown.locator('#qq-on')).toBeChecked();
	await expect(shown.locator('#qq-secret')).toHaveValue('');
	await expect(shown.locator('#qq-secret')).toHaveAttribute('placeholder', '已设置（不改就空着）');
	expect(qq.state.identified).toHaveLength(1);
	expect(JSON.stringify(await page.evaluate(() => fetch('/api/retainnote/qq').then((response) => response.json())))).not.toContain(qq.secret);

	await shown.locator('#qq-pair').click();
	const code = (await shown.locator('#qq-pairing-code').textContent())!;
	expect(code).toMatch(/^\d{6}$/u);
	qq.say('the-author', `绑定 ${code}`);
	await expect(shown.locator('#qq-owner')).toBeVisible();
	await expect(shown.locator('#qq-state')).toHaveText('连接：已连接');
	await expect.poll(() => qq.state.sent.map((each) => each.openid)).toEqual(['the-author']);

	await shown.locator('#qq-test').click();
	await expect(shown.locator('#qq-status')).toHaveText('已发出，看看手机 QQ');
	await expect.poll(() => qq.state.sent.length).toBe(2);
	expect(qq.state.sent[1]).toMatchObject({ openid: 'the-author', msg_type: 2 });
	expect(qq.state.sent[1].text).toContain('RetainNote 测试消息');

	// 主动告诉你: always, 免打扰, a kind off — kept.
	await shown.locator('[role="radio"][data-always="true"]').click();
	await shown.locator('#notify-quiet').fill('23:00-07:00');
	await shown.locator('#notify-quiet').press('Enter');
	await shown.locator('[data-kind="found"]').click();
	await expect.poll(() => JSON.parse(readFileSync(settingsFile(), 'utf8')).notify).toMatchObject({ always: true, quiet: '23:00-07:00', kinds: { found: false } });
});

test('扫码登录: a QR code shown; scanned with phone QQ, the bot connected and the one who scanned its owner', async ({ page }) => {
	await openStudio(page);
	const shown = await openSettings(page, 'reach');
	await shown.locator('#qq-login-start').click();
	await expect(shown.locator('#qq-login svg')).toBeVisible();
	qq.scan('the-scanner');
	await expect(shown.locator('#qq-state')).toHaveText('连接：已连接');
	await expect(shown.locator('#qq-owner')).toBeVisible();
	await expect(shown.locator('#qq-login')).toHaveCount(0);
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).qqBot).toMatchObject({ on: true, appId: qq.appId, owner: 'the-scanner' });
});
