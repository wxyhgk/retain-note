// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src-tauri/src/web_tools.rs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * A page of the web read for the RetainNote (剪藏网页, an AI's web_fetch, a link said alone in the AI panel): its address
 * looked at first, so that what the RetainNote is asked to read is never this machine or the network it is on (an AI
 * may be told an address by a page it read: an address of the author's router, of a service on this Mac, is not
 * for it); then read over HTTP, each redirect looked at again, at most so much of it, its words decoded as the page
 * says they are written; kept 15 minutes, so a page read again (clipped after the AI read it) is not asked for twice.
 *
 * `RETAINNOTE_WEB_ALLOW_LOCAL=1` lets this machine's addresses through: the tests' pages are served here.
 */

/** As a browser says it is: some sites give a robot nothing, or a page asking it to prove it is not one. */
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const TIMEOUT = 20_000;
/** At most so much of a page read: more is no article. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_URL = 2000;
const REDIRECTS = 5;
/** How long a page read is kept, and how many are. */
const KEPT_FOR = 15 * 60 * 1000;
const KEPT_MAX = 64;

export class WebError extends Error {
	/** @param {string} message @param {number} [statusCode] 400: the address refused; 502: the site, or the way to it */
	constructor(message, statusCode = 502) {
		super(message);
		this.name = 'WebError';
		this.statusCode = statusCode;
	}
}

/** This machine's addresses let through (the tests' pages). */
export const localAllowed = () => ownEnv('WEB_ALLOW_LOCAL') === '1';

/** An IPv4 address's four numbers, or null. */
function ipv4(text) {
	const parts = text.split('.');
	if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/u.test(part) && Number(part) <= 255)) return null;
	return parts.map(Number);
}

/** An IPv4 address of this machine, its network, or none to be reached (0/8, 10/8, 127/8, 169.254/16, 172.16/12, 192.168/16, 100.64/10, 198.18/15, 192.0.0/24, multicast and above). */
function blockedIpv4([a, b, c]) {
	return a === 0 || a === 10 || a === 127 || a >= 224
		|| (a === 169 && b === 254)
		|| (a === 172 && b >= 16 && b <= 31)
		|| (a === 192 && b === 168)
		|| (a === 192 && b === 0 && c === 0)
		|| (a === 100 && b >= 64 && b <= 127)
		|| (a === 198 && (b === 18 || b === 19));
}

/** An IPv6 address's eight groups (`::` filled in, an IPv4 end made two groups), or null. */
function ipv6Groups(text) {
	let address = text.toLowerCase().split('%')[0];
	const tail = /(\d+\.\d+\.\d+\.\d+)$/u.exec(address);
	if (tail) {
		const four = ipv4(tail[1]);
		if (!four) return null;
		address = `${address.slice(0, tail.index)}${((four[0] << 8) | four[1]).toString(16)}:${((four[2] << 8) | four[3]).toString(16)}`;
	}
	const [head, rest] = address.split('::');
	if (address.split('::').length > 2) return null;
	const front = head ? head.split(':') : [];
	const back = rest === undefined ? [] : rest ? rest.split(':') : [];
	const missing = 8 - front.length - back.length;
	if (rest === undefined ? missing !== 0 : missing < 1) return null;
	const groups = [...front, ...Array(rest === undefined ? 0 : missing).fill('0'), ...back];
	if (groups.length !== 8 || !groups.every((group) => /^[0-9a-f]{1,4}$/u.test(group))) return null;
	return groups.map((group) => parseInt(group, 16));
}

/** An IPv6 address of this machine or its network: ::, ::1, fc00::/7, fe80::/10, an IPv4 one (mapped, compatible) that is. */
function blockedIpv6(groups) {
	const [first] = groups;
	if (groups.slice(0, 7).every((group) => group === 0) && groups[7] <= 1) return true;
	if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00) return true;
	// ::ffff:a.b.c.d, ::a.b.c.d: the IPv4 address it is.
	if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
		return blockedIpv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]);
	}
	return false;
}

/**
 * Whether `host` (a name, or an address, IPv6 in brackets or not) is this machine or the network it is on, by how it
 * is written: localhost, *.localhost, *.local, *.internal, a name of one word (an intranet's), private and reserved
 * addresses.
 */
