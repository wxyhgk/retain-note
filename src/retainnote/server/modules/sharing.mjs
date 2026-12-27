import { upgradeShare } from '../sharing/upgrade.live.mjs';
import { resolve } from 'node:path';
import { ShareHub } from '../sharing/hub.mjs';

export const sharingModule = {
	name: 'sharing',
	handoff: { version: 1, forward: ['sharing'], methods: {} },
	live: { upgradeShare },
	requires: ['projectRoot', 'privateRoot', 'articles', 'history', 'site', 'watcher', 'builds', 'testBlogRoot'],
	provides: ['sharing'],
	install: installSharing,
};

function installSharing({ projectRoot, privateRoot, articles, history, site, watcher, builds, testBlogRoot }, life) {
	const sharing = life.resource('hub', (owner, previous) => {
		if (previous?.openingPublic || previous?.openingLan) throw Object.assign(new Error('Opening share listener'), { code: 'UPDATE_BUSY' });
		const hub = new ShareHub({
			articles, history, site, watcher, root: projectRoot, localOnly: Boolean(testBlogRoot),
			folder: resolve(privateRoot, '.retainnote-cache', 'page-sharing'),
			client: builds?.fixed ? builds.folder : null,
		}, previous, () => life.services.sharing);
		owner.onClose(() => hub.unwatch?.());
		owner.onShutdown(() => hub.close());
		owner.onActive(() => hub.activate());
		if (!previous) owner.onStart(() => life.track(hub.resume()));
		return hub;
	});
	life.onUpgrade((request, socket, head) => sharing.upgrade(request, socket, head, life.live.upgradeShare));
	return { sharing };
}
