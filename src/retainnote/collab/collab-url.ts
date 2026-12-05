// Adapted from Ramet packages/web/src/editor/collab-url.ts (commit abdad24).

/** Where the pages' shared documents are (server/collab/live-articles.mjs COLLAB_PATH): on the address the page came from. */
export function collabUrl(): string {
	const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
	return `${protocol}://${location.host}/api/retainnote/collab`;
}
