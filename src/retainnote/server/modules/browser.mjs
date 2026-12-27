import { createBrowserCapability } from '../capabilities/browser.mjs';
import { createElectronBrowserCapability } from '../capabilities/electron-browser.mjs';
import { createPagesCapability } from '../capabilities/pages.mjs';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { ownEnv } from '../own-names.mjs';

export const browserModule = {
	name: 'browser',
	requires: ['projectRoot', 'site', 'capabilities', 'openPage', 'articles'],
	provides: [],
	install: installBrowser,
};

function installBrowser({ projectRoot, site, capabilities, openPage, articles }) {
	const browserBridgeUrl = ownEnv('BROWSER_BRIDGE_URL');
	const browserBridgeToken = ownEnv('BROWSER_BRIDGE_TOKEN');
	if (browserBridgeUrl && browserBridgeToken) {
		capabilities.register(createElectronBrowserCapability({ url: browserBridgeUrl, token: browserBridgeToken }));
	} else {
		capabilities.register(createBrowserCapability());
	}
	capabilities.register(createPagesCapability(articles, createRetainNoteOps({ root: projectRoot, site }), openPage));
}
