import { request as httpRequest } from 'node:http';
import { RPC_HEADER } from '../rpc.mjs';

/** The AI's process not there to connect to (gone, or not yet listening): what was asked never reached it. */
const REFUSED = new Set(['ECONNREFUSED', 'ENOENT', 'EHOSTUNREACH', 'EADDRNOTAVAIL']);

/** Said of one connection, not passed on (Node's own say how each side's body goes). */
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']);
const passed = (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP.has(name.toLowerCase())));

/** `request` passed on to the AI's process as it is (its headers, its body, an answer that streams), with its token. */
export function forwardAi(request, response, host) {
	const target = new URL(request.url ?? '/', host.url);
	const upstream = httpRequest(target, {
		method: request.method,
		headers: { ...passed(request.headers), [RPC_HEADER]: host.token },
	}, (answer) => {
		response.writeHead(answer.statusCode ?? 502, passed(answer.headers));
		response.flushHeaders?.();
		answer.pipe(response);
	});
	upstream.on('error', (error) => {
		if (!response.headersSent) {
			response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
			// `code`: not reached at all (`ai-not-reached`: nothing of the request got there, so the page may send it again,
			// whatever it was), or lost on the way (`ai-no-answer`: it may have been taken; only a read is asked again).
			const code = REFUSED.has(/** @type {NodeJS.ErrnoException} */ (error).code ?? '') ? 'ai-not-reached' : 'ai-no-answer';
			response.end(JSON.stringify({ error: `RetainNote 的 AI 部分没有回应：${error.message}`, code })); // i18n-ignore: rare
		} else response.destroy(error);
	});
	// The page gone (an event stream closed): what was asked of the AI's process let go too.
	response.once('close', () => {
		if (!response.writableFinished) upstream.destroy();
	});
	request.pipe(upstream);
}
