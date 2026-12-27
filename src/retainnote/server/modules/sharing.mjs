import { upgradeShare } from '../sharing/upgrade.live.mjs';
import { resolve } from 'node:path';
import { ShareHub } from '../sharing/hub.mjs';

export const sharingModule = {
	name: 'sharing',
	handoff: { version: 1, methods: {} },
	live: { upgradeShare },
	requires: ['projectRoot', 'privateRoot', 'articles', 'history', 'site', 'watcher', 'builds', 'testBlogRoot'],
	provides: ['sharing'],
	install: installSharing,
};

function installSharing({ projectRoot, privateRoot, articles, history, site, watcher, builds, testBlogRoot }, life) {
	const sharing = life.resource('hub', () => new ShareHub({
		articles, history, site, watcher, root: projectRoot, localOnly: Boolean(testBlogRoot),
		folder: resolve(privateRoot, '.retainnote-cache', 'page-sharing'),
		client: builds?.fixed ? builds.folder : null,
	}), hub => hub.close());
	life.onUpgrade((request, socket, head) => sharing.upgrade(request, socket, head, life.live.upgradeShare));
	life.onStart(() => sharing.resume());
	return { sharing };
}
