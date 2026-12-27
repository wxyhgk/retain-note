/** A request's address, said without its pages' and conversations' names: `GET /api/retainnote/conversations/*\/prompt`. */
export function addressLabel(method, url) {
	const pathname = (url ?? '/').split('?', 1)[0];
	const parts = pathname.split('/').filter(Boolean).slice(0, 6).map((part) => (/^[A-Za-z][A-Za-z.-]{0,30}$/u.test(part) ? part : '*'));
	return `${method ?? 'GET'} /${parts.join('/')}`;
}

/** A request followed by `loop` (watchLoop) till its answer ends or it is let go of. */
export function trackRequest(loop, request, response) {
	// A test's stand-in answer may not say when it ends: not followed.
	if (!loop || typeof response?.once !== 'function') return;
	const done = loop.track(addressLabel(request.method, request.url));
	response.once('close', done);
}
