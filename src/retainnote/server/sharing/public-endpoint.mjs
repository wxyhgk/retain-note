import { isIP } from 'node:net';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';
import { check, RoomError } from './room-error.mjs';

export function privateAddress(address = '') {
	const ip = address.replace(/^::ffff:/u, '');
	if (isIP(ip) !== 4) return false;
	const [a, b] = ip.split('.').map(Number);
	return a === 127 || a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
		|| (a === 100 && b >= 64 && b < 128);
}

function externalHost(host) {
	if (isIP(host) === 4) {
		const [a, b] = host.split('.').map(Number);
		return a !== 0 && a < 224 && !privateAddress(host) && !(a === 169 && b === 254);
	}
	if (isIP(host) === 6) return /^[23][a-f\d]{3}:/iu.test(host);
	return host.includes('.') && !host.endsWith('.localhost') && host.length <= 253
		&& host.split('.').every(part => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/iu.test(part));
}

// Accept a bare address (default guest port) or a complete HTTPS origin (default
// HTTPS port). No paths: the guest bundle uses absolute asset and socket URLs.
export function publicUrl(value, port = 4345) {
	const invalid = t('请填写公网 IP 或 HTTPS 域名，可带端口，请勿包含账号、路径或参数');
	const raw = typeof value === 'string' ? value.trim() : '';
	check(raw && raw.length <= 300, invalid);
	const https = /^https:\/\//iu.test(raw);
	const address = raw.replace(/^https:\/\//iu, '').replace(/\/$/u, '');
	const authority = isIP(address) === 6 ? '[' + address + ']' : address;
	check(/^(?:\[[a-f\d:]+\]|[a-z\d.-]+)(?::\d{1,5})?$/iu.test(authority), invalid);
	let url;
	try { url = new URL('https://' + authority); } catch { throw new RoomError(invalid); }
	const host = url.hostname.replace(/^\[|\]$/gu, '');
	check(externalHost(host) && url.port !== '0', invalid);
	// Reject legacy numerical spellings (octal, hex and abbreviated IPv4).
	if (isIP(host) === 4) check(authority.split(':')[0] === host, invalid);
	if (!https && !/:\d+$/u.test(authority)) url.port = String(port);
	return url.href;
}

// Configuration comes only from the process running this server. The browser
// never chooses a bind address, an on-disk file, or a proxy trust policy.
export function publicConfig(env = process.env) {
	const get = name => ownEnv('SHARE_' + name, env);
	const mode = get('PUBLIC_MODE') ?? 'direct';
	if (mode === 'off') return { mode: 'off' };
	try {
		const port = Number(get('PUBLIC_PORT') ?? 4345);
		check(Number.isInteger(port) && port > 0 && port <= 65535 && ![4321, 4343, 4344].includes(port),
			t('请为公网访客配置独立有效的监听端口'));
		check(mode === 'direct' || mode === 'proxy', t('公网模式仅支持 direct、proxy 或 off'));
		const url = get('PUBLIC_URL') ? publicUrl(get('PUBLIC_URL'), port) : '';
		const cert = get('TLS_CERT'), key = get('TLS_KEY');
		check(mode !== 'proxy' || url, t('反向代理模式需要设置公网 HTTPS 地址'));
		check(!cert && !key || cert && key && mode === 'direct' && url,
			t('自有证书需要同时设置直连公网地址、证书和私钥文件'));
		return { mode, url, port, cert, key };
	} catch (error) {
		return { mode: 'off', error: error instanceof RoomError ? error.message : t('公网共享配置有误') };
	}
}

export function publicTarget(config, value) {
	check(config.mode !== 'off', config.error || t('服务器已禁用公网共享'));
	const url = publicUrl(value || config.url, config.port);
	check(!config.url || config.url === url, t('请使用服务器指定的公网地址'));
	const host = new URL(url).hostname.replace(/^\[|\]$/gu, '');
	return {
		url, host, mode: config.mode, port: config.port, managed: !!config.url,
		bind: config.mode === 'proxy' ? '127.0.0.1' : isIP(host) === 6 ? '::' : '0.0.0.0',
	};
}

// An existing invitation never changes origin or silently switches from a
// loopback proxy to a listener on all interfaces after a restart.
export function matchesTarget(link, target) {
	return target ? link.publicUrl === target.url && link.publicMode === target.mode && link.managed === target.managed
		: link.publicUrl === undefined;
}
