/** What compresses well (scripts, styles, pages, data, WebAssembly); pictures, videos and archives are already. */
const COMPRESSIBLE = /^(?:text\/|application\/(?:javascript|json|wasm|xml|manifest\+json)|image\/svg\+xml)/u;

/**
 * How what the RetainNote answers goes on compressed: brotli, else gzip, as the device takes them; or not at all. Only
 * what has a length: an answer that streams (the AI's, a command's output) goes as it comes, nothing held back.
 */
export function compressionFor(request, answer) {
	if (request.method === 'HEAD' || answer.statusCode !== 200) return null;
	if (answer.headers['content-encoding'] || !COMPRESSIBLE.test(answer.headers['content-type'] ?? '')) return null;
	if (!(Number(answer.headers['content-length']) > 1024)) return null;
	const accepted = String(request.headers['accept-encoding'] ?? '');
	return /\bbr\b/u.test(accepted) ? 'br' : /\bgzip\b/u.test(accepted) ? 'gzip' : null;
}
