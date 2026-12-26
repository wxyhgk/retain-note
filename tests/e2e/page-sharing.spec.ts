import { expect, test, type Browser, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { connect } from 'node:net';
import { renderSVG } from 'uqr';
import { resetFixture, savedMarkdown, slug, writeArticle } from './retainnote';

const button = (page: Page, name: string) => page.locator('.rn-live').getByRole('button', { name, exact: true });
const field = (page: Page) => page.locator('.rn-source .ProseMirror');
const listen = (page: Page, errors: string[]) => {
	page.on('pageerror', error => errors.push(error.message));
	page.on('response', response => {
		if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/guest.')) errors.push(response.statusText());
	});
};

async function invite(page: Page, role: string) {
	await page.getByLabel('邀请权限').selectOption(role);
	await page.getByLabel('链接备注').fill('编辑小组');
	await button(page, '创建链接').click();
	await button(page, '复制链接').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	expect(url).toMatch(/^https:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/u);
	return url;
}

async function join(browser: Browser, url: string, name: string, errors: string[]) {
	const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1120, height: 768 } });
	listen(page, errors);
	await page.goto(url);
	await page.getByLabel('显示名称').fill(name);
	await button(page, '加入页面').click();
	await expect(field(page)).toContainText('一路向北');
	return page;
}

