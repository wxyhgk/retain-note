import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BROWSER_PARTITION, BrowserTabs, type BrowserTabsDependencies } from './browser-tabs.ts';

class FakeWebContents extends EventEmitter {
	url = 'about:blank';
	title = '';
	openHandler: ((details: { url: string }) => { action: 'deny' | 'allow' }) | null = null;
	loaded: string[] = [];
	destroyed = false;

	async loadURL(url: string) {
		this.url = url;
		this.loaded.push(url);
		this.emit('did-navigate', {}, url);
	}

	getURL() { return this.url; }
	getTitle() { return this.title; }
	setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' | 'allow' }) { this.openHandler = handler; }
	close() { this.destroyed = true; this.emit('destroyed'); }
}

class FakeView {
	webContents = new FakeWebContents();
	visible = false;
	bounds: { x: number; y: number; width: number; height: number } | null = null;
	preferences: unknown;
	destroyed = false;

	constructor(options: { webPreferences: unknown }) { this.preferences = options.webPreferences; }
	setVisible(value: boolean) { this.visible = value; }
	setBounds(bounds: { x: number; y: number; width: number; height: number }) { this.bounds = bounds; }
	destroy() { this.destroyed = true; this.webContents.close(); }
}

function setup(addresses: string[] = ['93.184.215.14']) {
	const children: FakeView[] = [];
	const guardCalls: Array<{ filter: unknown; handler: ((details: { url: string }, callback: (answer: { cancel: boolean }) => void) => void) | null | undefined }> = [];
	const window = {
		contentView: {
			addChildView(view: FakeView) { if (!children.includes(view)) children.push(view); },
			removeChildView(view: FakeView) { const index = children.indexOf(view); if (index >= 0) children.splice(index, 1); },
		},
	};
	const dependencies = {
		WebContentsView: FakeView,
		session: {
			fromPartition(partition: string) {
				assert.equal(partition, BROWSER_PARTITION);
				return { webRequest: { onBeforeRequest(filter: unknown, handler: typeof guardCalls[number]['handler']) { guardCalls.push({ filter, handler }); } } };
			},
		},
		resolve: async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
	} as unknown as BrowserTabsDependencies;
	const tabs = new BrowserTabs(window as never, dependencies);
	return { tabs, children, guardCalls };
}

test('uses the persistent isolated browser partition and only attaches the active tab', async () => {
	const { tabs, children } = setup();
	const first = await tabs.create('https://example.org/');
	const firstView = tabs.active() as unknown as FakeView;
	assert.equal(first.active, true);
	// No bounds yet: the tab's view is not attached to the window at all.
	assert.deepEqual(children, []);
	assert.equal(firstView.visible, false);
	tabs.setBounds(first.id, { x: 0, y: 0, width: 800, height: 600 });
	assert.deepEqual(children, [firstView]);
	assert.equal(firstView.visible, true);
	assert.deepEqual(firstView.preferences, {
		partition: BROWSER_PARTITION,
		nodeIntegration: false,
		contextIsolation: true,
		sandbox: true,
		webSecurity: true,
		allowRunningInsecureContent: false,
		backgroundThrottling: false,
	});

	const second = await tabs.create('https://example.net/');
	const secondView = tabs.active() as unknown as FakeView;
	assert.equal(second.active, true);
	assert.equal(firstView.visible, false);
	assert.deepEqual(children, [secondView]);
	assert.equal(tabs.list().length, 2);

	await tabs.select(first.id);
	assert.equal(tabs.active(), firstView);
	assert.deepEqual(children, [firstView]);
	tabs.dispose();
	assert.equal(firstView.webContents.destroyed, true);
	assert.equal(secondView.webContents.destroyed, true);
});

