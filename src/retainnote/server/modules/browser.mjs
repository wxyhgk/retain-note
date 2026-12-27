import { createBrowserCapability } from '../capabilities/browser.mjs';
import { createElectronBrowserCapability } from '../capabilities/electron-browser.mjs';
import { createPagesCapability } from '../capabilities/pages.mjs';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { ownEnv } from '../own-names.mjs';

export const browserModule = {
	name: 'browser',
	handoff: { version: 1, methods: {} },
	live: { createBrowserCapability, createElectronBrowserCapability, createPagesCapability },
	requires: ['projectRoot', 'site', 'capabilities', 'openPage', 'articles'],
	provides: [],
	install: installBrowser,
};

function installBrowser({ projectRoot, site, capabilities, openPage, articles }, life) {
	const browserBridgeUrl = ownEnv('BROWSER_BRIDGE_URL');
	const browserBridgeToken = ownEnv('BROWSER_BRIDGE_TOKEN');
	const ops = life.resource('ops', () => createRetainNoteOps({ root: projectRoot, site }));
	const slot = life.resource('registration', () => ({ generation: 0, remove: [] }), slot => {
		for (const dispose of slot.remove) dispose();
	});
	function register(live) {
		const browser = browserBridgeUrl && browserBridgeToken
			? live.createElectronBrowserCapability({ url: browserBridgeUrl, token: browserBridgeToken })
			: live.createBrowserCapability();
		const pages = live.createPagesCapability(articles, ops, openPage);
		if (browser.id !== 'browser' || pages.id !== 'pages') throw new Error('Unexpected browser capability');
		// Validate both definitions before changing either. Outstanding approvals
		// are bound to the old activation, including on a rollback.
		const next = Math.max(slot.generation + 1, browser.version, pages.version);
		slot.remove = capabilities.registerAll([browser, pages].map(item => ({ ...item, version: next })));
		slot.generation = next;
	}
	life.onReplace(register);
}
