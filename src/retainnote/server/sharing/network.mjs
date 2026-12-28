import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer as httpsServer } from 'node:https';
import { createServer as httpServer } from 'node:http';
import { isIP } from 'node:net';
import { t } from '@blog/i18n/index.mjs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { localCertificate } from '../remote/certificate.mjs';
import { buildGuest, GUEST_FILES } from './guest-build.mjs';
import { privateAddress } from './public-endpoint.mjs';
import { RoomError } from './room-error.mjs';

export function addresses() {
	return [...new Set(Object.values(networkInterfaces()).flat().filter(ip =>
		ip && !ip.internal && ip.family === 'IPv4' && privateAddress(ip.address)).map(ip => ip.address))];
}

function covers(cert, host) {
	return isIP(host) ? cert.checkIP(host) : cert.checkHost(host, { subject: 'never' });
}

async function certificate(folder, hosts, target) {
	await mkdir(folder, { recursive: true, mode: 0o700 });
	const file = join(folder, target ? 'public-tls.json' : 'tls.json');
	try {
		const pair = JSON.parse(await readFile(file, 'utf8'));
		const cert = new X509Certificate(pair.cert);
		if (Date.parse(cert.validTo) > Date.now() + 86400000 && (!target || covers(cert, target.host))) return pair;
	} catch (error) {
		if (error.code !== 'ENOENT') throw error;
	}
	const pair = await localCertificate(hosts, 'RetainNote Share', 365);
	await writeFile(file, JSON.stringify(pair), { mode: 0o600 });
	return pair;
}

const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RetainNote</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/guest.css"></head><body style="margin:0"><div id="share-root"></div><script src="/guest.js" defer></script></body></html>';
async function tlsPair(hub, hosts, target) {
	if (!target || !hub.config.cert) return certificate(hub.folder, hosts, target);
	try {
		const [cert, key] = await Promise.all([readFile(hub.config.cert), readFile(hub.config.key)]);
		const leaf = new X509Certificate(cert);
		if (Date.parse(leaf.validFrom) > Date.now() || Date.parse(leaf.validTo) <= Date.now() ||
			!covers(leaf, target.host)) throw new Error('certificate');
		return { cert, key };
	} catch {
		throw new RoomError(t('请检查公网证书和私钥文件、证书有效期与访问地址'));
	}
}

export function acceptsGuest(req, target, hosts) {
	if (target) {
		if (req.headers.host !== new URL(target.url).host) return false;
		if (target.mode === 'proxy') {
			return req.socket.remoteAddress === '127.0.0.1' && req.headers['x-forwarded-proto'] === 'https';
		}
		return true;
	}
	return privateAddress(req.socket.remoteAddress) && hosts.some(host => req.headers.host === host + ':' + req.socket.localPort);
}

export async function listenForGuests(hub, target = null) {
	const proxy = target?.mode === 'proxy';
	const hosts = target ? [target.host] : hub.localOnly ? ['127.0.0.1'] : [...addresses(), '127.0.0.1'];
	const pair = proxy ? null : await tlsPair(hub, hosts, target);
	const folder = hub.client || join(hub.folder, 'client');
	if (!hub.client) await buildGuest(hub.root, folder);
	const assets = new Map([
		['/', ['text/html', html]],
		...(await Promise.all(Object.entries(GUEST_FILES).map(async ([name, type]) => {
			try {
				return [['/' + name, [type, await readFile(join(folder, name))]]];
			} catch (error) {
				// A client built before diagrams were drawn (this module updated under it): the page goes without them.
				if (name === 'guest-mermaid.js' && error.code === 'ENOENT') return [];
				throw error;
			}
		}))).flat(),
	]);
	const allowed = req => acceptsGuest(req, target, hosts);
	const serve = (req, res) => {
		const asset = assets.get(req.url);
		if (!asset || !allowed(req) || req.method !== 'GET') {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {
			'Content-Type': asset[0] + '; charset=utf-8', 'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; script-src 'self'; img-src data:; font-src data:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss://" + req.headers.host + "; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
		});
		res.end(asset[1]);
	};
	const server = proxy ? httpServer(serve) : httpsServer({ ...pair, minVersion: 'TLSv1.2', handshakeTimeout: 10000 }, serve);
	server.headersTimeout = 15000;
	server.requestTimeout = 30000;
	server.maxConnections = 256;
	server.on('upgrade', (request, socket, head) => {
		if (request.url !== '/socket' || !allowed(request) || request.headers.origin !== 'https://' + request.headers.host) {
			socket.destroy();
			return;
		}
		hub.accept(request, socket, head, false, target);
	});
	await new Promise((done, fail) => {
		server.once('error', fail);
		server.listen(hub.localOnly ? 0 : target?.port ?? 4344, hub.localOnly ? '127.0.0.1' : target?.bind ?? '0.0.0.0', () => {
			server.off('error', fail);
			done();
		});
	});
	const port = server.address().port;
	return {
		server, target, urls: target ? [target.url] : hosts.map(host => 'https://' + host + ':' + port + '/'),
		fingerprint: pair ? new X509Certificate(pair.cert).fingerprint256 : '',
	};
}
