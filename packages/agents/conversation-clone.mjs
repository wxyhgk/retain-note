import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { keepFile, keepPicture, openGeneratedFile, openUploadedFile, storeClonedGeneratedFile } from './attachments.mjs';
import { validateConversationRecord } from './conversation-validation.ts';

export const CONVERSATION_CLONE_FORMAT = 'retainnote.conversation-clone';
export const CONVERSATION_CLONE_VERSION = 1;
export const CONVERSATION_CLONE_LIMIT = 4 * 1024 * 1024;
const ASSET_LIMIT = 3 * 1024 * 1024;
const PICTURE_MIME = new Map([['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp']]);

function cloneError(statusCode, message) {
	return Object.assign(new Error(message), { statusCode });
}

function safeName(name) {
	const clean = basename(String(name ?? '')).replace(/[\u0000-\u001f/\\:]/gu, '_').trim();
	return clean && clean !== '.' && clean !== '..' && !clean.startsWith('.') ? clean : null;
}

function mimeOf(name, kind) {
	if (kind !== 'picture') return 'application/octet-stream';
	return PICTURE_MIME.get(name.split('.').pop()?.toLowerCase()) ?? null;
}

async function readPicture(page, written) {
	const root = join(dirname(page), 'ai', 'pictures');
	const folder = await realpath(root).catch(() => null);
	if (!folder || typeof written !== 'string') return null;
	const path = await realpath(resolve(written)).catch(() => null);
	if (!path) return null;
	const inside = relative(folder, path);
	if (!inside || inside.includes(sep) || isAbsolute(inside) || basename(path) !== safeName(basename(path))) return null;
	if (await realpath(path).catch(() => null) !== path) return null;
	const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null);
	if (!handle) return null;
	try {
		const info = await handle.stat();
		const current = await lstat(path).catch(() => null);
		if (!info.isFile() || info.nlink !== 1 || current?.ino !== info.ino || current?.dev !== info.dev || info.size > ASSET_LIMIT) return null;
		return { name: basename(path), bytes: await handle.readFile() };
	} finally {
		await handle.close();
	}
}

async function fileBytes(opened) {
	try {
		if (opened.size > ASSET_LIMIT) throw cloneError(413, 'Conversation attachment exceeds the clone limit');
		const chunks = [];
		if (opened.size) for await (const chunk of opened.handle.createReadStream({ end: opened.size - 1 })) chunks.push(chunk);
		const bytes = Buffer.concat(chunks);
		if (bytes.length !== opened.size) throw cloneError(409, 'Conversation attachment changed while exporting');
		return bytes;
	} finally {
		await opened.handle.close();
	}
}

function digest(bytes) {
	return createHash('sha256').update(bytes).digest('hex');
}

function itemIds(record) {
	return new Set(record.items.map((item) => item.id));
}

function stripRuntimeState(record) {
	const items = record.items.filter((item) => ['user', 'message', 'attachment'].includes(item.kind)).map((item) => {
		if (item.kind !== 'user') return structuredClone(item);
		const { checkpoint: _checkpoint, workspaceCheckpoint: _workspaceCheckpoint, turn: _turn, ...user } = item;
		return structuredClone(user);
	});
	const included = new Set(items.map((item) => item.id));
	return {
		...record,
		id: '',
		acpSessionId: null,
		handoffPending: true,
		cwd: '',
		slug: null,
		service: null,
		shellSandbox: false,
		configOptions: [],
		items,
		asides: record.asides?.filter((aside) => included.has(aside.item)),
		pageThrough: items.at(-1)?.id ?? null,
		queuedPrompts: undefined,
		restarts: undefined,
		delegatedFrom: undefined,
		groupChat: undefined,
		imported: undefined,
		forkOrigin: undefined,
	};
}

