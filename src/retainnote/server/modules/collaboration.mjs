import { resolve } from 'node:path';
import { LiveArticles } from '../collab/live-articles.mjs';

export const collaborationModule = {
	name: 'collaboration',
	requires: ['privateRoot', 'articles', 'watcher', 'logger'],
	provides: ['liveArticles'],
	install: installCollaboration,
};

function installCollaboration({ privateRoot, articles, watcher, logger }, life) {
	// 实时协同（试验）: the pages open with it on share one document per page (server/collab/), by a WebSocket on this
	// port; kept in the notes' .retainnote-cache/collab (the browser tests': beside their blog/).
	const liveArticles = new LiveArticles({
		folder: resolve(privateRoot, '.retainnote-cache', 'collab'),
		snapshot: (slug) => articles.snapshot(slug),
		watcher,
		log: (message) => logger.warn(message),
	});
	life.onUpgrade((...args) => liveArticles.upgrade(...args));
	life.onClose(() => liveArticles.close());
	return { liveArticles };
}
