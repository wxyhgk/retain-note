import { createServer, request, type ServerResponse } from 'node:http';
import { expect, test, type Browser, type Page } from '@playwright/test';

import { removeArticle, resetFixture, slug } from './retainnote.ts';

// The RetainNote open on two devices at once (其他设备访问: the Mac's, an iPad's; here two browsers of their own, each its
// own storage): what one does, the other sees — a conversation's words and its turn as it goes, a leave given on either,
// the list of conversations (begun, renamed, deleted), a note's edit; the conversation shown deleted on the other, said
// so there and another shown in its place.

/** A device: its own browser; `named`, one come in by 其他设备访问 (the door's marks on what it asks: remote, its name). */
async function device(browser: Browser, named = '', { autosave = 800 } = {}): Promise<Page> {
	const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...(named ? { extraHTTPHeaders: { 'x-retainnote-remote': '1', 'x-retainnote-device': encodeURIComponent(named) } } : {}) });
	const page = await context.newPage();
	await page.addInitScript((delay) => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = delay;
	}, autosave);
	return page;
}

const input = (page: Page) => page.locator('#chat-view .ai-input .ProseMirror');
const listed = (page: Page) => page.locator('.article-sidebar');
const said = (page: Page, text: string) => page.locator('#chat-view .ai-user', { hasText: text });

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(said(page, text)).toBeVisible();
}

test.beforeEach(() => resetFixture());

