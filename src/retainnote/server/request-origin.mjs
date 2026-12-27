/**
 * Whether a request to the API comes from the RetainNote's own pages. Its `Origin`, if it has one, is this server's
 * (scheme, host, port: the Host it was asked by, which Vite has checked), so a page of another local server (another
 * port) is refused; and the browser does not say it came from another site (`Sec-Fetch-Site`, which comes with
 * requests that have no Origin, an image's say). Programs on this machine (no Origin) are let through: they could
 * read the files anyway, and what the RetainNote itself fetches for an app never reaches here (mini-apps.mjs).
 */
export function fromRetainNote(request) {
	const origin = request.headers.origin;
	const host = request.headers.host;
	if (origin !== undefined && origin !== `http://${host}` && origin !== `https://${host}`) return false;
	const site = request.headers['sec-fetch-site'];
	return site === undefined || site === 'same-origin' || site === 'none';
}

/** The Host this server answers to by default (Vite's: localhost, *.localhost, an address): not a name pointed here. */
function localHost(host) {
	const name = String(host ?? '').replace(/:\d+$/u, '').replace(/^\[|\]$/gu, '').toLowerCase();
	return name === 'localhost' || name.endsWith('.localhost') || /^[\d.]+$/u.test(name) || /^[\da-f:]+$/u.test(name);
}

/** As api.mjs: from this machine, by the RetainNote's own page (its Origin, the browser's Sec-Fetch-Site), on a local name. */
export function allowedUpgrade(request) {
	const address = request.socket?.remoteAddress ?? '';
	const loopback = address === '::1' || address === '127.0.0.1' || address.startsWith('::ffff:127.');
	if (!loopback) return false;
	return localHost(request.headers.host) && fromRetainNote(request);
}