export async function exportConversationClone(record, page) {
	if (!record || !Array.isArray(record.items)) throw cloneError(400, 'Conversation record is invalid');
	const clone = stripRuntimeState(record);
	const assets = [];
	const references = new Map();
	const addAsset = async ({ kind, name, bytes, itemId = null }) => {
		if (bytes.length > ASSET_LIMIT) throw cloneError(413, 'Conversation attachment exceeds the clone limit');
		const ref = randomUUID();
		const asset = { ref, kind, name: safeName(name), mimeType: mimeOf(name, kind), size: bytes.length, sha256: digest(bytes), dataBase64: bytes.toString('base64'), ...(itemId ? { itemId } : {}) };
		if (!asset.name || !asset.mimeType) throw cloneError(415, 'Conversation attachment type is not supported for cloning');
		assets.push(asset);
		return ref;
	};

	for (const item of clone.items) {
		if (item.kind === 'user') {
			for (const field of ['pictures', 'files']) {
				if (!Array.isArray(item[field])) continue;
				const kind = field === 'pictures' ? 'picture' : 'uploaded-file';
				const portable = [];
				for (const path of item[field]) {
					if (typeof path !== 'string') continue;
					if (references.has(path)) {
						portable.push(`asset:${references.get(path)}`);
						continue;
					}
					let data = null;
					if (kind === 'picture') data = await readPicture(page, path);
					else {
						const opened = await openUploadedFile(page, path).catch((error) => error.statusCode === 404 ? null : Promise.reject(error));
						if (opened) data = { name: basename(path), bytes: await fileBytes(opened) };
					}
					if (!data) throw cloneError(409, 'A conversation attachment is missing or outside its private folder');
					const ref = await addAsset({ kind, ...data });
					references.set(path, ref);
					portable.push(`asset:${ref}`);
				}
				item[field] = portable;
			}
		}
		if (item.kind === 'attachment') {
			const opened = await openGeneratedFile(page, item).catch((error) => error.statusCode === 404 ? null : Promise.reject(error));
			if (!opened) throw cloneError(409, 'A published conversation file is missing');
			const bytes = await fileBytes(opened);
			if (item.size !== bytes.length) throw cloneError(409, 'A published conversation file changed while exporting');
			await addAsset({ kind: 'published-file', name: item.name, bytes, itemId: item.id });
		}
	}

	const bundle = {
		format: CONVERSATION_CLONE_FORMAT,
		version: CONVERSATION_CLONE_VERSION,
		exportedAt: new Date().toISOString(),
		source: { id: record.id, agent: clone.agent, title: clone.title },
		record: clone,
		assets,
	};
	if (Buffer.byteLength(JSON.stringify({ bundle }), 'utf8') > CONVERSATION_CLONE_LIMIT) throw cloneError(413, 'Conversation clone exceeds the 4 MiB limit');
	return bundle;
}

