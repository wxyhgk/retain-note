import { allowedUpgrade } from '../request-origin.mjs';
import { writerOf } from '../articles/last-writers.mjs';

/** Where the pages' WebSocket comes in, on the RetainNote's own port. */
export const COLLAB_PATH = '/api/retainnote/collab';

export function upgradeDocument(sockets, hocuspocus, request, socket, head) {
	const path = (request.url ?? '/').split('?', 1)[0];
	if (path !== COLLAB_PATH) return false;
	if (!allowedUpgrade(request)) {
		socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
		return true;
	}
	const { device } = writerOf(request.headers);
	sockets.handleUpgrade(request, socket, head, (ws) => hocuspocus.handleConnection(ws, request, { device, remote: Boolean(request.headers['x-retainnote-remote']) }));
	return true;
}