test('a conversation on two devices: begun on one, listed on the other; what either says and allows seen on both; renamed, deleted there, followed here', async ({ browser }) => {
	test.setTimeout(120_000);
	const mac = await device(browser);
	const ipad = await device(browser);
	await mac.goto('/retainnote?chat=');
	await ipad.goto('/retainnote?chat=');
	await expect(input(mac)).toBeVisible({ timeout: 20_000 });
	await expect(input(ipad)).toBeVisible({ timeout: 20_000 });

	// Begun on the Mac (its turn asks leave to run a command): listed on the iPad.
	await tell(mac, '帮我跑一下命令');
	await expect(mac.getByRole('button', { name: '允许', exact: true })).toBeVisible({ timeout: 15_000 });
	const id = new URL(mac.url()).searchParams.get('chat')!;
	await expect(listed(ipad)).toContainText('帮我跑一下命令');
	// Opened there: the leave asked, given there; gone on the Mac, the turn ending on both.
	await ipad.goto(`/retainnote?chat=${id}`);
	await ipad.getByRole('button', { name: '允许', exact: true }).click();
	await expect(mac.getByRole('button', { name: '允许', exact: true })).toHaveCount(0);
	await expect(mac.locator('#chat-view .ai-message').last()).toContainText('运行完了');
	await expect(ipad.locator('#chat-view .ai-message').last()).toContainText('运行完了');
	// Said on the iPad: on the Mac as it goes.
	await tell(ipad, '你好 从平板');
	await expect(said(mac, '你好 从平板')).toBeVisible();

	// Renamed on the Mac: the iPad's list and bar.
	await mac.evaluate(async (chat) => {
		await fetch(`/api/retainnote/conversations/${chat}/title`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '在 Mac 上改的名字' }) });
	}, id);
	await expect(listed(ipad)).toContainText('在 Mac 上改的名字');
	// The compact bar displays the agent. Its tooltip carries the synced title.
	await expect(ipad.locator('#chat-bar-title .ai-session-heading')).toHaveAttribute('title', /^在 Mac 上改的名字(?:\n|$)/u);

	// Deleted on the Mac: gone from the iPad's list; the iPad, showing it, says so and shows another.
	await mac.evaluate(async (chat) => {
		await fetch(`/api/retainnote/conversations/${chat}/delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	}, id);
	await expect(listed(ipad)).not.toContainText('在 Mac 上改的名字');
	await expect(ipad.locator('.retainnote-toast', { hasText: '这个对话在别处删掉了' })).toBeVisible();
	await expect.poll(() => new URL(ipad.url()).searchParams.get('chat')).not.toBe(id);
	await expect(said(ipad, '你好 从平板')).toHaveCount(0);
});

test('a note open on two devices: saved on one, there on the other as it is now', async ({ browser }) => {
	const mac = await device(browser);
	const ipad = await device(browser);
	for (const page of [mac, ipad]) {
		await page.goto(`/retainnote?article=${slug}`);
		await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
	}
	const editor = (page: Page) => page.locator('#crepe-editor .ProseMirror');
	await editor(mac).locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('在 Mac 上写的');
	await expect(mac.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	await expect(editor(ipad)).toContainText('在 Mac 上写的');
	await expect(ipad.locator('#save-status')).toHaveText('已保存');
});

test('a reconnected device catches up with the page tree and merges the open note', async ({ browser }) => {
	const added = 'retainnote-reconnect-page';
	const mac = await device(browser);
	const ipad = await device(browser, 'iPad', { autosave: 600_000 });
	let resume!: () => void;
	const disconnected = new Promise<void>((done) => { resume = done; });
	let original: ServerResponse | undefined;
	let cursor = '';
	let resumedFrom: string | undefined;
	let upstream: URL;
	// A test-only proxy that can cut the iPad's event stream while both pages stay open.
	const proxy = createServer(async (incoming, response) => {
		const events = incoming.url === '/api/retainnote/events';
		if (events) {
			if (original) {
				resumedFrom = incoming.headersDistinct['last-event-id']?.[0];
				await disconnected;
			} else {
				original = response;
			}
		}
		if (response.destroyed) return;
		const forward = request(new URL(incoming.url!, upstream), { method: incoming.method, headers: incoming.headers }, (stream) => {
			response.writeHead(stream.statusCode!, stream.headers);
			if (response === original) stream.on('data', (chunk) => {
				cursor ||= /id: ([^\n]+)\n/u.exec(String(chunk))?.[1] ?? '';
			});
			stream.pipe(response);
		});
		forward.on('error', () => response.destroy());
		response.on('close', () => forward.destroy());
		incoming.pipe(forward);
	});
	await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
	try {
		await mac.goto(`/retainnote?article=${slug}`);
		upstream = new URL(mac.url());
		const address = proxy.address();
		if (!address || typeof address === 'string') throw new Error('The test event proxy has no port');
		await ipad.addInitScript(() => {
			const NativeEventSource = window.EventSource;
			window.EventSource = class extends NativeEventSource {
				constructor(url: string | URL, options?: EventSourceInit) {
					super(url, options);
					if (!this.url.endsWith('/api/retainnote/events')) return;
					this.addEventListener('disk-cursor', () => { document.documentElement.dataset.testDiskStream = 'ready'; });
					this.addEventListener('error', () => { document.documentElement.dataset.testDiskStream = 'disconnected'; });
				}
			};
		});
		await ipad.goto(`http://127.0.0.1:${address.port}/retainnote?article=${slug}`);
		for (const page of [mac, ipad]) {
			await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
		}
		const editor = (page: Page) => page.locator('#crepe-editor .ProseMirror');
		await expect(ipad.locator('html')).toHaveAttribute('data-test-disk-stream', 'ready');
		expect(cursor).toBeTruthy();
		original?.destroy();
		await expect(ipad.locator('html')).toHaveAttribute('data-test-disk-stream', 'disconnected');
		await editor(ipad).locator('p', { hasText: '结尾段落' }).click({ position: { x: 2, y: 8 } });
		await ipad.keyboard.type('平板的未保存改动');
		await editor(mac).locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
		await mac.keyboard.type('电脑断线期间的改动');
		await expect(mac.locator('#save-status')).toHaveText('已保存');
		const made = await mac.request.post(new URL('/api/retainnote/articles', mac.url()).href, {
			data: { slug: added, title: '重连时补到的页面', body: '正文' },
		});
		expect(made.ok()).toBe(true);
		await expect(listed(mac)).toContainText('重连时补到的页面');
		await expect(listed(ipad)).not.toContainText('重连时补到的页面');
		await expect(editor(ipad)).not.toContainText('电脑断线期间的改动');

		resume();
		await expect.poll(() => resumedFrom).toBe(cursor);
		await expect(listed(ipad)).toContainText('重连时补到的页面');
		await expect(editor(ipad)).toContainText('电脑断线期间的改动');
		await expect(editor(ipad)).toContainText('平板的未保存改动');
	} finally {
		resume();
		await ipad.context().close();
		await mac.context().close();
		proxy.closeAllConnections();
		proxy.close();
		removeArticle(added);
	}
});