function validateBundle(bundle) {
	if (!bundle || bundle.format !== CONVERSATION_CLONE_FORMAT || bundle.version !== CONVERSATION_CLONE_VERSION) throw cloneError(400, 'Unsupported conversation clone format');
	if (Buffer.byteLength(JSON.stringify({ bundle }), 'utf8') > CONVERSATION_CLONE_LIMIT) throw cloneError(413, 'Conversation clone exceeds the 4 MiB limit');
	if (!bundle.source || typeof bundle.source.id !== 'string' || !bundle.source.id || !bundle.record || !Array.isArray(bundle.record.items) || !Array.isArray(bundle.assets) || bundle.assets.length > 256) throw cloneError(400, 'Conversation clone is invalid');
	const refs = new Map();
	for (const asset of bundle.assets) {
		if (!asset || typeof asset.ref !== 'string' || !/^[\da-f-]{36}$/iu.test(asset.ref) || refs.has(asset.ref)) throw cloneError(400, 'Conversation clone asset reference is invalid');
		const name = safeName(asset.name);
		if (!name || name !== asset.name || !['picture', 'uploaded-file', 'published-file'].includes(asset.kind) || typeof asset.dataBase64 !== 'string') throw cloneError(400, 'Conversation clone asset is invalid');
		const bytes = Buffer.from(asset.dataBase64, 'base64');
		if (bytes.length > ASSET_LIMIT || bytes.length !== asset.size || bytes.toString('base64') !== asset.dataBase64 || digest(bytes) !== asset.sha256) throw cloneError(400, 'Conversation clone asset failed integrity checks');
		if (asset.kind === 'picture' && mimeOf(name, asset.kind) !== asset.mimeType) throw cloneError(415, 'Conversation clone image type is not supported');
		if (asset.kind === 'published-file' && typeof asset.itemId !== 'string') throw cloneError(400, 'Published file reference is missing');
		refs.set(asset.ref, { ...asset, bytes });
	}
	const ids = itemIds(bundle.record);
	const referenced = new Set();
	for (const item of bundle.record.items) {
		if (item.kind === 'user') {
			for (const field of ['pictures', 'files']) for (const value of item[field] ?? []) {
				if (typeof value !== 'string' || !value.startsWith('asset:')) throw cloneError(400, 'Conversation clone contains a non-portable file path');
				const ref = value.slice(6);
				const asset = refs.get(ref);
				if (!asset || asset.kind !== (field === 'pictures' ? 'picture' : 'uploaded-file')) throw cloneError(400, 'Conversation clone asset reference does not match its item');
				referenced.add(ref);
			}
		} else if (item.kind === 'attachment') {
			const asset = bundle.assets.find((entry) => entry.kind === 'published-file' && entry.itemId === item.id);
			if (!asset || !ids.has(item.id)) throw cloneError(400, 'Published conversation file is missing from the clone');
			referenced.add(asset.ref);
		}
	}
	if (referenced.size !== refs.size) throw cloneError(400, 'Conversation clone contains unreferenced files');
	return { assets: refs };
}

export async function importConversationClone(bundle, { store, cwd }) {
	const { assets } = validateBundle(bundle);
	const now = new Date().toISOString();
	let candidateDate = new Date();
	let id = store.newId(candidateDate);
	while (id === bundle.source.id) {
		candidateDate = new Date(candidateDate.getTime() + 1000);
		id = store.newId(candidateDate);
	}
	const imported = {
		...structuredClone(bundle.record),
		id,
		acpSessionId: null,
		handoffPending: true,
		cwd,
		slug: null,
		created: now,
		updated: now,
		service: null,
		shellSandbox: false,
		configOptions: [],
		pageThrough: bundle.record.pageThrough,
		queuedPrompts: undefined,
		restarts: undefined,
		delegatedFrom: undefined,
		groupChat: undefined,
		imported: undefined,
		forkOrigin: undefined,
	};
	validateConversationRecord(imported);
	try {
		for (const item of imported.items) {
			if (item.kind === 'user') {
				for (const field of ['pictures', 'files']) {
					if (!Array.isArray(item[field])) continue;
					const paths = [];
					for (const value of item[field]) {
						if (typeof value !== 'string' || !value.startsWith('asset:')) throw cloneError(400, 'Conversation clone contains a non-portable file path');
						const asset = assets.get(value.slice(6));
						const path = asset.kind === 'picture'
							? keepPicture(store.page(id), asset.bytes, asset.mimeType)
							: keepFile(store.page(id), asset.name, asset.bytes);
						paths.push(path);
					}
					item[field] = paths;
				}
			}
			if (item.kind === 'attachment') {
				const asset = [...assets.values()].find((entry) => entry.kind === 'published-file' && entry.itemId === item.id);
				await storeClonedGeneratedFile(store.page(id), item, asset.bytes);
			}
		}
		await store.save(imported);
		await store.rewrite(imported, imported.items);
	} catch (error) {
		await rm(dirname(store.page(id)), { recursive: true, force: true });
		throw error;
	}
	return imported;
}