export function isBlockedHost(host) {
	const name = String(host ?? '').trim().replace(/\.$/u, '').toLowerCase().replace(/^\[(.*)\]$/u, '$1');
	if (!name) return true;
	if (name === 'localhost' || /\.(?:localhost|local|internal|lan|home|arpa)$/u.test(name)) return true;
	const four = ipv4(name);
	if (four) return blockedIpv4(four);
	if (name.includes(':')) {
		const groups = ipv6Groups(name);
		return groups ? blockedIpv6(groups) : true;
	}
	// One word: a machine of the network's (http://router/), never a site of the web's.
	return !name.includes('.');
}

/**
 * The address to read, as a URL: `https://` put before one without (as typed: example.com/a); refused when it is not
 * http(s), names a user and password, is too long, or is this machine or its network (isBlockedHost) unless
 * `allowLocal`.
 * @param {string} raw
 * @param {{ allowLocal?: boolean }} [options]
 */
export function normalizeFetchUrl(raw, { allowLocal = false } = {}) {
	const text = String(raw ?? '').trim();
	if (!text) throw new WebError(t('没有给网址'), 400);
	if (text.length > MAX_URL) throw new WebError(t('网址太长（超过 {max} 个字符）', { max: MAX_URL }), 400);
	let url;
	try {
		url = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(text) ? text : `https://${text}`);
	} catch {
		throw new WebError(t('这不是一个网址：{url}', { url: text.slice(0, 200) }), 400);
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new WebError(t('只能读 http 和 https 的网址（这个是 {scheme}）', { scheme: url.protocol.replace(/:$/u, '') }), 400);
	if (url.username || url.password) throw new WebError(t('网址里不能带用户名和密码'), 400);
	if (!allowLocal && isBlockedHost(url.hostname)) throw new WebError(t('不读本机和内网的地址：{host}', { host: url.hostname }), 400);
	url.hash = '';
	return url;
}

/** `url`'s name looked up: refused when it leads to this machine or its network (a name of the web's set to point here). */
async function checkAddress(url, resolve) {
	const host = url.hostname.replace(/^\[(.*)\]$/u, '$1');
	if (isIP(host)) return;
	let found;
	try {
		found = await resolve(host, { all: true });
	} catch {
		throw new WebError(t('找不到这个网站：{host}', { host }));
	}
	const blocked = found.find((entry) => isBlockedHost(entry.address));
	if (blocked) throw new WebError(t('不读本机和内网的地址：{host} 指向 {address}', { host, address: blocked.address }), 400);
}

/** The charset a page says it is in: its Content-Type, else a <meta> near its top. */
function charsetOf(contentType, bytes) {
	const header = /charset\s*=\s*["']?([\w.:-]+)/iu.exec(contentType)?.[1];
	if (header) return header;
	const head = Buffer.from(bytes.subarray(0, 4096)).toString('latin1');
	return /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/iu.exec(head)?.[1] ?? 'utf-8';
}

function decoded(bytes, charset) {
	try {
		return new TextDecoder(charset).decode(bytes);
	} catch {
		return new TextDecoder('utf-8').decode(bytes);
	}
}

/** Why a site said no, as the author (or the AI) is told it. */
function refusal(status, host) {
	if (status === 401 || status === 403) return t('{host} 拒绝了（HTTP {status}）：要登录才能看，或者它不让程序读', { host, status });
	if (status === 404 || status === 410) return t('{host} 上没有这个网页（HTTP {status}）', { host, status });
	if (status === 429) return t('{host} 说请求太频繁（HTTP 429），过一会儿再试', { host });
	return t('{host} 出错了（HTTP {status}）', { host, status });
}

/** What was read lately: the address asked → when, what. */
const kept = new Map();

/**
 * Reads the page at `raw` (normalizeFetchUrl; each redirect looked at as it was): its address after redirects, status,
 * Content-Type, its text, how many bytes. Refused, unreachable, an error status, larger than `maxBytes`: a WebError,
 * said as the author is told it. Kept 15 minutes (`fresh`: read again).
 * @param {string} raw
 * @param {{ allowLocal?: boolean, timeout?: number, maxBytes?: number, fresh?: boolean, resolve?: typeof lookup, accept?: string }} [options]
 * @returns {Promise<{ url: string, finalUrl: string, status: number, contentType: string, text: string, bytes: number }>}
 */
export async function fetchPage(raw, { fresh = false, ...options } = {}) {
	const { href: key } = normalizeFetchUrl(raw, { allowLocal: options.allowLocal ?? localAllowed() });
	const known = kept.get(key);
	if (!fresh && known && Date.now() - known.at < KEPT_FOR) return known.page;
	const { body, ...got } = await fetchBytes(raw, options);
	const page = { ...got, text: decoded(body, charsetOf(got.contentType, body)) };
	kept.delete(key);
	kept.set(key, { at: Date.now(), page });
	while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value);
	return page;
}

