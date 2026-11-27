import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * A stand-in for QQ's bot platform on this machine, for the tests (never QQ itself): 扫码登录, the token, the gateway's address,
 * sending one-to-one messages (each kept in `sent`), and the gateway: a WebSocket speaking its opcodes (Hello,
 * Identify → READY, Resume → RESUMED, Heartbeat → ack), through which `say` sends the bot a message from someone.
 * Its WebSocket is the least that does (RFC 6455: text frames, close, ping), so the tests need no package for one.
 */
export async function qqStandIn({ appId = '102000001', secret = 'stand-in-secret', heartbeat = 30_000, expiresIn = 7200, markdown = true } = {}) {
	const state = { tasks: /** @type {any[]} */ ([]), polls: 0, tokens: 0, identified: /** @type {any[]} */ ([]), resumed: 0, heartbeats: 0, sent: /** @type {any[]} */ ([]), refused: /** @type {any[]} */ ([]), sockets: new Set(), seq: 0, messages: 0, markdown, proactive: true, expireFileReplies: false, dropFileReceipt: false };
	const uploads = new Map();
	const server = createServer(async (request, response) => {
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {};
		const answer = (status, value) => {
			response.writeHead(status, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify(value));
		};
		const url = new URL(request.url, 'http://stand-in');
		// 扫码登录 (qq-login.mjs): a task for the key; polled, waiting till `scan`, then the bot, its secret sealed.
		if (request.method === 'POST' && url.pathname === '/lite/create_bind_task') {
			if (request.headers.accept !== 'application/json') return answer(200, { retcode: -1, msg: 'browser check' });
			const task = `task-${state.tasks.length + 1}`;
			state.tasks.push({ task, key: body.key, scanned: null });
			return answer(200, { retcode: 0, msg: 'ok', data: { task_id: task } });
		}
		if (request.method === 'POST' && url.pathname === '/lite/poll_bind_result') {
			state.polls += 1;
			const task = state.tasks.find((each) => each.task === body.task_id);
			if (!task) return answer(200, { retcode: 1, msg: 'no such task' });
			if (task.expired) return answer(200, { retcode: 0, data: { status: 3 } });
			if (!task.scanned) return answer(200, { retcode: 0, data: { status: 1 } });
			return answer(200, { retcode: 0, data: { status: 2, bot_appid: Number(appId), bot_encrypt_secret: seal(secret, task.key), user_openid: task.scanned } });
		}
		if (request.method === 'POST' && url.pathname === '/app/getAppAccessToken') {
			if (body.appId !== appId || body.clientSecret !== secret) return answer(200, { code: 100016, message: 'invalid appid or secret' });
			state.tokens += 1;
			return answer(200, { access_token: `token-${state.tokens}`, expires_in: String(expiresIn) });
		}
		if (!/^QQBot token-\d+$/u.test(request.headers.authorization ?? '')) return answer(401, { code: 11244, message: 'token not exist or expire' });
		if (request.method === 'GET' && url.pathname === '/gateway') return answer(200, { url: `ws://127.0.0.1:${server.address().port}/websocket` });
		const file = /^\/v2\/users\/([^/]+)\/files$/u.exec(url.pathname);
		if (request.method === 'POST' && file) {
			if (body.file_type !== 4 || body.srv_send_msg !== false || !body.file_name || !body.file_data) return answer(400, { code: 10000, message: 'invalid file upload' });
			const file_info = `file-${uploads.size + 1}`;
			uploads.set(file_info, { openid: decodeURIComponent(file[1]), name: body.file_name, bytes: Buffer.from(body.file_data, 'base64') });
			return answer(200, { file_info, ttl: 60 });
		}
		const to = /^\/v2\/users\/([^/]+)\/messages$/u.exec(url.pathname);
		if (request.method === 'POST' && to) {
			if (body.msg_type === 2 && !state.markdown) {
				state.refused.push(body);
				return answer(400, { code: 11255, message: 'markdown is not allowed for this bot' });
			}
			if (!body.msg_id && !state.proactive) return answer(400, { code: 40034025, message: 'user refused proactive message' });
			const openid = decodeURIComponent(to[1]);
			const uploaded = body.msg_type === 7 ? uploads.get(body.media?.file_info) : null;
			if (body.msg_type === 7 && uploaded?.openid !== openid) return answer(400, { code: 304080, message: 'invalid file info' });
			if (uploaded && body.msg_id && state.expireFileReplies) return answer(400, { code: 304103, message: 'reply expired' });
			state.sent.push({ openid, ...body, ...(uploaded ? { file: uploaded } : {}), text: body.msg_type === 2 ? body.markdown?.content : body.content });
			if (uploaded && state.dropFileReceipt) return response.destroy();
			return answer(200, { id: `sent-${state.sent.length}`, timestamp: new Date().toISOString() });
		}
		answer(404, { code: 404, message: 'not found' });
	});
	server.on('upgrade', (request, socket) => {
		const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
		socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
		const peer = { socket, send: (payload) => socket.write(frame(1, Buffer.from(JSON.stringify(payload)))), close: (code = 1000) => { socket.write(frame(8, Buffer.from([code >> 8, code & 255]))); socket.end(); } };
		state.sockets.add(peer);
		socket.on('close', () => state.sockets.delete(peer));
		socket.on('error', () => state.sockets.delete(peer));
		let kept = Buffer.alloc(0);
		socket.on('data', (data) => {
			kept = Buffer.concat([kept, data]);
			for (let read = unframe(kept); read; read = unframe(kept)) {
				kept = kept.subarray(read.length);
				if (read.op === 8) {
					peer.close();
					return;
				}
				if (read.op === 9) socket.write(frame(10, read.payload));
				if (read.op !== 1) continue;
				const { op, d } = JSON.parse(read.payload.toString('utf8'));
				if (op === 2) {
					state.identified.push(d);
					peer.send({ op: 0, s: ++state.seq, t: 'READY', d: { version: 1, session_id: `session-${state.identified.length}`, user: { id: 'bot', username: 'RetainNote', bot: true }, shard: [0, 1] } });
				} else if (op === 6) {
					state.resumed += 1;
					peer.send({ op: 0, s: ++state.seq, t: 'RESUMED', d: '' });
				} else if (op === 1) {
					state.heartbeats += 1;
					peer.send({ op: 11 });
				}
			}
		});
		peer.send({ op: 10, d: { heartbeat_interval: heartbeat } });
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const base = `http://127.0.0.1:${server.address().port}`;
	return {
		base,
		appId,
		secret,
		state,
		/** `content` written to the bot by `openid`, as QQ tells it; its message id. */
		say(openid, content) {
			const id = `message-${++state.messages}`;
			for (const peer of state.sockets) peer.send({ op: 0, s: ++state.seq, t: 'C2C_MESSAGE_CREATE', id: `event-${state.messages}`, d: { id, content, timestamp: new Date().toISOString(), author: { user_openid: openid } } });
			return id;
		},
		/** The code of the last 扫码登录 scanned by `openid` with phone QQ. */
		scan(openid) {
			state.tasks.at(-1).scanned = openid;
		},
		/** The code of the last 扫码登录 expired. */
		expire() {
			state.tasks.at(-1).expired = true;
		},
		/** The gateway's connections closed by it (`code`), as QQ does now and then. */
		drop(code = 4009) {
			for (const peer of state.sockets) peer.close(code);
		},
		close() {
			for (const peer of state.sockets) peer.socket.destroy();
			return new Promise((resolve) => server.close(() => resolve()));
		},
	};
}

/** `text` sealed as QQ seals a bot's secret for 扫码登录: IV, AES-256-GCM ciphertext, tag, in base64. */
function seal(text, key) {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64'), iv);
	const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('base64');
}

/** A frame from the server (not masked). */
function frame(op, payload) {
	const length = payload.length;
	const head = length < 126 ? Buffer.from([0x80 | op, length]) : length < 65_536 ? Buffer.from([0x80 | op, 126, length >> 8, length & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127]), bigLength(length)]);
	return Buffer.concat([head, payload]);
}

function bigLength(length) {
	const bytes = Buffer.alloc(8);
	bytes.writeBigUInt64BE(BigInt(length));
	return bytes;
}

/** A whole frame from a client (masked) at the start of `data`, or null until it has come. */
function unframe(data) {
	if (data.length < 2) return null;
	const op = data[0] & 0x0f;
	let length = data[1] & 0x7f;
	let at = 2;
	if (length === 126) {
		if (data.length < 4) return null;
		length = data.readUInt16BE(2);
		at = 4;
	} else if (length === 127) {
		if (data.length < 10) return null;
		length = Number(data.readBigUInt64BE(2));
		at = 10;
	}
	const masked = (data[1] & 0x80) !== 0;
	const mask = masked ? data.subarray(at, at + 4) : null;
	if (masked) at += 4;
	if (data.length < at + length) return null;
	const payload = Buffer.from(data.subarray(at, at + length));
	if (mask) for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
	return { op, payload, length: at + length };
}
