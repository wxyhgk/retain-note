import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

/**
 * What the author gives with what they say (pictures, files), kept beside the conversation's page (ai/pictures/,
 * ai/files/<id>/) and read back to be sent; `page` is the conversation's page (chats/…), none: nowhere to keep them.
 */
/** The pictures the author may give with what they say, by extension. */
const PICTURE_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** The pictures kept for it (keepPicture), read to be sent: those not of its folder left out. */
export function picturesOf(page, paths) {
const folder = page ? join(dirname(page), 'ai', 'pictures') : null;
	if (!folder || !Array.isArray(paths)) return [];
	return paths
		.filter((path) => typeof path === 'string' && dirname(path) === folder)
		.map((path) => ({ path, data: readFileSync(path).toString('base64'), mimeType: PICTURE_TYPES[path.split('.').pop()] ?? 'image/png' }));
}

/** The files kept for it (keepFile), as they are given: those not of its folder left out. */
export function filesOf(page, paths) {
const folder = page ? join(dirname(page), 'ai', 'files') : null;
	if (!folder || !Array.isArray(paths)) return [];
	return paths.filter((path) => typeof path === 'string' && dirname(dirname(path)) === folder);
}

/**
 * A file the author gives with what they say (a PDF, a table, an output), kept in its folder (ai/files/<id>/, its own
 * name kept, for the agent to know it by): its path, to send it by.
 */
export function keepFile(page, name, bytes) {
	const plain = basename(String(name ?? '')).replace(/[\u0000-\u001f/\\:]/gu, '_').trim();
	if (!plain || plain === '.' || plain === '..') throw Object.assign(new Error(t('要给出文件名')), { statusCode: 400 });
	if (!page) throw Object.assign(new Error(t('这个对话没有地方放文件')), { statusCode: 409 });
	const path = join(dirname(page), 'ai', 'files', randomUUID().slice(0, 8), plain);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, bytes);
	return path;
}

/** A picture the author gives with what they say, kept in its folder (ai/pictures/): its path, to send it by. */
export function keepPicture(page, bytes, mimeType) {
	const extension = Object.entries(PICTURE_TYPES).find(([, type]) => type === mimeType)?.[0];
	if (!extension) throw Object.assign(new Error(t('只收图片（png、jpg、gif、webp）')), { statusCode: 415 });
	if (!page) throw Object.assign(new Error(t('这个对话没有地方放图片')), { statusCode: 409 });
	const path = join(dirname(page), 'ai', 'pictures', `${randomUUID()}.${extension}`);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, bytes);
	return path;
}
