import { randomUUID } from 'node:crypto';
import { constants, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, open, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { t } from '@blog/i18n/index.mjs';

/**
 * What the author gives with what they say (pictures, files), kept beside the conversation's page (ai/pictures/,
 * ai/files/<id>/) and read back to be sent; `page` is the conversation's page (chats/…), none: nowhere to keep them.
 */
/** The pictures the author may give with what they say, by extension. */
const PICTURE_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export const CHAT_FILE_LIMIT = 200 * 1024 * 1024;
const ATTACHMENT_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;
const fileError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function plainFileName(name) {
	return basename(String(name ?? '')).replace(/[\u0000-\u001f/\\:]/gu, '_').trim();
}

/** Picture uploads belonging to this conversation. */
export function picturePathsOf(page, paths) {
	const folder = page ? join(dirname(page), 'ai', 'pictures') : null;
	if (!folder || !Array.isArray(paths)) return [];
	return paths.filter((path) => typeof path === 'string' && dirname(path) === folder && Object.hasOwn(PICTURE_TYPES, path.split('.').pop()));
}

/** The pictures kept for it (keepPicture), read to be sent. */
export function picturesOf(page, paths) {
	return picturePathsOf(page, paths)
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
	const plain = plainFileName(name);
	if (!plain || plain === '.' || plain === '..') throw Object.assign(new Error(t('要给出文件名')), { statusCode: 400 });
	if (!page) throw Object.assign(new Error(t('这个对话没有地方放文件')), { statusCode: 409 });
	const path = join(dirname(page), 'ai', 'files', randomUUID().slice(0, 8), plain);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, bytes);
	return path;
}

/** Create or resolve a conversation directory without following links inside the chats folder. */
async function chatDirectory(page, parts, create = false) {
	if (!page) throw fileError(409, t('这个对话没有地方放文件'));
	const folder = dirname(page);
	const root = dirname(folder);
	if (create) await mkdir(root, { recursive: true });
	let path = await realpath(root).catch(() => null);
	if (!path) throw fileError(404, t('没有这个对话文件'));
	for (const name of [basename(folder), 'ai', ...parts]) {
		path = join(path, name);
		if (create) await mkdir(path, { mode: 0o700 }).catch((error) => {
			if (error.code !== 'EEXIST') throw error;
		});
		if (!(await lstat(path).catch(() => null))?.isDirectory()) throw fileError(404, t('没有这个对话文件'));
	}
	return path;
}

/** Where an agent may save this conversation's generated downloads. */
export function fileWorkspace(page) {
	return chatDirectory(page, ['work'], true);
}

/** The opened object must still be the same regular file inside the canonical directory. */
async function openChatFile(folder, written) {
	const path = resolve(folder, written);
	const inside = relative(folder, path);
	const missing = () => fileError(404, t('没有可用的对话文件'));
	if (!inside || inside.split(sep).some((part) => part.startsWith('.')) || isAbsolute(inside)) throw missing();
	if (await realpath(path).catch(() => null) !== path) throw missing();
	const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null);
	if (!handle) throw missing();
	try {
		const info = await handle.stat();
		const now = await lstat(path).catch(() => null);
		if (!info.isFile() || info.nlink !== 1 || now?.ino !== info.ino || now?.dev !== info.dev || (await realpath(path).catch(() => null)) !== path) throw missing();
		if (info.size > CHAT_FILE_LIMIT) throw fileError(413, t('文件超过 {limit} MB', { limit: CHAT_FILE_LIMIT / 1024 / 1024 }));
		return { handle, size: info.size };
	} catch (error) {
		await handle.close();
		throw error;
	}
}

/** Store a stable copy before publishing its metadata. The source remains open while it is copied. */
async function storeGeneratedFile(page, item, opened, signal) {
	try {
		const parent = await chatDirectory(page, ['files'], true);
		const folder = join(parent, item.id);
		await mkdir(folder, { mode: 0o700 });
		try {
			const target = join(folder, item.name);
			if (opened.size) await pipeline(opened.handle.createReadStream({ end: opened.size - 1 }), createWriteStream(target, { flags: 'wx', mode: 0o600 }), { signal });
			else await writeFile(target, '', { flag: 'wx', mode: 0o600, signal });
			if ((await lstat(target)).size !== opened.size) throw fileError(409, t('文件在读取时发生了变化'));
		} catch (error) {
			await rm(folder, { recursive: true, force: true });
			throw error;
		}
	} finally {
		await opened.handle.close();
	}
}

/**
 * Copy a generated regular file into the conversation and return its transcript item.
 * @returns {Promise<Extract<import('@blog/agent-protocol/conversation.ts').ConversationItem, {kind: 'attachment'}>>}
 */
export async function keepGeneratedFile(page, written, signal) {
	const name = plainFileName(written);
	if (typeof written !== 'string' || !name || name.startsWith('.') || written.includes('\0')) throw fileError(400, t('要给出文件名'));
	const folder = await fileWorkspace(page);
	const opened = await openChatFile(folder, written);
	const item = { kind: 'attachment', id: randomUUID(), name, size: opened.size };
	await storeGeneratedFile(page, item, opened, signal);
	return item;
}

/** Resolve an attachment by the metadata of an item in this conversation. */
export async function openGeneratedFile(page, item) {
	if (item?.kind !== 'attachment' || !ATTACHMENT_ID.test(item.id) || plainFileName(item.name) !== item.name || !item.name || item.name.startsWith('.')) throw fileError(404, t('没有这个对话文件'));
	const folder = await chatDirectory(page, ['files', item.id]);
	return openChatFile(folder, item.name);
}

/** A fork receives its own copy, so removing the source conversation cannot break the new card. */
export async function copyGeneratedFile(source, target, item) {
	const opened = await openGeneratedFile(source, item).catch((error) => {
		if (error.statusCode !== 404) throw error;
		return null;
	});
	if (opened) await storeGeneratedFile(target, item, opened);
}

/** Store a verified portable copy under the original published-file id in a newly imported conversation. */
export async function storeClonedGeneratedFile(page, item, bytes) {
	if (!Buffer.isBuffer(bytes) || bytes.length !== item.size) throw fileError(400, t('对话文件大小不一致'));
	const parent = await chatDirectory(page, ['files'], true);
	const folder = join(parent, item.id);
	await mkdir(folder, { mode: 0o700 });
	try {
		await writeFile(join(folder, plainFileName(item.name)), bytes, { flag: 'wx', mode: 0o600 });
	} catch (error) {
		await rm(folder, { recursive: true, force: true });
		throw error;
	}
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

/** Open a previously uploaded file selected from a conversation's own user items. */
export async function openUploadedFile(page, path) {
	const name = basename(path);
	const id = basename(dirname(path));
	if (!/^[\da-f]{8}$/u.test(id) || name !== plainFileName(name) || name.startsWith('.') ||
		filesOf(page, [path]).length !== 1) throw fileError(404, t('没有这个对话文件'));
	return openChatFile(await chatDirectory(page, ['files', id]), name);
}
