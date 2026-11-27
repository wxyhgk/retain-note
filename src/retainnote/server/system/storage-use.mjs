import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';

/**
 * 存储占用 (设置 › 维护): how much space the notes and what RetainNote keeps beside them take, by kind (the pages' own
 * text, their pictures and attachments, their earlier versions, the AI's conversations, 小程序, 代码仓库, the trash,
 * the caches), with the biggest files. Only looks: nothing is removed from here.
 */

/** How many of the biggest files are listed. */
export const BIGGEST = 15;
/** Past this many files in all it stops counting (a folder of the notes that is a whole disk): said so. */
const MOST_FILES = 300_000;

/**
 * @typedef {'pages' | 'attachments' | 'history' | 'chats' | 'apps' | 'repos' | 'trash' | 'notes-cache' | 'drive-text' | 'code-cache'} StorageKind
 * @typedef {{ kind: StorageKind, size: number, files: number }} StorageTotal
 * @typedef {{ kind: StorageKind, path: string, size: number }} BigFile
 * @typedef {{ total: number, files: number, kinds: StorageTotal[], biggest: BigFile[], cut: boolean }} StorageUse
 */

/**
 * @param {{ blogRoot: string, chatsRoot: string, appsRoot: string | null, reposRoot: string, trashRoot: string, notesCaches: string[], driveText: string | null, codeCaches: string[] }} roots
 *   the caches each by their folders (the name now and the one before); those of the code left out when they are the notes'
 * @returns {Promise<StorageUse>}
 */
export async function storageUse(roots) {
	/** @type {Map<StorageKind, StorageTotal>} */
	const kinds = new Map();
	/** @type {BigFile[]} */
	let biggest = [];
	let files = 0;
	let cut = false;
	const seen = new Set();

	const count = (kind, path, size) => {
		const total = kinds.get(kind) ?? { kind, size: 0, files: 0 };
		total.size += size;
		total.files += 1;
		kinds.set(kind, total);
		files += 1;
		if (biggest.length < BIGGEST || size > biggest[biggest.length - 1].size) {
			biggest.push({ kind, path, size });
			biggest.sort((left, right) => right.size - left.size);
			biggest = biggest.slice(0, BIGGEST);
		}
	};

	/** Every file under `folder`, counted as `kind`, named by `shown` and its path from there; `skip`: names left out at its top. */
	const walk = async (kind, folder, shown, { skip = () => false } = {}) => {
		if (cut) return;
		const real = resolve(folder);
		if (seen.has(real)) return;
		seen.add(real);
		let entries;
		try {
			entries = await readdir(real, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (files >= MOST_FILES) {
				cut = true;
				return;
			}
			if (entry.isSymbolicLink() || skip(entry.name)) continue;
			const path = shown ? `${shown}/${entry.name}` : entry.name;
			if (entry.isDirectory()) await walk(kind, join(real, entry.name), path);
			else if (entry.isFile()) {
				const info = await lstat(join(real, entry.name)).catch(() => null);
				if (info) count(kind, path, info.size);
			}
		}
	};

	// The pages: each folder of blog/ split into its own text, its pictures and attachments, its versions (ai/).
	let pages = [];
	try {
		pages = (await readdir(roots.blogRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && SLUG_PATTERN.test(entry.name));
	} catch {
		// No pages yet.
	}
	const own = new Set(['img', 'assets', 'ai']);
	for (const entry of pages) {
		const folder = join(roots.blogRoot, entry.name);
		await walk('pages', folder, entry.name, { skip: (name) => own.has(name) });
		await walk('attachments', join(folder, 'img'), `${entry.name}/img`);
		await walk('attachments', join(folder, 'assets'), `${entry.name}/assets`);
		await walk('history', join(folder, 'ai'), `${entry.name}/ai`);
	}
	await walk('chats', roots.chatsRoot, '');
	if (roots.appsRoot) await walk('apps', roots.appsRoot, '');
	await walk('repos', roots.reposRoot, '');
	await walk('trash', roots.trashRoot, '');
	for (const folder of roots.notesCaches) await walk('notes-cache', folder, '');
	if (roots.driveText) await walk('drive-text', roots.driveText, '');
	for (const folder of roots.codeCaches) await walk('code-cache', folder, '');

	const listed = [...kinds.values()].sort((left, right) => right.size - left.size);
	return { total: listed.reduce((sum, kind) => sum + kind.size, 0), files, kinds: listed, biggest, cut };
}