test('a device whose conversation stream was cut catches up from where it was: only what it missed, not all of it again', async ({ browser }) => {
	test.setTimeout(120_000);
	const mac = await device(browser);
	const ipad = await device(browser, 'iPad');
	let resume!: () => void;
	const disconnected = new Promise<void>((done) => { resume = done; });
	let original: ServerResponse | undefined;
	let cursor = '';
	let resumedFrom: string | undefined;
	let firstAfter = '';
	let upstream: URL;
	// A test-only proxy that can cut the iPad's stream of the conversation while both pages stay open.
	const proxy = createServer(async (incoming, response) => {
		const followed = /^\/api\/retainnote\/conversations\/[^/]+\/events(?:\?|$)/u.test(incoming.url ?? '');
		const again = followed && Boolean(original);
		if (again) {
			resumedFrom = incoming.headers['last-event-id'] as string | undefined;
			await disconnected;
		} else if (followed) original = response;
		if (response.destroyed) return;
		const forward = request(new URL(incoming.url!, upstream), { method: incoming.method, headers: incoming.headers }, (stream) => {
			response.writeHead(stream.statusCode!, stream.headers);
			if (followed) stream.on('data', (chunk) => {
				const text = String(chunk);
				if (response === original) for (const found of text.matchAll(/^id: ([^\n]+)$/gmu)) cursor = found[1]!;
				if (again && !firstAfter) firstAfter = /^data: (\{.*\})$/mu.exec(text)?.[1] ?? '';
			});
			stream.pipe(response);
		});
		forward.on('error', () => response.destroy());
		response.on('close', () => forward.destroy());
		incoming.pipe(forward);
	});
	await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
	try {
		await mac.goto('/retainnote?chat=');
		upstream = new URL(mac.url());
		await expect(input(mac)).toBeVisible({ timeout: 20_000 });
		await tell(mac, '你好 第一句');
		await expect(mac.locator('#chat-view .ai-message')).toHaveCount(1, { timeout: 15_000 });
		const id = new URL(mac.url()).searchParams.get('chat')!;
		const address = proxy.address();
		if (!address || typeof address === 'string') throw new Error('The test event proxy has no port');
		await ipad.goto(`http://127.0.0.1:${address.port}/retainnote?chat=${id}`);
		await expect(said(ipad, '你好 第一句')).toBeVisible({ timeout: 20_000 });
		await expect.poll(() => cursor).toBeTruthy();

		// Cut: said on the Mac meanwhile, not seen on the iPad, which says it lost the server.
		original?.destroy();
		await expect(ipad.getByText('和 RetainNote 服务器断开了，正在重新连上…')).toBeVisible();
		await tell(mac, '你好 断线期间');
		await expect(mac.locator('#chat-view .ai-message')).toHaveCount(2, { timeout: 15_000 });
		await expect(said(ipad, '你好 断线期间')).toHaveCount(0);

		// Back: the browser says the last it had; it is sent what it missed, not the whole conversation again.
		resume();
		await expect.poll(() => resumedFrom).toBe(cursor);
		await expect(said(ipad, '你好 断线期间')).toBeVisible();
		await expect(ipad.locator('#chat-view .ai-message')).toHaveCount(2);
		await expect(ipad.getByText('和 RetainNote 服务器断开了，正在重新连上…')).toHaveCount(0);
		expect(JSON.parse(firstAfter).type).not.toBe('all');
	} finally {
		resume();
		await ipad.context().close();
		await mac.context().close();
		proxy.closeAllConnections();
		proxy.close();
	}
});

test('a note written on two devices at once: the other’s edit merged in quietly, said as that device’s (nothing to look over); the same line changed on both, the choice names the device', async ({ browser }) => {
	// The Mac saves only when told (⌘S): what it has typed is unsaved while the iPad saves, as it would be mid-sentence.
	const mac = await device(browser, '', { autosave: 600_000 });
	const ipad = await device(browser, '我的 iPad');
	for (const page of [mac, ipad]) {
		await page.goto(`/retainnote?article=${slug}`);
		await expect(page.locator('#save-status')).toHaveText('已载入', { timeout: 20_000 });
	}
	const editor = (page: Page) => page.locator('#crepe-editor .ProseMirror');
	// Typing on the Mac, not yet saved; the iPad saves another paragraph meanwhile.
	await editor(mac).locator('p', { hasText: '开头段落' }).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('Mac 正在写');
	await editor(ipad).locator('p', { hasText: '结尾段落' }).click({ position: { x: 2, y: 8 } });
	await ipad.keyboard.type('iPad 写的');
	await expect(ipad.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	// On the Mac: merged in, said as the iPad's; both kept; no review.
	await expect(mac.locator('.retainnote-toast', { hasText: '我的 iPad 上改了这一页，已合进来' })).toBeVisible({ timeout: 10_000 });
	await expect(editor(mac)).toContainText('iPad 写的');
	await expect(editor(mac)).toContainText('Mac 正在写');
	await expect(mac.locator('#review-bar')).toBeHidden();
	await mac.keyboard.press('Meta+s');
	await expect(mac.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	// And back on the iPad.
	await expect(editor(ipad)).toContainText('Mac 正在写');

	// The same line changed on both: the Mac chooses, the other side named as the iPad's.
	await editor(mac).locator('p', { hasText: '结尾段落' }).click({ position: { x: 2, y: 8 } });
	await mac.keyboard.type('甲');
	await editor(ipad).locator('p', { hasText: '结尾段落' }).click({ position: { x: 2, y: 8 } });
	await ipad.keyboard.type('乙');
	await expect(ipad.locator('#save-status')).toHaveText('已保存', { timeout: 10_000 });
	const choose = mac.locator('#merge-review');
	await expect(choose).toBeVisible({ timeout: 10_000 });
	await expect(choose.locator('#merge-count')).toHaveText('你的改动和我的 iPad 上的改动碰在 1 处');
	await expect(choose.locator('.merge-theirs .merge-side-name')).toHaveText('我的 iPad 上的');
	await expect(choose.getByRole('button', { name: '用我的 iPad 上的', exact: true })).toBeVisible();
	await choose.getByRole('button', { name: '两个都留', exact: true }).click();
	await expect(choose).toBeHidden();
});
