import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BrowserCdp, type CdpDebugger } from './browser-cdp.ts';

class FakeDebugger extends EventEmitter implements CdpDebugger {
	attached = false;
	commands: Array<{ method: string; params: Record<string, unknown> }> = [];

	isAttached() { return this.attached; }
	attach() { this.attached = true; }
	detach() { this.attached = false; }

	async sendCommand(method: string, params: Record<string, unknown> = {}) {
		this.commands.push({ method, params });
		if (method === 'Accessibility.getFullAXTree') {
			return { nodes: [
				{ nodeId: 'root', role: { value: 'RootWebArea' }, name: { value: 'Page' } },
				{ nodeId: 'button', parentId: 'root', backendDOMNodeId: 7, role: { value: 'button' }, name: { value: 'Continue' } },
			] };
		}
		if (method === 'DOM.getBoxModel') {
			return { model: { content: [10, 20, 30, 20, 30, 40, 10, 40] } };
		}
		return {};
	}
}

test('scrolls the target into view before measuring and clicking it', async () => {
	const debuggerPort = new FakeDebugger();
	const browser = new BrowserCdp({ debugger: debuggerPort });
	try {
		await browser.snapshot();
		const result = await browser.click('@e1');
		assert.deepEqual(result, { clicked: '@e1', role: 'button', name: 'Continue' });
		const methods = debuggerPort.commands.map(({ method }) => method);
		assert.ok(methods.indexOf('DOM.scrollIntoViewIfNeeded') < methods.indexOf('DOM.getBoxModel'));
		assert.ok(methods.indexOf('DOM.getBoxModel') < methods.indexOf('Input.dispatchMouseEvent'));
		assert.deepEqual(debuggerPort.commands.find(({ method }) => method === 'DOM.scrollIntoViewIfNeeded')?.params, { backendNodeId: 7 });
	} finally {
		browser.dispose();
	}
});

test('navigation invalidates element references before another action can use them', async () => {
	const debuggerPort = new FakeDebugger();
	const browser = new BrowserCdp({ debugger: debuggerPort });
	try {
		await browser.snapshot();
		debuggerPort.emit('message', {}, 'Page.frameNavigated', {});
		await assert.rejects(browser.click('@e1'), /reference expired/u);
		assert.equal(debuggerPort.commands.some(({ method }) => method === 'DOM.scrollIntoViewIfNeeded'), false);
	} finally {
		browser.dispose();
	}
});

test('a later snapshot never reuses an element reference from an earlier snapshot', async () => {
	const debuggerPort = new FakeDebugger();
	const browser = new BrowserCdp({ debugger: debuggerPort });
	try {
		const first = await browser.snapshot();
		assert.match(first.snapshot, /ref=@e1/u);
		const second = await browser.snapshot();
		assert.match(second.snapshot, /ref=@e2/u);
		await assert.rejects(browser.click('@e1'), /reference expired/u);
		assert.deepEqual(await browser.click('@e2'), { clicked: '@e2', role: 'button', name: 'Continue' });
	} finally {
		browser.dispose();
	}
});
