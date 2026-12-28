import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { connect } from 'node:net';
import { renderSVG } from 'uqr';
import { resetFixtureFolder, savedMarkdown, slug, writeArticle, writeFixtureFile } from './retainnote';

const button = (page: Page, name: string) => page.locator('.rn-live').getByRole('button', { name, exact: true });
const field = (page: Page) => page.locator('#crepe-editor .milkdown > .ProseMirror, .rn-source .milkdown > .ProseMirror');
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

// Not left shared for the tests after.
test.afterEach(resetFixtureFolder);

test('public IP invite uses its external port, QR and same-origin WSS while the test stays on loopback', async ({ page, browser }, info) => {
	await resetFixtureFolder();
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
	await resetFixtureFolder();
	writeArticle(slug, '---\ntitle: 城市散步计划\ndescription: 规划沿途景点\npubDate: 2026-12-25\ntags: [内部标签]\n---\n一路向北，到公园走走。\n\n## 路线\n\n- [ ] 查看天气\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await page.screenshot({ path: info.outputPath('invite.png') });
	await button(page, '关闭共享窗口').click();
	const guest = await join(browser, url, '云舟', errors);
	for (const colorScheme of ['dark', 'light'] as const) {
		await guest.emulateMedia({ colorScheme });
		await expect(guest.locator('.rn-work')).toHaveCSS('color-scheme', colorScheme);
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
	await button(guest, '讨论').click();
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
	await expect(field(guest).locator('h2')).toHaveText('路线');
	await guest.screenshot({ path: info.outputPath('mobile.png') });
	await button(guest, '在线成员').click();
	await button(guest, '申请编辑权限').click();
	await button(page, '允许编辑').click();
	await expect(field(guest)).toHaveAttribute('contenteditable', 'true');
	await expect(field(guest).locator('h2')).toHaveText('路线');
	await button(guest, '关闭侧栏').click();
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
	await resetFixtureFolder();
	writeArticle(slug, '---\ntitle: 再出发\ndescription: 同行笔记\n---\n一路向北\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await button(page, '关闭共享窗口').click();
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
	await field(page).locator('p').first().click();
	await page.keyboard.press('Home');
	await page.keyboard.insertText('乙');
	await expect.poll(savedMarkdown).toContain('乙一路向北');
	await guest.context().setOffline(false);
	// Concurrent inserts at the same Y.Text position may be ordered either way by the client IDs.
	await expect(field(guest)).toHaveText(/^(?:乙甲|甲乙)一路向北/u);
	await expect(field(page)).toHaveText((await field(guest).textContent())!);
	await field(guest).press('Control+z');
	await expect(field(page)).toContainText('乙一路向北');
	await expect.poll(savedMarkdown).not.toContain('甲');
	await button(page, '在线成员').click();
	await button(page, '活动记录').click();
	await button(page, '历史版本').click();
	await page.locator('button.rn-record').last().click();
	await expect(page.locator('.rn-read')).toHaveText('一路向北');
	page.once('dialog', dialog => dialog.accept());
	await button(page, '恢复此版本').click();
	await expect(field(guest)).not.toContainText('乙');
	await page.locator('#share-page').click();
	await page.getByLabel('更改链接权限').selectOption('comment');
	await button(page, '关闭共享窗口').click();
	await expect(field(guest)).toHaveAttribute('contenteditable', 'false');
	const line = field(guest).locator('p').first();
	await line.selectText();
	await button(guest, '讨论').click();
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

test('sharing keeps the native note editor mounted, guests use Milkdown with safe content and formatting', async ({ page, browser }, info) => {
	await resetFixtureFolder();
	writeFixtureFile('img/trip.png', readFileSync(new URL('./fixtures/plot.png', import.meta.url)));
	const source = '一路向北\n\n## 路线\n\n- [ ] 查看天气\n\n**早上** 看日出\n\n![测试图片](./img/trip.png)\n\n\x60\x60\x60app\n<iframe src="https://invalid.example/"></iframe>\n\x60\x60\x60\n';
	writeArticle(slug, '---\ntitle: 旅行记录\npubDate: 2026-12-25\ndescription: 共同编写\n---\n' + source);
	const errors: string[] = [];
	listen(page, errors);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	const native = await field(page).elementHandle();
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await button(page, '关闭共享窗口').click();
	await expect(page.locator('dialog.rn-dialog[open]')).toHaveCount(0);
	await expect(field(page)).toBeVisible();
	expect(await native!.evaluate(element => element.isConnected)).toBeTruthy();
	await expect(page.locator('.rn-source, .rn-toolbar, .rn-work, .rn-title, .rn-enter')).toHaveCount(0);
	await expect(page.locator('[data-page-share] + #share-page')).toBeVisible();
	const guest = await join(browser, url, '晚风', errors);
	try {
		await expect(field(guest).locator('h2')).toHaveText('路线');
		await expect(field(guest).locator('strong')).toHaveText('早上');
		await expect(guest.locator('.rn-work #article-title-input')).toHaveValue('旅行记录');
		await expect(field(guest).locator('iframe, script, details.rn-embed, .rn-attachment')).toHaveCount(0);
		await expect(field(guest).locator('.pm-figure-caption')).toHaveValue('测试图片');
		const image = field(guest).locator('.pm-figure img').first();
		await image.scrollIntoViewIfNeeded();
		await expect(image).toHaveAttribute('src', /^data:image\/webp;base64,/);
		await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
		await expect(field(guest).locator('.cm-content')).toContainText('invalid.example');
		await expect(field(guest).locator('.figure-label')).toHaveText(await field(page).locator('.figure-label').innerText());
		for (const item of ['p', 'h2', '.milkdown-list-item-block', '.pm-figure-caption', '.cm-content']) {
			const style = (p: Page) => field(p).locator(item).first().evaluate(node => {
				const { fontSize, fontFamily, lineHeight, fontWeight, color } = getComputedStyle(node);
				return { fontSize, fontFamily, lineHeight, fontWeight, color };
			});
			expect(await style(guest), item).toEqual(await style(page));
		}
		// Compare the document itself at the same usable width. The owner's
		// workspace columns and private properties are outside this surface.
		await guest.mouse.move(3, 3);
		const width = await page.locator('.article-columns > .editor-panel .editor-scroll').first().evaluate(el => el.clientWidth);
		await guest.setViewportSize({ width, height: 950 });
		const layout = (p: Page) => field(p).evaluate(root => {
			const base = root.getBoundingClientRect();
			return [...root.querySelectorAll(':scope > p:not(:empty), h2, .milkdown-list-item-block, .pm-figure img, .pm-figure-caption, .cm-content')].map(node => {
				const rect = node.getBoundingClientRect();
				return [node.tagName, ...[rect.left - base.left, rect.top - base.top, rect.width, rect.height].map(Math.round)];
			});
		});
		await expect.poll(() => layout(guest)).toEqual(await layout(page));
		const titleStyle = (p: Page) => p.locator('#article-title-input').evaluate(el => {
			const { fontSize, fontFamily, fontWeight, lineHeight, color } = getComputedStyle(el);
			return { fontSize, fontFamily, fontWeight, lineHeight, color, width: el.clientWidth };
		});
		expect(await titleStyle(guest)).toEqual(await titleStyle(page));
		await expect(field(guest).locator('.language-button').first()).toHaveCSS('opacity', '1');
		await guest.screenshot({ path: info.outputPath('rich-guest.png') });
		await page.screenshot({ path: info.outputPath('rich-owner.png') });
		await field(guest).locator('.milkdown-list-item-block .label').first().click();
		await expect(field(guest).locator('.milkdown-list-item-block .label.checked')).toBeVisible();
		await expect(field(page).locator('.milkdown-list-item-block .label.checked')).toBeVisible();
		await expect.poll(savedMarkdown).toContain(source.replace('[ ]', '[x]'));
		await field(guest).locator('p').first().click();
		await guest.keyboard.press('Home');
		await guest.keyboard.press('Shift+End');
		await expect.poll(() => guest.evaluate(() => getSelection()?.toString())).toBe('一路向北');
		await expect(field(page).locator('p').first().locator('span[style*="background-color"]:not([data-member])')).toHaveText(['一路向北']);
		await guest.keyboard.press('Control+b');
		await expect(field(guest).locator('strong')).toHaveText(['一路向北', '早上']);
		await expect(field(page).locator('strong').first()).toHaveText('一路向北');
		await expect.poll(savedMarkdown).toContain('**一路向北**');
		await field(guest).press('Control+z');
		await expect(field(guest).locator('strong')).toHaveText(['早上']);
		await expect(field(page).locator('strong')).toHaveText(['早上']);
		await expect(field(guest).locator('.milkdown-list-item-block .label.checked')).toBeVisible();
		await expect.poll(savedMarkdown).toContain(source.replace('[ ]', '[x]'));
		await guest.keyboard.press('ArrowRight');
		await guest.locator('.rn-title').click();
		await expect.poll(() => guest.evaluate(() => getSelection()?.toString())).toBe('');
		await guest.setViewportSize({ width: 340, height: 740 });
		await guest.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
		for (const area of ['.rn-work', '.rn-paper', '.rn-source']) {
			expect(await guest.locator(area).evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
		}
		await guest.screenshot({ path: info.outputPath('rich-dark-narrow.png') });
		await page.locator('#share-page').click();
		await page.keyboard.press('Escape');
		await expect(page.locator('dialog.rn-dialog')).toHaveCount(0);
		expect(await native!.evaluate(element => element.isConnected)).toBeTruthy();
		await expect(field(page)).toBeEditable();
		expect(errors).toEqual([]);
	} finally { await guest.close(); }
});

test('shared quotations, equations and static widgets use native blocks, and viewers cannot edit them', async ({page, browser}, info) => {
	await resetFixtureFolder();
	const source = '一路向北\n\n## 随手记\n\n- [ ] 出发\n\n> 走到山顶。\n\n公式 \\(x^2\\)\n\n~~~widget title="今日行程"\n<div>车站 → 公园</div>\n~~~\n';
	writeArticle(slug, '---\ntitle: 沿途\npubDate: 2026-12-25\ndraft: true\ndescription: 不共享这段私有简介\n---\n' + source);
	const errors: string[] = [];
	listen(page, errors);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'view');
	await button(page, '关闭共享窗口').click();
	const guest = await join(browser, url, '读者', errors);
	try {
		await expect(field(guest)).toHaveAttribute('contenteditable', 'false');
		await expect(guest.getByText('不共享这段私有简介')).toHaveCount(0);
		await expect(field(guest).locator('blockquote')).toContainText('走到山顶。');
		await expect(field(guest).locator('.katex').first()).toBeVisible();
		await expect(field(guest).locator('.note-widget-static').getByText('车站 → 公园')).toBeVisible();
		await expect(field(guest).locator('.note-widget figcaption')).toHaveText('今日行程');
		await field(guest).locator('.milkdown-list-item-block .label').click({ force: true });
		await expect(field(guest).locator('.label.checked')).toHaveCount(0);
		await expect(field(guest).locator('script,iframe')).toHaveCount(0);
		await guest.screenshot({path: info.outputPath('native-blocks.png')});
		await expect.poll(savedMarkdown).toContain(source);
		expect(errors).toEqual([]);
	} finally { await guest.close(); }
});

test('a guest who can only read sees a diagram drawn, and looks at its code without changing the page', async ({ page, browser }) => {
	const errors: string[] = [];
	await resetFixtureFolder();
	writeArticle(slug, '---\ntitle: 流程\n---\n一路向北\n\n```mermaid\nflowchart LR\n  A[出发] --> B[到达]\n```\n');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'view');
	const guest = await join(browser, url, '读者', errors);
	try {
		const diagram = field(guest).locator('.milkdown-code-block[data-diagram]');
		await expect(diagram.locator('img.note-mermaid-picture')).toBeVisible();
		await expect(diagram.locator('.codemirror-host')).toBeHidden();
		await diagram.hover();
		await diagram.getByRole('button', { name: '代码和图' }).click();
		await expect(diagram.locator('.cm-content')).toContainText('出发');
		await diagram.locator('img.note-mermaid-picture').click();
		await expect(guest.getByRole('dialog')).toBeVisible();
		await guest.keyboard.press('Escape');
		expect(savedMarkdown()).toContain('```mermaid\nflowchart LR');
		expect(errors).toEqual([]);
	} finally {
		await guest.close();
	}
});

test('a guest’s words leave a table’s shades and widths, a title’s formats, a cropped picture and a PDF shown as they were', async ({ page, browser }) => {
	const errors: string[] = [];
	await resetFixtureFolder();
	const picture = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
	for (const name of ['a', 'a-crop']) writeFixtureFile(`img/${name}.png`, picture);
	const rest = '<!-- tableshades: row 2 dark, column 1 light -->\n<!-- colwidths: 160 240 -->\n\n| 名字 | 说明 |\n| --- | --- |\n| 甲 | 乙 |\n\n<details>\n<summary>推导 <strong>一</strong></summary>\n\n内容\n\n</details>\n\n![图注](./img/a-crop.png){alt="一条曲线" original="./img/a.png" crop=0,0,10,10}\n\n[论文](./assets/paper.pdf "view=inline height=300")\n';
	writeFixtureFile('assets/paper.pdf', '%PDF-1.4\n');
	writeArticle(slug, `---\ntitle: 表格\n---\n一路向北\n\n${rest}`);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/retainnote?article=' + slug);
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await page.locator('#share-page').click();
	const url = await invite(page, 'edit');
	await button(page, '关闭共享窗口').click();
	const guest = await join(browser, url, '晚风', errors);
	try {
		// A guest has the PDF's name only: nothing but the text is served there.
		await expect(field(guest).locator('p', { hasText: '论文' })).toHaveText('论文');
		await expect(field(guest).locator('iframe')).toHaveCount(0);
		await field(guest).locator('p', { hasText: '一路向北' }).click();
		await guest.keyboard.press('End');
		await guest.keyboard.type('再向北');
		await field(guest).locator('td', { hasText: '乙' }).click();
		await guest.keyboard.press('End');
		await guest.keyboard.type('丙');
		await expect.poll(savedMarkdown).toContain('乙丙');
		expect(savedMarkdown()).toContain(`一路向北再向北\n\n${rest.replace('乙', '乙丙')}`);
		expect(errors).toEqual([]);
	} finally {
		await guest.close();
	}
});
