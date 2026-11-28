import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

import { t } from '@blog/i18n/index.mjs';
import { BROWSER_UA, isBlockedHost, normalizeFetchUrl, WebError } from '../web/web-fetch.mjs';
import { launchWebBrowser } from '../web/web-render.mjs';

const DOCUMENT_URL = 'https://document.invalid/';
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 20_000;
const TIMEOUT = 15_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

const urlInput = {
	type: 'object',
	properties: { url: { type: 'string', minLength: 1, maxLength: 2000 } },
	required: ['url'],
	additionalProperties: false,
};

function publicAddress(address) {
	if (isBlockedHost(address)) return false;
	if (isIP(address) === 4) {
		const [first, second, third] = address.split('.').map(Number);
		return !(first === 192 && second === 88 && third === 99) &&
			!(first === 192 && second === 0 && third === 2) &&
			!(first === 198 && second === 51 && third === 100) &&
			!(first === 203 && second === 0 && third === 113);
	}
	if (isIP(address) !== 6) return false;
	const [first, second] = address.split(':').map((group) => Number.parseInt(group, 16) || 0);
	// Only global unicast, excluding transition and documentation ranges.
	return first >= 0x2000 && first <= 0x3ffe && first !== 0x2002 &&
		!(first === 0x2001 && (second <= 0x1ff || second === 0xdb8));
}

function requestDocument(url, addresses, signal) {
	const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
	return new Promise((resolve, reject) => {
		const outgoing = request(url, {
			agent: false,
			signal,
			method: 'GET',
			headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml,text/plain', 'Accept-Encoding': 'identity' },
			lookup: (_hostname, options, callback) => {
				// Use the checked DNS result for the connection while keeping the requested hostname for TLS.
				if (options.all) callback(null, addresses);
				else callback(null, addresses[0].address, addresses[0].family);
			},
		}, resolve);
		outgoing.once('error', reject);
		outgoing.end();
	});
}

/** Read an anonymous document and check every redirect against the same public address policy. */
export async function readPublicDocument(raw, { resolve = lookup, request = requestDocument, signal } = {}) {
	const timeout = AbortSignal.timeout(TIMEOUT);
	signal = signal ? AbortSignal.any([signal, timeout]) : timeout;
	let url = normalizeFetchUrl(raw);
	for (let hop = 0; hop <= 5; hop += 1) {
		if (url.port) throw new WebError(t('只读取网页的默认 HTTP 和 HTTPS 端口'), 400);
		const hostname = url.hostname.replace(/^\[|\]$/gu, '');
		const family = isIP(hostname);
		const addresses = family ? [{ address: hostname, family }] : await resolve(hostname, { all: true });
		signal.throwIfAborted();
		if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) {
			throw new WebError(t('不读本机和内网的地址：{host}', { host: hostname }), 400);
		}

		const response = await request(url, addresses, signal);
		try {
			const { statusCode, headers } = response;
			if (REDIRECTS.has(statusCode) && headers.location) {
				url = normalizeFetchUrl(new URL(headers.location, url).href);
				continue;
			}
			if (statusCode < 200 || statusCode >= 300) throw new WebError(t('网站返回 HTTP {status}', { status: statusCode }));
			const contentType = headers['content-type'] ?? '';
			const mime = contentType.split(';')[0].trim().toLowerCase();
			if (!['text/html', 'application/xhtml+xml', 'text/plain'].includes(mime)) {
				throw new WebError(t('只读取 HTML 和纯文本网页'), 415);
			}
			if (headers['content-encoding'] && headers['content-encoding'].toLowerCase() !== 'identity') {
				throw new WebError(t('网站没有提供未压缩的页面'));
			}
			if (Number(headers['content-length']) > MAX_BYTES) throw new WebError(t('网页超过 2 MB'), 413);
			const chunks = [];
			let bytes = 0;
			for await (const chunk of response) {
				bytes += chunk.length;
				if (bytes > MAX_BYTES) throw new WebError(t('网页超过 2 MB'), 413);
				chunks.push(chunk);
			}
			return { url: url.href, contentType, body: Buffer.concat(chunks) };
		} finally {
			response.destroy();
		}
	}
	throw new WebError(t('跳转太多次（超过 {count} 次）', { count: 5 }));
}

function textResult(value) {
	return {
		text: value.slice(0, MAX_TEXT).replace(/[\uD800-\uDBFF]$/u, ''),
		truncated: value.length > MAX_TEXT,
	};
}

/** The browser receives one document in an offline, script-free context. */
export function createBrowserCapability({ readDocument = readPublicDocument, launch = launchWebBrowser } = {}) {
	async function inspect({ url }, context, take) {
		const document = await readDocument(url, { signal: context?.signal });
		const browser = await launch();
		try {
			const isolated = await browser.newContext({
				offline: true,
				javaScriptEnabled: false,
				serviceWorkers: 'block',
				acceptDownloads: false,
				viewport: { width: 1100, height: 800 },
			});
			let served = false;
			await isolated.route('**/*', (route) => {
				const next = route.request();
				if (served || next.url() !== DOCUMENT_URL || !next.isNavigationRequest()) return route.abort();
				served = true;
				return route.fulfill({
					contentType: document.contentType,
					body: document.body,
					headers: { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' },
				});
			});
			const page = await isolated.newPage();
			page.setDefaultTimeout(TIMEOUT);
			await page.goto(DOCUMENT_URL, { waitUntil: 'domcontentloaded' });
			const title = textResult(await page.title()).text;
			return { url: document.url, title, ...(await take(page)) };
		} finally {
			await browser.close();
		}
	}

	const operation = (description, take) => ({
		description,
		access: 'read',
		inputSchema: urlInput,
		execute: (args, context) => inspect(args, context, take),
	});
	return {
		id: 'browser',
		version: 1,
		nodes: {
			'/browser/read-text': { action: 'read_text' },
			'/browser/snapshot': { action: 'snapshot' },
			'/browser/screenshot': { action: 'screenshot' },
		},
		operations: {
			read_text: operation(t('读取公开网页静态呈现的正文'), async (page) => textResult(await page.locator('body').innerText())),
			snapshot: operation(t('读取公开网页静态呈现的无障碍结构'), async (page) => textResult(await page.locator('body').ariaSnapshot())),
			screenshot: operation(t('截取公开网页静态呈现的首屏'), async (page) => ({
				image: { mediaType: 'image/png', data: (await page.screenshot()).toString('base64') },
			})),
		},
	};
}
