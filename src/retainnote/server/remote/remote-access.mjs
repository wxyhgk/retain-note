import { createHash, randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { constants as zlib, createBrotliCompress, createGzip } from 'node:zlib';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { compressionFor } from './compression.live.mjs';
export { compressionFor };
import { pairingPage } from './pairing-page.mjs';
import { localCertificate } from './certificate.mjs';

/**
 * 其他设备访问: the RetainNote opened from another device of the author's (the RetainNote's iPad app, or a browser on another
 * computer), over the Wi-Fi or Tailscale. The RetainNote's own server listens on this machine only; this is a door of its own, off unless turned on
 * (设置 › 其他设备访问), in front of it:
 *
 * - HTTPS, with a certificate of its own (made once, `.retainnote-cache/remote/`); the app trusts that one only, by the
 *   fingerprint the pairing code gave it, so no one on the network reads or changes what goes through. A browser
 *   warns of it (no authority signed it): the author checks its fingerprint against the one the Mac shows.
 * - Only a device paired lets in: paired by a code shown on this machine (a QR code, 5 minutes, once; a browser not
 *   paired is shown a page to type it in, pairing-page.mjs), it is given a key of its own (kept as its hash in the
 *   settings), sent with each request (a cookie); removed, it is out.
 * - What it asks is passed on to the RetainNote as this machine's own page asks it (its address, its origin), marked as
 *   from another device (`x-retainnote-remote`): what only this machine may do (this door's own settings) refuses it.
 * - What comes back is compressed on the way (`compressionFor`): the RetainNote's server sends its page as its sources
 *   are, hundreds of modules, tens of megabytes, which this machine reads from itself but another device over a
 *   network, maybe a phone's.
 */

export const REMOTE_PORT = 4343;
const COOKIE = 'retainnote_device';
const CODE_LIFE = 5 * 60_000;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const hash = (text) => createHash('sha256').update(text).digest();
const cookieOf = (header) => /(?:^|;\s*)retainnote_device=([A-Za-z0-9_-]{20,})/u.exec(header ?? '')?.[1] ?? null;

/**
 * The names of a Wi-Fi's or a wire's interface: macOS's (`en0`, `bridge0`), and Linux's, the kernel's own (`eth0`, `wlan0`)
 * and systemd's, by where the card is (`eno1`, `end0`, `ens5`, `enp3s0`, `wlp2s0`) or by its MAC (`enx…`). Not a
 * container's (`docker0`, `br-…`, `veth…`) nor a VPN's (`tun0`, `utun4`).
 */
const LAN_INTERFACE = /^(?:(?:en|eth|bridge|wlan)\d|(?:en|wl)(?:[ods]\d|(?:P\d+)?p\d+s\d|x[\da-f]{12}$))/u;

/**
 * Whether an interface of Windows' is a Wi-Fi's or a wire's. Named there in the system's language, and as the author likes:
 * so any is, but what is known to be made by a program. By name: VMware's, VirtualBox's. By MAC: Hyper-V's switches
 * (WSL's, Docker's: 00:15:5d; one put on the real card has that card's MAC and its address), VirtualBox's (0a:00:27),
 * OpenVPN's TAP (00:ff), WireGuard's (none). Hyper-V's by its name too: a Windows in a virtual machine has such a MAC on its own wire.
 */
const windowsLan = (name, mac = '') =>
	!(/^vEthernet\b/iu.test(name) && /^00:15:5d/iu.test(mac)) && !/VMware Network Adapter|VirtualBox Host-Only/iu.test(name) && !/^(?:0a:00:27|00:ff|00:00:00:00:00:00$)/iu.test(mac);

/** This machine's addresses another device may reach it by: the Wi-Fi's (and the wire's), Tailscale's (100.64.0.0/10). */
export function reachableAddresses(interfaces = networkInterfaces(), platform = process.platform) {
	const found = [];
	for (const [name, entries] of Object.entries(interfaces)) {
		for (const entry of entries ?? []) {
			if (entry.internal || entry.family !== 'IPv4') continue;
			const [first, second] = entry.address.split('.').map(Number);
			const tailscale = first === 100 && second >= 64 && second <= 127;
			// 169.254: Windows' own, given a card with no network on it.
			const lan = platform === 'win32' ? windowsLan(name, entry.mac) && !(first === 169 && second === 254) : LAN_INTERFACE.test(name);
			if (tailscale || lan) found.push({ kind: tailscale ? 'tailscale' : 'lan', host: entry.address });
		}
	}
	return found;
}

export class RemoteAccess {
	/**
	 * @param {{ settingsFile: string, folder: string, target(): number | null, opened?: () => void, port?: number, listenHost?: string }} options
	 *   `folder` keeps the certificate; `target` is the RetainNote's own server's port (null before it listens); `opened`
	 *   is told when the door opens.
	 */
	constructor({ settingsFile, folder, target, opened = () => {}, port, listenHost = '0.0.0.0' }, handlers = () => ({ pairingPage, compressionFor }), { listener, state, dispatch } = {}) {
		this.listener = listener ?? { server: null };
		this.dispatch = dispatch ?? (() => this);
		this.handlers = handlers;
		this.settingsFile = settingsFile;
		this.folder = folder;
		this.target = target;
		this.opened = opened;
		this.wanted = port;
		this.listenHost = listenHost;
		this.fingerprint = state?.fingerprint;
		/** The pairing code shown now: `{ code, expires, tries }`. */
		this.code = state?.code ?? null;
		this.seen = new Map(state?.seen);
	}

	get server() { return this.listener.server; }

	snapshot() {
		return { code: this.code, seen: [...this.seen], fingerprint: this.fingerprint };
	}

	async #settings() {
		// Asked at each request (a page is hundreds): read again a few seconds on, or once changed here.
		if (this.kept && Date.now() - this.kept.at < 3000) return this.kept.value;
		const kept = (await readSettings(this.settingsFile)).remote;
		const value = { enabled: kept?.enabled === true, port: Number.isInteger(kept?.port) ? kept.port : REMOTE_PORT, devices: Array.isArray(kept?.devices) ? kept.devices : [] };
		this.kept = { at: Date.now(), value };
		return value;
	}

	async #save(change) {
		this.kept = null;
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, remote: change({ enabled: false, port: REMOTE_PORT, devices: [], ...(settings.remote ?? {}) }) }));
	}

	/** Keep existing PEM files and their paired fingerprint on every platform. */
	async #certificate() {
		const key = join(this.folder, 'key.pem');
		const cert = join(this.folder, 'cert.pem');
		if (!existsSync(key) || !existsSync(cert)) {
			await mkdir(this.folder, { recursive: true });
			const pair = await localCertificate([...reachableAddresses().map(entry => entry.host), '127.0.0.1'], 'RetainNote', 3650);
			await writeFile(key, pair.key, { mode: 0o600 });
			await writeFile(cert, pair.cert, { mode: 0o600 });
		}
		const [keyText, certText] = await Promise.all([readFile(key, 'utf8'), readFile(cert, 'utf8')]);
		return { key: keyText, cert: certText, fingerprint: new X509Certificate(certText).fingerprint256 };
	}

	/** How it is: on or not, where it can be reached, the devices paired (their keys not given). */
	async shown() {
		const { enabled, devices } = await this.#settings();
		const port = this.server?.address()?.port ?? null;
		return {
			enabled,
			running: Boolean(this.server),
			port,
			addresses: port ? reachableAddresses() : [],
			fingerprint: this.server ? this.fingerprint : null,
			devices: devices.map(({ id, name, kind, added, seen }) => ({ id, name, kind: kind === 'browser' ? 'browser' : 'app', added, seen: this.seen.get(id) ?? seen ?? null })),
		};
	}

	/** Turned on (it starts, and starts again with the RetainNote from now on) or off (it stops, the codes with it). */
	async setEnabled(enabled) {
		await this.#save((remote) => ({ ...remote, enabled: Boolean(enabled) }));
		if (enabled) await this.start();
		else await this.stop();
		return this.shown();
	}

	/** Started, if it is turned on (as the RetainNote starts). */
	async resume() {
		if ((await this.#settings()).enabled) await this.start();
	}

	async start() {
		if (this.server) return;
		const { key, cert, fingerprint } = await this.#certificate();
		this.fingerprint = fingerprint;
		const dispatch = this.dispatch;
		const server = createServer({ key, cert }, (request, response) => void dispatch().handle(request, response));
		server.on('upgrade', (request, socket, head) => void dispatch().upgrade(request, socket, head));
		const port = this.wanted ?? (await this.#settings()).port;
		await new Promise((done, failed) => {
			server.once('error', failed);
			server.listen(port, this.listenHost, () => {
				server.off('error', failed);
				done();
			});
		});
		this.listener.server = server;
		this.opened();
	}

	async stop() {
		this.code = null;
		const server = this.server;
		this.listener.server = null;
		if (!server) return;
		server.closeAllConnections?.();
		await new Promise((done) => server.close(() => done()));
	}

	/**
	 * A code to pair a device with, for 5 minutes, once: shown as a QR code, with what the app needs to reach this
	 * machine and trust it (its addresses, the port, the certificate's fingerprint).
	 */
	async pairingCode() {
		if (!this.server) throw Object.assign(new Error(t('先打开其他设备访问')), { statusCode: 409 });
		const code = Array.from(randomBytes(8), (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
		this.code = { code, expires: Date.now() + CODE_LIFE, tries: 0 };
		const { port, addresses, fingerprint } = await this.shown();
		const pairing = { v: 1, name: hostname().replace(/\.local$/u, ''), hosts: addresses.map((address) => address.host), port, fp: fingerprint, code };
		return { code, expires: this.code.expires, pairing: JSON.stringify(pairing) };
	}

	async removeDevice(id) {
		await this.#save((remote) => ({ ...remote, devices: (remote.devices ?? []).filter((device) => device.id !== id) }));
		return this.shown();
	}

	/** The device a request comes from, by its key; null for none paired. */
	async #device(request) {
		const key = cookieOf(request.headers.cookie) ?? /^Bearer ([A-Za-z0-9_-]{20,})$/u.exec(request.headers.authorization ?? '')?.[1];
		if (!key) return null;
		const wanted = hash(key);
		const { devices } = await this.#settings();
		const device = devices.find((each) => typeof each.keyHash === 'string' && timingSafeEqual(Buffer.from(each.keyHash, 'hex'), wanted));
		if (device) this.seen.set(device.id, Date.now());
		return device ?? null;
	}

	/** `POST /pair {code, name, kind}`: the code shown here, still good, makes a device (the app's, or a browser) and gives it its key. */
	async #pair(request, response) {
		const chunks = [];
		for await (const chunk of request) {
			chunks.push(chunk);
			if (chunks.reduce((sum, each) => sum + each.length, 0) > 4096) return send(response, 413, { error: t('太长了') });
		}
		let asked;
		try {
			asked = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		} catch {
			return send(response, 400, { error: t('配对请求无效') });
		}
		const shown = this.code;
		const typed = String(asked?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/gu, '');
		if (!shown || Date.now() > shown.expires) return send(response, 403, { error: t('配对码过期了：在 Mac 上重新生成一个') });
		if (shown.tries >= 10) {
			this.code = null;
			return send(response, 403, { error: t('试错太多次：在 Mac 上重新生成配对码') });
		}
		if (typed.length !== shown.code.length || !timingSafeEqual(Buffer.from(typed), Buffer.from(shown.code))) {
			shown.tries += 1;
			return send(response, 403, { error: t('配对码不对') });
		}
		this.code = null;
		const key = randomBytes(32).toString('base64url');
		const device = { id: randomBytes(8).toString('hex'), name: String(asked?.name ?? '').trim().slice(0, 60) || t('一台设备'), kind: asked?.kind === 'browser' ? 'browser' : 'app', keyHash: hash(key).toString('hex'), added: Date.now() };
		await this.#save((remote) => ({ ...remote, devices: [...(remote.devices ?? []), device] }));
		response.setHeader('Set-Cookie', `${COOKIE}=${key}; Path=/; Max-Age=315360000; HttpOnly; Secure; SameSite=Strict`);
		return send(response, 200, { id: device.id, key });
	}

	async handle(request, response) {
		const { pairingPage, compressionFor } = this.handlers();
		const path = (request.url ?? '/').split('?', 1)[0];
		if (request.method === 'POST' && path === '/pair') return this.#pair(request, response);
		const device = await this.#device(request);
		if (!device) {
			// A browser's page: where it is paired. What else is asked (its scripts, the app's calls): refused.
			if (request.method === 'GET' && /text\/html/u.test(request.headers.accept ?? '')) {
				const { html, headers } = pairingPage({ mac: hostname().replace(/\.local$/u, '') });
				response.writeHead(401, headers);
				return response.end(html);
			}
			return send(response, 401, { error: t('这台设备还没有配对') });
		}
		const port = this.target();
		if (!port) return send(response, 503, { error: t('RetainNote 还没有启动完') });
		// `localhost`, not 127.0.0.1: the RetainNote's server listens on `localhost`, which may be ::1 only (as on macOS); Node tries both.
		const upstream = httpRequest({ host: 'localhost', port, autoSelectFamily: true, method: request.method, path: request.url, headers: passedOn(request.headers, port, device) }, (answer) => {
			const headers = { ...answer.headers };
			// What the RetainNote sends to itself (its own address in full): to this door's.
			if (typeof headers.location === 'string') headers.location = headers.location.replace(new RegExp(`^https?://(?:localhost|127\\.0\\.0\\.1):${port}`, 'u'), `https://${request.headers.host}`);
			const encoding = compressionFor(request, answer);
			if (!encoding) {
				response.writeHead(answer.statusCode ?? 502, headers);
				pipeline(answer, response, () => {});
				return;
			}
			const length = Number(headers['content-length']);
			delete headers['content-length'];
			headers['content-encoding'] = encoding;
			headers.vary = headers.vary ? `${headers.vary}, Accept-Encoding` : 'Accept-Encoding';
			// Not the same bytes as the RetainNote's any more: its tag only weakly theirs.
			if (typeof headers.etag === 'string' && !headers.etag.startsWith('W/')) headers.etag = `W/${headers.etag}`;
			response.writeHead(answer.statusCode ?? 200, headers);
			const squeeze = encoding === 'br' ? createBrotliCompress({ params: { [zlib.BROTLI_PARAM_QUALITY]: 5, [zlib.BROTLI_PARAM_SIZE_HINT]: length } }) : createGzip({ level: 6 });
			pipeline(answer, squeeze, response, () => {});
		});
		upstream.on('error', () => {
			if (response.destroyed) return;
			if (!response.headersSent) send(response, 502, { error: t('连不上 RetainNote') });
			else response.destroy();
		});
		response.once('close', () => {
			if (!response.writableFinished) upstream.destroy();
		});
		request.pipe(upstream);
	}

	/** A WebSocket (the terminal, Vite's line to the page): let through as the RetainNote's own page's, once the device is known. */
	async upgrade(request, socket, head) {
		const port = this.target();
		const device = port ? await this.#device(request) : null;
		if (!port || !device) {
			socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
			return;
		}
		const upstream = connect({ port, host: 'localhost', autoSelectFamily: true }, () => {
			const headers = passedOn(request.headers, port, device);
			const lines = [`${request.method} ${request.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([name, value]) => [value].flat().map((each) => `${name}: ${each}`))];
			upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
			if (head?.length) upstream.write(head);
			upstream.pipe(socket);
			socket.pipe(upstream);
		});
		const end = () => {
			upstream.destroy();
			socket.destroy();
		};
		// Either end closed (or failed): the other with it.
		for (const side of [upstream, socket]) {
			side.on('error', end);
			side.on('close', end);
		}
	}
}

/**
 * A request's headers as the RetainNote is to see them: asked of itself (its address, its origin), from another device,
 * which one (`x-retainnote-device`, its name as paired, URI-encoded: who changed a page, said on the others).
 */
export function passedOn(headers, port, device = null) {
	const local = `localhost:${port}`;
	const passed = { ...headers, host: local, 'x-retainnote-remote': '1' };
	delete passed['x-retainnote-device'];
	if (device?.name) passed['x-retainnote-device'] = encodeURIComponent(device.name);
	if (passed.origin) passed.origin = `http://${local}`;
	if (passed.referer) passed.referer = passed.referer.replace(/^https?:\/\/[^/]+/u, `http://${local}`);
	// The device's key is this door's, not the RetainNote's.
	if (passed.cookie) {
		passed.cookie = passed.cookie.split(/;\s*/u).filter((part) => !part.startsWith(`${COOKIE}=`)).join('; ');
		if (!passed.cookie) delete passed.cookie;
	}
	delete passed.authorization;
	return passed;
}

function send(response, status, value) {
	response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
	response.end(JSON.stringify(value));
}
