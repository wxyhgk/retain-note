import { Readable } from 'node:stream';
import { extname } from 'node:path';
import { refuse } from '../refusal.mjs';
import { t } from '@blog/i18n/index.mjs';

/** The extension a picture's type is written with, for an address that names none (`…/photo?id=3`). */
const EXTENSIONS = {
	'image/png': '.png',
	'image/jpeg': '.jpg',
	'image/gif': '.gif',
	'image/webp': '.webp',
	'image/svg+xml': '.svg',
	'image/avif': '.avif',
	'image/bmp': '.bmp',
	'image/tiff': '.tiff',
};
const PICTURE_EXTENSION = /^\.(png|jpe?g|gif|webp|svg|avif|bmp|tiff?|ico)$/iu;

/** How long one picture may take to come, before it is given up. */
const WAIT_MS = 30_000;

/** The name a picture from `address` is kept under: the address's own, with the extension its type has. */
export function webPictureName(address, type) {
	let name = '';
	try {
		name = decodeURIComponent(new URL(address).pathname.split('/').filter(Boolean).at(-1) ?? '');
	} catch {
		name = '';
	}
	const extension = EXTENSIONS[String(type ?? '').split(';')[0].trim().toLowerCase()];
	if (!PICTURE_EXTENSION.test(extname(name))) name = `${name.replace(/\.[^.]*$/u, '') || 'picture'}${extension ?? '.png'}`;
	return name;
}

/**
 * A picture on the web (as linked from an article, 「把网络图片存到本页」): its name and its bytes as they come.
 * Only http(s); refused when it is not there, or is not a picture.
 * @param {string} address
 * @param {{ fetch?: typeof fetch }} [options]
 */
export async function fetchWebPicture(address, { fetch: get = fetch } = {}) {
	let url;
	try {
		url = new URL(String(address ?? ''));
	} catch {
		throw refuse(400, t('不是网址：{address}', { address }));
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw refuse(400, t('不是网址：{address}', { address }));
	let response;
	try {
		response = await get(url, { redirect: 'follow', signal: AbortSignal.timeout(WAIT_MS), headers: { accept: 'image/*,*/*;q=0.8' } });
	} catch {
		throw refuse(502, t('下载不到 {address}', { address: url.href }));
	}
	const type = response.headers.get('content-type') ?? '';
	if (!response.ok || !response.body) throw refuse(502, t('下载不到 {address}（{status}）', { address: url.href, status: response.status }));
	if (!/^image\//iu.test(type) && !PICTURE_EXTENSION.test(extname(url.pathname))) {
		await response.body.cancel().catch(() => {});
		throw refuse(415, t('{address} 不是图片', { address: url.href }));
	}
	return { name: webPictureName(url.href, type), body: Readable.fromWeb(response.body) };
}
