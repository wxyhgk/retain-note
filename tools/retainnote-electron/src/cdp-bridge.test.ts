import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { CdpBridge, type BrowserTabsPort } from './cdp-bridge.ts';
import type { CdpDebugger, CdpWebContents } from './browser-cdp.ts';
import { createCdpHttpBridge } from './cdp-http.ts';

const TAB_ID = 'abcdef12-3456-7890-abcd-abcdef123456';

class FakeDebugger extends EventEmitter implements CdpDebugger {
	attached = false;
	commands: string[] = [];

	isAttached() { return this.attached; }
	attach() { this.attached = true; }
	detach() { this.attached = false; }
	async sendCommand(method: string) {
		this.commands.push(method);
		if (method === 'Accessibility.getFullAXTree') {
			return { nodes: [
				{ nodeId: 'root', role: { value: 'RootWebArea' }, name: { value: 'Page' } },
				{ nodeId: 'button', parentId: 'root', backendDOMNodeId: 7, role: { value: 'button' }, name: { value: 'Continue' } },
			] };
		}
		if (method === 'Page.captureScreenshot') return { data: 'cG5n' };
		return {};
	}
}

test('snapshot and screenshot requests succeed over HTTP when select returns void', async () => {
	const debuggerPort = new FakeDebugger();
	const webContents: CdpWebContents = { debugger: debuggerPort };
	let active = false;
	const tabs: BrowserTabsPort = {
		list: () => [{ id: TAB_ID, title: 'Page', url: 'https://example.org/', active }],
		async select(id) {
			if (id !== TAB_ID) throw new Error('Unknown browser tab');
			active = true;
		},
		navigate: async () => {},
		active: () => active ? { id: TAB_ID, webContents } : null,
	};
	const bridge = new CdpBridge(tabs);
	const token = 'a'.repeat(64);
	const http = createCdpHttpBridge(token, (input) => bridge.handle(input));
	await new Promise<void>((resolve, reject) => {
		http.once('error', reject);
		http.listen(0, '127.0.0.1', resolve);
	});
	const address = http.address();
	assert.ok(address && typeof address !== 'string');
	const invoke = async (action: string) => fetch(`http://127.0.0.1:${address.port}/invoke`, {
		method: 'POST',
		headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
		body: JSON.stringify({ action, tabId: TAB_ID }),
	});

	try {
		const snapshot = await invoke('snapshot');
		assert.equal(snapshot.status, 200);
		const result = await snapshot.json() as { snapshot: string; refs: number; revision: number };
		assert.match(result.snapshot, /  - button "Continue" \[ref=@e[0-9a-f]{32}-1\]/u);
		assert.equal(result.refs, 1);
		assert.equal(result.revision, 0);
		await assert.rejects(bridge.handle({ action: 'click', tabId: TAB_ID, ref: '@e1' }), /Invalid browser element reference/u);

		const screenshot = await invoke('screenshot');
		assert.equal(screenshot.status, 200);
		assert.deepEqual(await screenshot.json(), { mediaType: 'image/png', data: 'cG5n' });
		assert.ok(debuggerPort.commands.includes('Accessibility.getFullAXTree'));
		assert.ok(debuggerPort.commands.includes('Page.captureScreenshot'));
	} finally {
		await new Promise<void>((resolve, reject) => http.close((error) => error ? reject(error) : resolve()));
		bridge.dispose();
	}

	assert.equal(debuggerPort.isAttached(), false);
	await assert.rejects(bridge.snapshot('00000000-0000-0000-0000-000000000000'), /Unknown browser tab/u);
});
