import assert from 'node:assert/strict';
import test from 'node:test';

import { BrowserCdp, type CdpEventListener, type CdpWebContents } from '../src/browser-cdp.ts';
import { CdpBridge, type BrowserTabsPort, type TabSummary } from '../src/cdp-bridge.ts';

class FakeDebugger {
	attached = false;
	listener?: CdpEventListener;
	commands: Array<{ method: string; params: Record<string, unknown> }> = [];

	isAttached() { return this.attached; }
	attach(version?: string) {
		assert.equal(version, '1.3');
		this.attached = true;
	}
	detach() { this.attached = false; }
	on(_event: 'message', listener: CdpEventListener) {
		this.listener = listener;
		return this;
	}
	removeListener(_event: 'message', listener: CdpEventListener) {
		if (this.listener === listener) this.listener = undefined;
		return this;
	}
	async sendCommand(method: string, params: Record<string, unknown> = {}) {
		this.commands.push({ method, params });
		if (method === 'Accessibility.getFullAXTree') {
			return { nodes: [
				{ nodeId: 'root', role: { value: 'WebArea' }, name: { value: 'Example' } },
				{ nodeId: 'heading', parentId: 'root', role: { value: 'heading' }, name: { value: 'Search papers' } },
				{ nodeId: 'input', parentId: 'root', backendDOMNodeId: 10, role: { value: 'textbox' }, name: { value: 'Query' } },
				{ nodeId: 'button', parentId: 'root', backendDOMNodeId: 11, role: { value: 'button' }, name: { value: 'Search' } },
				{ nodeId: 'ignored', parentId: 'root', backendDOMNodeId: 12, ignored: true, role: { value: 'button' }, name: { value: 'Hidden' } },
			] };
		}
		if (method === 'DOM.getBoxModel') return { model: { content: [10, 20, 30, 20, 30, 40, 10, 40] } };
		if (method === 'Page.captureScreenshot') return { data: 'cG5n' };
		if (method === 'Runtime.evaluate') return { result: { type: 'string', value: 'selected excerpt' } };
		return {};
	}
	emit(method: string) { this.listener?.({}, method, {}); }
}

function contents(debuggerApi = new FakeDebugger()): CdpWebContents {
	return { debugger: debuggerApi };
}

test('snapshot gives short refs only to named actionable AX nodes', async () => {
	const debuggerApi = new FakeDebugger();
	const cdp = new BrowserCdp(contents(debuggerApi));
	const snapshot = await cdp.snapshot();
	assert.match(snapshot.snapshot, /heading "Search papers"/u);
	assert.match(snapshot.snapshot, /textbox "Query" \[ref=@e[0-9a-f]{32}-1\]/u);
	assert.match(snapshot.snapshot, /button "Search" \[ref=@e[0-9a-f]{32}-2\]/u);
	assert.doesNotMatch(snapshot.snapshot, /Hidden/u);
	assert.equal(snapshot.refs, 2);
	assert.deepEqual(debuggerApi.commands.slice(0, 3).map(({ method }) => method), [
		'Page.enable', 'DOM.enable', 'Accessibility.enable',
	]);
	cdp.dispose();
	assert.equal(debuggerApi.attached, false);
});

test('click and type dispatch real input events using the referenced node box', async () => {
	const debuggerApi = new FakeDebugger();
	const cdp = new BrowserCdp(contents(debuggerApi));
	const snapshot = await cdp.snapshot();
	const refs = snapshot.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/gu) ?? [];
	const inputRef = refs[0]?.slice('ref='.length);
	const buttonRef = refs[1]?.slice('ref='.length);
	assert.ok(inputRef);
	assert.ok(buttonRef);
	assert.deepEqual(await cdp.click(buttonRef), { clicked: buttonRef, role: 'button', name: 'Search' });
	assert.deepEqual(await cdp.type(inputRef, 'molecular orbitals'), { typed: inputRef, characters: 18 });
	const mouse = debuggerApi.commands.filter(({ method }) => method === 'Input.dispatchMouseEvent');
	assert.deepEqual(mouse.map(({ params }) => [params.type, params.x, params.y]), [
		['mouseMoved', 20, 30], ['mousePressed', 20, 30], ['mouseReleased', 20, 30],
		['mouseMoved', 20, 30], ['mousePressed', 20, 30], ['mouseReleased', 20, 30],
	]);
	assert.equal(debuggerApi.commands.at(-1)?.method, 'Input.insertText');
	cdp.dispose();
});

test('refs expire after the page navigates and screenshot returns an image payload', async () => {
	const debuggerApi = new FakeDebugger();
	const cdp = new BrowserCdp(contents(debuggerApi));
	await cdp.snapshot();
	debuggerApi.emit('Page.frameNavigated');
	await assert.rejects(cdp.click('@e' + '0'.repeat(32) + '-1'), /reference expired/u);
	assert.deepEqual(await cdp.screenshot(), { mediaType: 'image/png', data: 'cG5n' });
	cdp.dispose();
});

test('does not attach over or detach a debugger owned by another tool', () => {
	const debuggerApi = new FakeDebugger();
	debuggerApi.attached = true;
	assert.throws(() => new BrowserCdp(contents(debuggerApi)), /already attached/u);
	assert.equal(debuggerApi.attached, true);
});

test('bridge validates actions and never accepts a raw CDP method', async () => {
	const debuggerApi = new FakeDebugger();
	const webContents = contents(debuggerApi);
	const id = '1a2b3c4d-1111-4111-8111-abcdef123456';
	const listed: TabSummary[] = [{ id, title: 'Example', url: 'https://example.org/', active: true }];
	const closed = new Set<(tab: { id: string }) => void>();
	const tabs: BrowserTabsPort = {
		list: () => listed,
		select: (tabId) => tabId === id,
		navigate: async () => undefined,
		active: () => ({ id, webContents }),
		on: (_event, listener) => { closed.add(listener); },
		off: (_event, listener) => { closed.delete(listener); },
	};
	const bridge = new CdpBridge(tabs);
	assert.deepEqual(bridge.tabs(), listed);
	const snapshot = await bridge.snapshot(id);
	const ref = snapshot.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
	assert.ok(ref);
	assert.deepEqual(await bridge.action(id, { type: 'fill', ref, text: 'water' }), { typed: ref, characters: 5 });
	await assert.rejects(bridge.handle({ action: 'sendCommand', method: 'Runtime.evaluate', expression: '1+1' }), /Unsupported/u);
	await assert.rejects(bridge.action(id, { type: 'evaluate', ref, expression: '1+1' }), /Unsupported/u);
	await assert.rejects(bridge.handle({ action: 'navigate', tabId: id, url: 'file:///etc/passwd' }), /HTTP\(S\)/u);
	await assert.rejects(bridge.handle({ action: 'tabs', extra: true }), /Unknown/u);
	assert.equal(await bridge.selection(id), 'selected excerpt');
	for (const listener of closed) listener({ id });
	assert.equal(debuggerApi.attached, false);
	bridge.dispose();
	assert.equal(closed.size, 0);
});
