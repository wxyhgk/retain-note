import { resolve } from 'node:path';
import { ShareHub } from '../sharing/hub.mjs';

export const sharingModule = {
	name: 'sharing',
	requires: ['projectRoot', 'privateRoot', 'articles', 'history', 'site', 'watcher', 'builds', 'testBlogRoot'],
	provides: ['sharing'],
	install: installSharing,
};

function installSharing({ projectRoot, privateRoot, articles, history, site, watcher, builds, testBlogRoot }, life) {
	const sharing = new ShareHub({
		articles, history, site, watcher, root: projectRoot, localOnly: Boolean(testBlogRoot),
		folder: resolve(privateRoot, '.retainnote-cache', 'page-sharing'),
		client: builds?.fixed ? builds.folder : null,
	});
	life.onUpgrade((...args) => sharing.upgrade(...args));
	life.onStart(() => sharing.resume());
	life.onClose(() => sharing.close());
	return { sharing };
}