test('clips browser bounds and null hides the active view', async () => {
	const { tabs } = setup();
	const tab = await tabs.create('https://example.org/');
	const view = tabs.active() as unknown as FakeView;
	tabs.setBounds(tab.id, { x: 15, y: 20, width: 640, height: 480 });
	assert.deepEqual(view.bounds, { x: 15, y: 20, width: 640, height: 480 });
	assert.equal(view.visible, true);
	tabs.setBounds(tab.id, null);
	assert.equal(view.visible, false);
	assert.throws(() => tabs.setBounds(tab.id, { x: 0, y: 0, width: 0, height: 20 }), /Invalid browser view bounds/u);
	tabs.dispose();
});

test('accepts public IPv6 and a terminal DNS dot while refusing non-web protocols', async () => {
	const ipv6 = setup();
	const tab = await ipv6.tabs.create('https://[2606:2800:220:1::1]/');
	assert.equal(tab.url, 'https://[2606:2800:220:1::1]/');
	ipv6.tabs.dispose();

	const dotted = setup();
	const dottedTab = await dotted.tabs.create('https://example.org./');
	assert.equal(dottedTab.url, 'https://example.org./');
	dotted.tabs.dispose();

	const schemes = setup();
	const viewResult = await schemes.tabs.create();
	const view = schemes.tabs.active() as unknown as FakeView;
	const result = view.webContents.openHandler?.({ url: 'javascript:alert(1)' });
	assert.deepEqual(result, { action: 'deny' });
	assert.equal(viewResult.active, true);
	schemes.tabs.dispose();
});

test('refuses private URLs, private DNS answers, and private redirects', async () => {
	for (const url of [
		'file:///etc/passwd',
		'http://localhost/',
		'http://127.0.0.1/',
		'http://10.1.2.3/',
		'http://172.20.0.2/',
		'http://192.168.1.2/',
		'http://[::1]/',
		'http://[::ffff:7f00:1]/',
		'https://user:password@example.org/',
	]) {
		const { tabs } = setup();
		await assert.rejects(tabs.create(url));
		tabs.dispose();
	}

	const privateDns = setup(['93.184.215.14', '10.0.0.2']);
	await assert.rejects(privateDns.tabs.create('https://example.org/'));
	privateDns.tabs.dispose();

	const { tabs } = setup();
	const tab = await tabs.create('https://example.org/');
	const view = tabs.active() as unknown as FakeView;
	const event = { preventDefault() { this.prevented = true; }, prevented: false };
	view.webContents.emit('will-redirect', event, 'http://127.0.0.1/private');
	assert.equal(event.prevented, true);
	assert.deepEqual(tabs.list().map(({ url }) => url), ['https://example.org/']);
	tabs.dispose();
});

test('session request guard blocks local/private addresses and permits a public URL', async () => {
	const { tabs, guardCalls } = setup();
	const handler = guardCalls[0]?.handler;
	assert.ok(handler);
	assert.deepEqual(guardCalls[0].filter, { urls: ['<all_urls>'] });
	const request = async (url: string) => new Promise<boolean>((resolve) => {
		handler({ url }, ({ cancel }) => resolve(!cancel));
	});
	assert.equal(await request('https://example.org/document'), true);
	assert.equal(await request('wss://example.org/socket'), true);
	assert.equal(await request('http://127.0.0.1:4321/retainnote'), false);
	assert.equal(await request('ws://192.168.1.1/private'), false);
	assert.equal(await request('file:///etc/passwd'), false);
	assert.equal(await request('javascript:alert(1)'), false);
	assert.equal(await request('data:text/plain,example'), true);
	tabs.dispose();
		assert.equal(guardCalls.at(-1)?.handler, null);
});

test('emits created, changed and closed events with tab identifiers', async () => {
	const { tabs } = setup();
	const created: string[] = [];
	const closed: string[] = [];
	tabs.on('created', ({ id }: { id: string }) => created.push(id));
	tabs.on('closed', ({ id }: { id: string }) => closed.push(id));
	const tab = await tabs.create('https://example.org/');
	assert.deepEqual(created, [tab.id]);
	assert.equal(tabs.close(tab.id), true);
	assert.deepEqual(closed, [tab.id]);
	tabs.dispose();
});