/**
 * What is at `raw`, as its bytes, looked after as `fetchPage` does; nothing of it kept.
 * @param {string} raw
 * @param {{ allowLocal?: boolean, timeout?: number, maxBytes?: number, resolve?: typeof lookup, accept?: string }} [options]
 * @returns {Promise<{ url: string, finalUrl: string, status: number, contentType: string, body: Buffer, bytes: number }>}
 */
export async function fetchBytes(raw, { allowLocal = localAllowed(), timeout = TIMEOUT, maxBytes = MAX_BYTES, resolve = lookup, accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,text/*;q=0.8,*/*;q=0.5' } = {}) {
	const asked = normalizeFetchUrl(raw, { allowLocal });
	const signal = AbortSignal.timeout(timeout);
	let url = asked;
	let response;
	try {
		for (let hops = 0; ; hops += 1) {
			if (!allowLocal) await checkAddress(url, resolve);
			response = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': BROWSER_UA, Accept: accept, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' } });
			const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
			if (!location) break;
			await response.body?.cancel().catch(() => {});
			if (hops >= REDIRECTS) throw new WebError(t('跳转太多次（超过 {count} 次）', { count: REDIRECTS }));
			url = normalizeFetchUrl(new URL(location, url).href, { allowLocal });
		}
	} catch (error) {
		if (error instanceof WebError) throw error;
		if (signal.aborted) throw new WebError(t('{host} 太久没有回应（{seconds} 秒）', { host: url.hostname, seconds: Math.round(timeout / 1000) }));
		const cause = error?.cause?.code || error?.cause?.message || (error instanceof Error ? error.message : String(error));
		throw new WebError(t('连不上 {host}：{cause}', { host: url.hostname, cause }));
	}
	if (response.status < 200 || response.status >= 300) {
		await response.body?.cancel().catch(() => {});
		throw new WebError(refusal(response.status, url.hostname));
	}
	const chunks = [];
	let bytes = 0;
	try {
		for await (const chunk of response.body ?? []) {
			bytes += chunk.byteLength;
			if (bytes > maxBytes) {
				await response.body?.cancel().catch(() => {});
				throw new WebError(t('网页太大（超过 {size} MB）', { size: Math.round(maxBytes / 1024 / 1024) }));
			}
			chunks.push(chunk);
		}
	} catch (error) {
		if (error instanceof WebError) throw error;
		throw new WebError(signal.aborted ? t('{host} 太久没有回应（{seconds} 秒）', { host: url.hostname, seconds: Math.round(timeout / 1000) }) : t('没读完网页：{cause}', { cause: error instanceof Error ? error.message : String(error) }));
	}
	const body = Buffer.concat(chunks);
	const contentType = response.headers.get('content-type') ?? '';
	return { url: asked.href, finalUrl: url.href, status: response.status, contentType, body, bytes };
}

/** Whether a Content-Type is of text (text/*, JSON, XML, JavaScript, CSV); none said counts as text. */
export function isTextType(contentType) {
	const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
	return !type || type.startsWith('text/') || /json|xml|javascript|csv/u.test(type);
}

/** Whether a page read is HTML: by its Content-Type, or (none said) by how it begins. */
export function isHtml(page) {
	const type = page.contentType.toLowerCase();
	return type.includes('html') || (!type.split(';')[0].trim() && page.text.trimStart().startsWith('<'));
}

/** Forgets the pages read (tests). */
export function forgetPages() {
	kept.clear();
}
