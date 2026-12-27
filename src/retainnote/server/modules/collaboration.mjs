import { upgradeDocument } from '../collab/upgrade.live.mjs';
import { resolve } from 'node:path';
import { LiveArticles } from '../collab/live-articles.mjs';

export const collaborationModule = {
	name: 'collaboration',
	handoff: { version: 1, forward: ['liveArticles'], methods: {} },
	live: { upgradeDocument },
	requires: ['privateRoot', 'articles', 'watcher', 'logger'],
	provides: ['liveArticles'],
	install: installCollaboration,
};

function installCollaboration({ privateRoot, articles, watcher, logger }, life) {
	// 实时协同（试验）: the pages open with it on share one document per page (server/collab/), by a WebSocket on this
	// port; kept in the notes' .retainnote-cache/collab (the browser tests': beside their blog/).
	const liveArticles = life.resource('hub', (owner, previous) => {
		const hub = new LiveArticles({
			folder: resolve(privateRoot, '.retainnote-cache', 'collab'),
			snapshot: (slug) => articles.snapshot(slug),
			watcher,
			log: (message) => logger.warn(message),
		}, previous);
		owner.onActive(() => hub.activate());
		owner.onShutdown(() => hub.close());
		return hub;
	});
	life.onUpgrade((request, socket, head) => liveArticles.upgrade(request, socket, head, life.live.upgradeDocument));
	return { liveArticles };
}
