import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BrowserCdp, type CdpDebugger } from './browser-cdp.ts';

class FakeDebugger extends EventEmitter implements CdpDebugger {
	attached = false;
	commands: Array<{ method: string; params: Record<string, unknown> }> = [];
	hangingMethods = new Set<string>();

	isAttached() { return this.attached; }
	attach() { this.attached = true; }
	detach() { this.attached = false; }

	async sendCommand(method: string, params: Record<string, unknown> = {}) {
		this.commands.push({ method, params });
		if (this.hangingMethods.has(method)) return new Promise<Record<string, unknown>>(() => {});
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
		const snapshot = await browser.snapshot();
		const ref = snapshot.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		assert.ok(ref);
		const result = await browser.click(ref);
		assert.deepEqual(result, { clicked: ref, role: 'button', name: 'Continue' });
		const methods = debuggerPort.commands.map(({ method }) => method);
		assert.ok(methods.indexOf('DOM.scrollIntoViewIfNeeded') < methods.indexOf('DOM.getBoxModel'));
		assert.ok(methods.indexOf('DOM.getBoxModel') < methods.indexOf('Input.dispatchMouseEvent'));
		assert.deepEqual(debuggerPort.commands.find(({ method }) => method === 'DOM.scrollIntoViewIfNeeded')?.params, { backendNodeId: 7 });
	} finally {
		browser.dispose();
	}
});

test('a CDP command deadline rejects a wedged command and lets later actions proceed', async () => {
	const debuggerPort = new FakeDebugger();
	debuggerPort.hangingMethods.add('Accessibility.getFullAXTree');
	const browser = new BrowserCdp({ debugger: debuggerPort }, { commandTimeoutMs: 5 });
	try {
		await assert.rejects(browser.snapshot(), /CDP command timed out after 5 ms: Accessibility\.getFullAXTree/u);
		debuggerPort.hangingMethods.delete('Accessibility.getFullAXTree');
		const snapshot = await browser.snapshot();
		assert.equal(snapshot.refs, 1);
	} finally {
		browser.dispose();
	}
});

test('navigation invalidates element references before another action can use them', async () => {
	const debuggerPort = new FakeDebugger();
	const browser = new BrowserCdp({ debugger: debuggerPort });
	try {
		const snapshot = await browser.snapshot();
		const ref = snapshot.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		assert.ok(ref);
		debuggerPort.emit('message', {}, 'Page.frameNavigated', {});
		await assert.rejects(browser.click(ref), /reference expired/u);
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
		const firstRef = first.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		assert.ok(firstRef);
		const second = await browser.snapshot();
		const secondRef = second.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		assert.ok(secondRef);
		assert.notEqual(firstRef, secondRef);
		await assert.rejects(browser.click(firstRef), /reference expired/u);
		assert.deepEqual(await browser.click(secondRef), { clicked: secondRef, role: 'button', name: 'Continue' });
	} finally {
		browser.dispose();
	}
});

test('a recreated browser controller does not reuse an earlier reference', async () => {
	const debuggerPort = new FakeDebugger();
	const firstBrowser = new BrowserCdp({ debugger: debuggerPort });
	const first = await firstBrowser.snapshot();
	firstBrowser.dispose();

	const secondBrowser = new BrowserCdp({ debugger: debuggerPort });
	try {
		const second = await secondBrowser.snapshot();
		assert.match(first.snapshot, /ref=@e[0-9a-f]{32}-[0-9]+/u);
		assert.match(second.snapshot, /ref=@e[0-9a-f]{32}-[0-9]+/u);
		const firstRef = first.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		const secondRef = second.snapshot.match(/ref=(@e[0-9a-f]{32}-[0-9]+)/u)?.[1];
		assert.ok(firstRef);
		assert.ok(secondRef);
		assert.notEqual(firstRef, secondRef);
		await assert.rejects(secondBrowser.click(firstRef), /reference expired/u);
		assert.deepEqual(await secondBrowser.click(secondRef), { clicked: secondRef, role: 'button', name: 'Continue' });
	} finally {
		secondBrowser.dispose();
	}
});
