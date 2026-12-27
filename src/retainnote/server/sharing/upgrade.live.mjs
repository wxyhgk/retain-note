import { allowedUpgrade } from '../request-origin.mjs';

export function upgradeShare(hub, request, socket, head) {
	if (request.url !== '/api/retainnote/page-share') return;
	if (!allowedUpgrade(request) || !request.headers.origin || request.headers['x-retainnote-remote']) {
		socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
		return;
	}
	hub.accept(request, socket, head, true);
}
