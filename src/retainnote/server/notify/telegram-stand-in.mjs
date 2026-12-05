import { createServer } from 'node:http';

/**
 * A stand-in for Telegram's Bot API on this machine, for the tests (never Telegram itself): getMe, getUpdates (long
 * polling: held till an update comes or its timeout ends), sendMessage (each kept in `sent`), deleteWebhook; `say`
 * gives the bot a message from someone, `fail` makes the next calls of a method answer an error.
 */
export async function telegramStandIn({ token = '123456789:stand-in-token-AAAAAAAAAAAAAAAAAAAA', username = 'RetainNoteTestBot' } = {}) {
	const state = {
		/** What was sent: `{ chat_id, text, … }`. */
		sent: /** @type {any[]} */ ([]),
		/** Updates not yet taken (an update is taken once getUpdates is asked with an offset past it). */
		updates: /** @type {any[]} */ ([]),
		polls: 0,
		/** The calls, by method. */
		calls: /** @type {Record<string, number>} */ ({}),
		/** The next answers to give a method instead (`{ status, description, retryAfter }`), in order. */
		failures: /** @type {Record<string, any[]>} */ ({}),
		updateId: 100,
		messageId: 0,
	};
	/** Long polls waiting for an update. */
	const waiting = new Set();
	const sockets = new Set();
	const server = createServer(async (request, response) => {
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		let body = {};
		try {
			body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {};
		} catch {
			body = {};
		}
		const answer = (status, value) => {
			if (response.writableEnded || response.destroyed) return;
			response.writeHead(status, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify(value));
		};
		const found = /^\/bot([^/]+)\/(\w+)$/u.exec(new URL(request.url, 'http://stand-in').pathname);
		if (!found) return answer(404, { ok: false, error_code: 404, description: 'Not Found' });
		const [, given, method] = found;
		if (given !== token) return answer(401, { ok: false, error_code: 401, description: 'Unauthorized' });
		state.calls[method] = (state.calls[method] ?? 0) + 1;
		const failure = state.failures[method]?.shift();
		if (failure) return answer(failure.status, { ok: false, error_code: failure.status, description: failure.description ?? 'Bad Request', ...(failure.retryAfter ? { parameters: { retry_after: failure.retryAfter } } : {}) });
		if (method === 'getMe') return answer(200, { ok: true, result: { id: Number(token.split(':')[0]), is_bot: true, first_name: 'RetainNote', username } });
		if (method === 'deleteWebhook') return answer(200, { ok: true, result: true });
		if (method === 'getUpdates') {
			state.polls += 1;
			const offset = Number(body.offset) || 0;
			state.updates = state.updates.filter((update) => update.update_id >= offset);
			const give = () => answer(200, { ok: true, result: state.updates.slice() });
			if (state.updates.length || !body.timeout) return give();
			const poll = { give };
			waiting.add(poll);
			const timer = setTimeout(() => {
				waiting.delete(poll);
				give();
			}, Math.min(Number(body.timeout) || 0, 60) * 1000);
			poll.give = () => {
				clearTimeout(timer);
				waiting.delete(poll);
				give();
			};
			response.on('close', () => {
				clearTimeout(timer);
				waiting.delete(poll);
			});
			return;
		}
		if (method === 'sendMessage') {
			if (typeof body.text !== 'string' || !body.text) return answer(400, { ok: false, error_code: 400, description: 'Bad Request: message text is empty' });
			if (body.text.length > 4096) return answer(400, { ok: false, error_code: 400, description: 'Bad Request: message is too long' });
			state.sent.push({ ...body, chat_id: String(body.chat_id) });
			return answer(200, { ok: true, result: { message_id: ++state.messageId, chat: { id: body.chat_id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: body.text } });
		}
		answer(404, { ok: false, error_code: 404, description: 'Not Found: method not found' });
	});
	server.on('connection', (socket) => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const base = `http://127.0.0.1:${server.address().port}`;
	/** An update for the bot, given to the polls waiting. */
	const push = (update) => {
		state.updates.push({ update_id: ++state.updateId, ...update });
		for (const poll of [...waiting]) poll.give();
	};
	return {
		base,
		token,
		username,
		state,
		/**
		 * `text` written to the bot by the user `from` (a chat id) in a private chat (`chat`: another type, a group);
		 * `text` null: a sticker, no text.
		 */
		say(from, text, { chat = 'private' } = {}) {
			const id = Number(from);
			const message = { message_id: ++state.messageId, from: { id, is_bot: false, first_name: 'Someone' }, chat: { id: chat === 'private' ? id : -id, type: chat }, date: Math.floor(Date.now() / 1000), ...(text === null ? { sticker: { file_id: 'sticker' } } : { text }) };
			push({ message });
		},
		/** The next `count` calls of `method` answered `status` (with `retryAfter` seconds, for 429). */
		fail(method, status, { description = 'Bad Request', retryAfter = 0, count = 1 } = {}) {
			for (let index = 0; index < count; index += 1) (state.failures[method] ??= []).push({ status, description, retryAfter });
		},
		close() {
			for (const poll of [...waiting]) poll.give();
			for (const socket of sockets) socket.destroy();
			return new Promise((resolve) => server.close(() => resolve()));
		},
	};
}
