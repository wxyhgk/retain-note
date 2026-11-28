import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import { t } from '@blog/i18n/index.mjs';

/** For a new file, resolve the nearest parent that already exists. */
async function canonical(path) {
	const parent = dirname(path);
	return realpath(path).catch(async () => parent === path ? path : resolve(await canonical(parent), basename(path)));
}

export function containsPath(root, path) {
	const tail = relative(root, path);
	return tail !== '..' && !tail.startsWith('../') && !isAbsolute(tail);
}

export async function protectedFileCall(event, cwd, paths) {
	if (!paths?.length || !['read', 'write', 'edit', 'grep', 'find', 'ls', 'show_picture'].includes(event.toolName)) return;
	const input = event.input?.path ?? event.input?.file_path;
	// The search tools accept a default directory and can return a matching file's contents.
	const search = ['grep', 'find', 'ls'].includes(event.toolName);
	if (typeof input !== 'string' && !search) return;
	const path = resolve(cwd, (input ?? '.').replace(/^~(?=\/|$)/u, homedir()));
	const actual = await canonical(path);
	for (const root of paths) {
		const target = await canonical(root);
		if (containsPath(root, path) || containsPath(target, actual) || (search && containsPath(actual, target))) {
			return { block: true, reason: t('这个路径由 RetainNote 管理，请使用对应的设置或能力接口') };
		}
	}
}