test('public IP invite uses its external port, QR and same-origin WSS while the test stays on loopback', async ({ page, browser }, info) => {
	resetFixture();
	writeArticle(slug, '---\ntitle: 公网协作\ndescription: 测试页面\n---\n一路向北\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	const errors: string[] = [];
	listen(page, errors);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	await expect(button(page, '局域网')).toHaveAttribute('aria-pressed', 'true');
	await button(page, '公网').click();
	const host = '203.0.113.27:8443';
	const address = page.getByLabel('公网访问地址');
	await address.fill('http://example.test');
	await button(page, '创建公网链接').click();
	await expect(page.locator('.rn-live [role=alert]')).toContainText('HTTPS');
	await expect(page.locator('.rn-link')).toHaveCount(0);
	await address.fill(host);
	await page.getByLabel('链接备注').fill('远程编辑');
	await page.getByLabel('邀请权限').selectOption('edit');
	await button(page, '创建公网链接').click();
	await expect(address).toHaveValue('https://' + host + '/');
	await button(page, '复制链接').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	expect(url).toMatch(/^https:\/\/203\.0\.113\.27:8443\/#[-\w]{43}$/u);
	await button(page, '二维码').click();
	await expect(page.locator('.rn-qr')).toHaveAttribute('src', 'data:image/svg+xml,' + encodeURIComponent(renderSVG(url)));
	await button(page, '二维码').click();
	await page.screenshot({ path: info.outputPath('public-invite.png') });
	const port = Number((await page.locator('.rn-public').innerText()).match(/TCP (\d+)/u)?.[1]);
	// The guest listener uses an OS-assigned port, separate from the E2E server.
	expect(port).toBeGreaterThan(0);
	expect(port).not.toBe(4321);
	// Map only this reserved test IP to the isolated TLS port. No DNS lookup or external socket.
	const proxy = createServer((req, res) => res.writeHead(403).end());
	proxy.on('connect', (req, socket, head) => {
		if (req.url !== host) return socket.destroy();
		const upstream = connect(port, '127.0.0.1', () => {
			socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
			if (head.length) upstream.write(head);
			upstream.pipe(socket).pipe(upstream);
		});
		upstream.on('error', () => socket.destroy());
		socket.on('error', () => upstream.destroy());
		socket.on('close', () => upstream.destroy());
	});
	proxy.listen(0, '127.0.0.1');
	await once(proxy, 'listening');
	const bound = proxy.address();
	if (!bound || typeof bound === 'string') throw new Error('Test proxy unavailable');
	const guest = await browser.newPage({ ignoreHTTPSErrors: true, proxy: { server: 'http://127.0.0.1:' + bound.port } });
	try {
		listen(guest, errors);
		await guest.goto(url);
		await guest.getByLabel('显示名称').fill('远程访客');
		await button(guest, '加入页面').click();
		await expect(field(guest)).toContainText('一路向北');
		expect(await guest.evaluate(async () => (await fetch('/api/retainnote/articles')).status)).toBe(404);
		await field(guest).click();
		await guest.keyboard.press('Control+Home');
		await guest.keyboard.insertText('远程修改');
		await expect.poll(savedMarkdown).toContain('远程修改一路向北');
		page.once('dialog', dialog => dialog.accept());
		await button(page, '撤销链接').click();
		await expect(guest.getByText('已离开协作')).toBeVisible();
		await expect(address).toBeEditable();
		expect(errors).toEqual([]);
	} finally {
		await guest.close();
		proxy.close();
	}
});

test('owner and guest edit, discuss a selection, change permissions, revoke access and reopen the local note', async ({ page, browser }, info) => {
	page.setDefaultTimeout(8000);
	const errors: string[] = [];
	listen(page, errors);
	resetFixture();
	writeArticle(slug, '---\ntitle: 城市散步计划\ntags: [内部标签]\n---\n一路向北，到公园走走。\n\n## 路线\n\n- [ ] 查看天气\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await page.screenshot({ path: info.outputPath('invite.png') });
	await page.getByRole('button', { name: /进入协作编辑/u }).click();
	const guest = await join(browser, url, '云舟', errors);
	for (const colorScheme of ['dark', 'light'] as const) {
		await guest.emulateMedia({ colorScheme });
		await expect(guest.locator('.rn-live')).toHaveCSS('color-scheme', colorScheme);
		await expect(field(guest)).toContainText('一路向北');
	}
	guest.setDefaultTimeout(8000);
	await expect(page.locator('.rn-avatar')).toHaveCount(2);
	await field(guest).click();
	await guest.keyboard.press('Control+Home');
	await guest.keyboard.insertText('清晨，');
	await expect(field(page)).toContainText('清晨，一路向北');
	await expect.poll(savedMarkdown).toContain('清晨，一路向北');
	await expect(page.locator('.rn-caret span')).toHaveAttribute('data-member', '云舟');
	await guest.keyboard.press('Control+Home');
	await guest.keyboard.press('Shift+End');
	await button(guest, '建议').click();
	await guest.getByLabel('建议改为').fill('傍晚，一路向北，到公园走走。');
	await guest.locator('textarea[aria-label="发表评论"]').fill('@所有者 避开早高峰。');
	await button(guest, '发表评论').click();
	await expect(page.locator('.rn-badge')).toHaveText('1');
	await button(page, '讨论').click();
	await expect(page.locator('.rn-topic')).toContainText('避开早高峰');
	await page.screenshot({ path: info.outputPath('comments.png') });
	await button(page, '点赞').click();
	await expect(button(guest, '点赞')).toContainText('1');
	await page.locator('.rn-topic textarea').fill('赞成');
	await button(page, '回复').click();
	await expect(guest.locator('.rn-topic')).toContainText('赞成');
	await button(page, '采纳建议').click();
	await expect(field(guest)).toContainText('傍晚，一路向北');
	await page.locator('#share-page').click();
	await page.getByLabel('更改链接权限').selectOption('view');
	await expect(field(guest)).toHaveAttribute('contenteditable', 'false');
	await guest.setViewportSize({ width: 360, height: 740 });
	await button(guest, '关闭侧栏').click();
	await button(guest, '阅读').click();
	await expect(guest.locator('.rn-read h2')).toHaveText('路线');
	await guest.screenshot({ path: info.outputPath('mobile.png') });
	await button(guest, '在线成员').click();
	await button(guest, '申请编辑权限').click();
	await button(page, '允许编辑').click();
	await expect(field(guest)).toHaveAttribute('contenteditable', 'true');
	await expect(guest.locator('.rn-read h2')).toHaveText('路线');
	await button(guest, '关闭侧栏').click();
	await button(guest, '正文').click();
	await expect(field(guest)).toBeEditable();
	page.once('dialog', dialog => dialog.accept());
	await button(page, '撤销链接').click();
	await expect(guest.getByText('已离开协作')).toBeVisible();
	await expect(guest.locator('.rn-source')).toHaveCount(0);
	await button(page, '关闭共享窗口').click();
	await expect(page.locator('dialog.rn-dialog')).toHaveCount(0);
	await expect.poll(savedMarkdown).toContain('tags: [内部标签]\n---\n傍晚，一路向北');
	await guest.close();
	expect(errors).toEqual([]);
});

test('offline changes converge with a second writer, undo stays local, history restores and read-only users can select and discuss', async ({ page, browser }) => {
	page.setDefaultTimeout(10000);
	const errors: string[] = [];
	listen(page, errors);
	resetFixture();
	writeArticle(slug, '---\ntitle: 再出发\ndescription: 同行笔记\n---\n一路向北\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await page.getByRole('button', { name: /进入协作编辑/u }).click();
	const guest = await browser.newPage({ ignoreHTTPSErrors: true });
	guest.setDefaultTimeout(10000);
	listen(guest, errors);
	await guest.addInitScript(() => {
		const Original = WebSocket;
		let active: WebSocket;
		window.WebSocket = class extends Original {
			constructor(url: string | URL) {
				super(url);
				active = this;
			}
		};
		window.addEventListener('offline-test', () => active.close());
	});
	await guest.goto(url);
	await guest.getByLabel('显示名称').fill('读者');
	await button(guest, '加入页面').click();
	await expect(field(guest)).toContainText('一路向北');
	await field(guest).click();
	await guest.keyboard.press('Control+Home');
	await guest.context().setOffline(true);
	await guest.evaluate(() => window.dispatchEvent(new Event('offline-test')));
	await expect(guest.getByText(/重新连接前/u)).toBeVisible();
	await guest.keyboard.insertText('甲');
	await field(page).click();
	await page.keyboard.press('Control+Home');
	await page.keyboard.insertText('乙');
	await expect.poll(savedMarkdown).toContain('乙一路向北');
	await guest.context().setOffline(false);
	// Concurrent inserts at the same Y.Text position may be ordered either way by the client IDs.
	await expect(field(guest)).toHaveText(/^(?:乙甲|甲乙)一路向北/u);
	await expect(field(page)).toHaveText((await field(guest).textContent())!);
	await button(guest, '撤销').click();
	await expect(field(page)).toContainText('乙一路向北');
	await expect.poll(savedMarkdown).not.toContain('甲');
	await button(page, '活动记录').click();
	await button(page, '历史版本').click();
	await page.locator('button.rn-record').last().click();
	await expect(page.locator('.rn-read')).toHaveText('一路向北');
	page.once('dialog', dialog => dialog.accept());
	await button(page, '恢复此版本').click();
	await expect(field(guest)).not.toContainText('乙');
	await page.locator('#share-page').click();
	await page.getByLabel('更改链接权限').selectOption('comment');
	await expect(field(guest)).toHaveAttribute('contenteditable', 'false');
	const line = field(guest).locator('p').first();
	await line.selectText();
	await button(guest, '评论').click();
	await expect(guest.locator('.rn-message blockquote')).toHaveText('一路向北');
	await guest.locator('.rn-message textarea').fill('可以');
	await button(guest, '发表评论').click();
	await expect(page.locator('.rn-annotation')).toHaveText('一路向北');
	await page.locator('.rn-annotation').click();
	await button(page, '解决讨论').click();
	await guest.getByLabel('筛选讨论').selectOption('resolved');
	await expect(guest.locator('.rn-topic')).toContainText('可以');
	await button(guest, '重新打开').click();
	await expect(page.locator('.rn-topic')).toContainText('可以');
	await page.locator('#share-page').click();
	await page.getByLabel('更改链接权限').selectOption('edit');
	await expect(field(guest)).toHaveAttribute('contenteditable', 'true');
	await field(guest).click();
	await guest.keyboard.press('Control+Home');
	await guest.context().setOffline(true);
	await guest.evaluate(() => window.dispatchEvent(new Event('offline-test')));
	await expect(guest.getByText(/重新连接前/u)).toBeVisible();
	await guest.keyboard.insertText('未发送的文字');
	await page.getByLabel('更改链接权限').selectOption('view');
	await expect(page.getByLabel('更改链接权限')).toHaveValue('view');
	await guest.context().setOffline(false);
	await expect(guest.getByLabel('未同步草稿')).toHaveValue(/未发送的文字/u);
	expect(savedMarkdown()).not.toContain('未发送的文字');
	page.once('dialog', dialog => dialog.accept());
	await button(page, '全部撤销').click();
	await expect(guest.getByText('已离开协作')).toBeVisible();
	await guest.close();
	expect(errors).toEqual([]);
});

test('rich shared page in the existing note column, safe content, Markdown mode and guest formatting', async ({ page, browser }, info) => {
	resetFixture();
	const source = '一路向北\n\n## 路线\n\n- [ ] 查看天气\n\n**早上** 看日出\n\n![测试图片](https://invalid.example/image.png)\n\n\x60\x60\x60app\n<iframe src="https://invalid.example/"></iframe>\n\x60\x60\x60\n';
	writeArticle(slug, '---\ntitle: 旅行记录\ndescription: 共同编写\n---\n' + source);
	const errors: string[] = [];
	listen(page, errors);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await page.getByRole('button', { name: /进入协作编辑/u }).click();
	await expect(page.locator('dialog.rn-dialog[open]')).toHaveCount(0);
	await expect(page.locator('.editor-panel > [data-page-share] .rn-source .ProseMirror')).toBeVisible();
	await expect(page.locator('.editor-panel .rn-live .rn-title')).toHaveCount(0);
	await expect(page.locator('.editor-panel .rn-live header .rn-toolbar')).toBeVisible();
	await expect(page.locator('#crepe-editor')).not.toBeVisible();
	const guest = await join(browser, url, '晚风', errors);
	try {
		await expect(field(guest).locator('h2')).toHaveText('路线');
		await expect(field(guest).locator('strong')).toHaveText('早上');
		await expect(field(guest).locator('img, iframe, script')).toHaveCount(0);
		await guest.screenshot({ path: info.outputPath('rich-guest.png') });
		await page.screenshot({ path: info.outputPath('rich-owner.png') });
		await field(guest).getByRole('checkbox').click();
		await expect(field(page).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
		await expect.poll(savedMarkdown).toContain(source.replace('[ ]', '[x]'));
		await button(guest, '切换至 Markdown').click();
		await expect(guest.locator('.rn-source .cm-content')).toContainText('## 路线');
		await button(guest, '切换至富文本').click();
		await expect(field(guest).locator('h2')).toHaveText('路线');
		await field(guest).locator('p').first().selectText();
		await button(guest, '粗体').click();
		await expect(field(page).locator('strong').first()).toHaveText('一路向北');
		await expect.poll(savedMarkdown).toContain('**一路向北**');
		await guest.setViewportSize({ width: 340, height: 740 });
		await guest.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
		expect(await guest.locator('.rn-work').evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
		await guest.screenshot({ path: info.outputPath('rich-dark-narrow.png') });
		await button(page, '关闭共享窗口').click();
		await expect(page.locator('#crepe-editor')).toBeVisible();
		expect(errors).toEqual([]);
	} finally { await guest.close(); }
});
