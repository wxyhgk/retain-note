import { pairingPage } from '../remote/pairing-page.mjs';
import { compressionFor } from '../remote/compression.live.mjs';
import { resolve } from 'node:path';
import { RemoteAccess } from '../remote/remote-access.mjs';

export const remoteModule = {
	name: 'remote',
	handoff: {
		version: 1,
		methods: { remote: ['shown', 'setEnabled', 'resume', 'start', 'stop', 'pairingCode', 'removeDevice', 'handle', 'upgrade'] },
		snapshot: ({ remote }) => remote.snapshot(),
	},
	live: { pairingPage, compressionFor },
	requires: ['settingsFile', 'privateRoot', 'httpServer', 'builds', 'testBlogRoot'],
	provides: ['remote'],
	install: installRemote,
};

function installRemote({ settingsFile, privateRoot, httpServer, builds, testBlogRoot }, life) {
	// 其他设备访问: a door of its own for the author's other devices, off unless turned on (remote-access.mjs). The browser
	// tests' on a port the system gives and on this machine only.
	const listener = life.resource('https', () => ({ server: null }), () => life.services.remote?.stop());
	const remote = new RemoteAccess({
		settingsFile,
		folder: resolve(privateRoot, '.retainnote-cache', 'remote'),
		target: () => httpServer?.address()?.port ?? null,
		// Open: the RetainNote built for the devices to come (client-build.mjs), before the first one asks.
		opened: () => builds?.want(),
		...(testBlogRoot ? { port: 0, listenHost: '127.0.0.1' } : {}),
	}, () => life.live, { listener, state: life.state, dispatch: () => life.services.remote });
	life.onStart(() => life.services.remote.resume());
	return { remote };
}
