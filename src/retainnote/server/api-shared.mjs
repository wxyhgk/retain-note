import { pipeline } from 'node:stream/promises';
import { RetainNotePathError } from '../../articles/bundle-paths.mjs';
import { t } from '@blog/i18n/index.mjs';
import { refuse } from './refusal.mjs';

// Route handlers in other packages and every router generation must agree on this symbol.
const REPLY = Symbol('retainnote.reply');

/** An answer with another status than 200 (201 made, 202 begun, 404…). */
export function reply(status, value) {
	return { [REPLY]: status, value };
}

/** An error the API answers with `status` (refusal.mjs, where the parts it asks take it from). */
export { refuse };

export function readReply(answer) {
	return answer && typeof answer === 'object' && REPLY in answer ? { status: answer[REPLY], value: answer.value } : { status: 200, value: answer };
}

export function sendJson(response, status, data) {
	// A file was being sent when it failed (the page went away): nothing more can be said.
	if (response.headersSent) {
		response.destroy?.();
		return;
	}
	response.statusCode = status;
	response.setHeader('Content-Type', 'application/json; charset=utf-8');
	response.setHeader('Cache-Control', 'no-store');
	response.end(JSON.stringify(data));
}

export function decodePathComponent(component) {
	try {
		return decodeURIComponent(component);
	} catch {
		throw new RetainNotePathError(t('资源 URL 编码无效'));
	}
}

/** Streams a file (of an article, of the drive): a log of hundreds of megabytes is served like a picture. */
export async function sendFile(response, resource) {
	// Asked in part (a video's player seeking; WebKit plays nothing it cannot ask in part): those bytes.
	response.setHeader('Accept-Ranges', 'bytes');
	if (resource.range === 'unsatisfiable') {
		response.statusCode = 416;
		response.setHeader('Content-Range', `bytes */${resource.size}`);
		response.end();
		return;
	}
	const { range } = resource;
	response.statusCode = range ? 206 : 200;
	response.setHeader('Content-Type', resource.contentType);
	response.setHeader('Content-Length', range ? range.end - range.start + 1 : resource.size);
	if (range) response.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${resource.size}`);
	response.setHeader('Cache-Control', 'no-store');
	response.setHeader('X-Content-Type-Options', 'nosniff');
	// Chrome's PDF viewer does not open in a sandboxed page; a PDF is not a page that could run the RetainNote's API.
	if (!String(resource.contentType).startsWith('application/pdf')) response.setHeader('Content-Security-Policy', 'sandbox');
	try {
		await pipeline(resource.body, response);
	} finally {
		// The page may have gone before the file was opened: the pipeline then refuses, and leaves the file open. One found
		// open by the garbage collector ends the whole server (Node 26).
		resource.body.destroy();
	}
}

/** Server-sent events to `response` until the page goes away: `subscribe(send)` returns how to stop. */
export function sendEvents(request, response, subscribe) {
	response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
	response.write('retry: 2000\n\n');
	// Named (`event: …`), or the page's plain messages.
	const stop = subscribe((data, event, id) => {
		const name = event ? `event: ${event}\n` : '';
		const cursor = id ? `id: ${id}\n` : '';
		return response.write(`${name}${cursor}data: ${JSON.stringify(data)}\n\n`);
	});
	// A comment now and then keeps the connection from looking idle.
	const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), 25_000);
	// The connection holds the server up while it is open; this timer alone never does.
	keepAlive.unref?.();
	request.on('close', () => {
		clearInterval(keepAlive);
		stop();
	});
}
