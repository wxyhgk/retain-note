import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { localCertificate } from '../remote/certificate.mjs';
import { buildGuest } from './guest-build.mjs';

export function privateAddress(address = '') {
	const [a, b] = address.replace(/^::ffff:/u, '').split('.').map(Number);
	return a === 127 || a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
		|| (a === 100 && b >= 64 && b < 128);
}

export function addresses() {
	return [...new Set(Object.values(networkInterfaces()).flat().filter(ip =>
		ip && !ip.internal && ip.family === 'IPv4' && privateAddress(ip.address)).map(ip => ip.address))];
}

async function certificate(folder, hosts) {
	await mkdir(folder, { recursive: true, mode: 0o700 });
	const file = join(folder, 'tls.json');
	try {
		const pair = JSON.parse(await readFile(file, 'utf8'));
		if (Date.parse(new X509Certificate(pair.cert).validTo) > Date.now() + 86400000) return pair;
	} catch (error) {
		if (error.code !== 'ENOENT') throw error;
	}
	const pair = await localCertificate(hosts, 'RetainNote Share', 365);
	await writeFile(file, JSON.stringify(pair), { mode: 0o600 });
	return pair;
}

const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RetainNote</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/guest.css"></head><body style="margin:0"><div id="share-root"></div><script src="/guest.js" defer></script></body></html>';
export async function listenForGuests(hub) {
	const hosts = hub.localOnly ? ['127.0.0.1'] : [...addresses(), '127.0.0.1'];
	const pair = await certificate(hub.folder, hosts);
	const folder = hub.client || join(hub.folder, 'client');
	if (!hub.client) await buildGuest(hub.root, folder);
	const assets = new Map([
		['/', ['text/html', html]],
		['/guest.js', ['text/javascript', await readFile(join(folder, 'guest.js'))]],
		['/guest.css', ['text/css', await readFile(join(folder, 'guest.css'))]],
	]);
	const allowed = req => privateAddress(req.socket.remoteAddress) && hosts.some(host => req.headers.host === host + ':' + req.socket.localPort);
	const server = createServer({ ...pair, minVersion: 'TLSv1.2' }, (req, res) => {
		const asset = assets.get(req.url);
		if (!asset || !allowed(req) || req.method !== 'GET') {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {
			'Content-Type': asset[0] + '; charset=utf-8', 'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; script-src 'self'; img-src data:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss://" + req.headers.host + "; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
		});
		res.end(asset[1]);
	});
	server.on('upgrade', (request, socket, head) => {
		if (request.url !== '/socket' || !allowed(request) || request.headers.origin !== 'https://' + request.headers.host) {
			socket.destroy();
			return;
		}
		hub.accept(request, socket, head, false);
	});
	await new Promise((done, fail) => {
		server.once('error', fail);
		server.listen(hub.localOnly ? 0 : 4344, hub.localOnly ? '127.0.0.1' : '0.0.0.0', () => {
			server.off('error', fail);
			done();
		});
	});
	const port = server.address().port;
	return { server, urls: hosts.map(host => 'https://' + host + ':' + port + '/'), fingerprint: new X509Certificate(pair.cert).fingerprint256 };
}
