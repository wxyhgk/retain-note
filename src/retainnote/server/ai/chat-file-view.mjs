import { open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

/**
 * A file a conversation of the AI panel names (a step read or changed, a path in what it said or printed), read to be
 * looked at in the panel (ai/panel/FileView.tsx): its text (the first 512 KB), a folder's entries, a picture or a PDF
 * by its bytes. Only read, never written.
 *
 * What may be read (the API itself only answers this machine's own RetainNote pages: api.mjs):
 * - a file of the notes (the notes' folder, blog/, chats/), wherever it is said: the AI works there, the author's own;
 * - a file outside them only when this conversation names it (the path as written or as it resolves, in what the AI did
 *   or said: what it read, ran, wrote), and only asked from this machine (not through 其他设备访问);
 * - never a file that keeps keys (the RetainNote's settings, .env, SSH and cloud keys), wherever it is;
 * - its real place counts (a link out of the notes is outside them); `..` worked out before anything is checked.
 */

/** Of a text file, at most this much is sent; past it, its start and how large it is. */
export const TEXT_LIMIT = 512 * 1024;
/** A folder's entries listed, at most. */
const ENTRIES_LIMIT = 500;

/** What is sent by its bytes (shown as itself in the page), by extension. */
export const RAW_TYPES = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.bmp': 'image/bmp',
	'.svg': 'image/svg+xml',
	'.pdf': 'application/pdf',
};

/** Files that keep keys: never shown, inside the notes or out. */
const SECRET_NAMES = [/^\.env(?:\..*)?$/u, /^\.[\w-]*-settings\.json$/u, /^\.retainnote-local\.json$/u, /^\.netrc$/u, /^\.npmrc$/u, /^\.pgpass$/u, /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/u, /\.(?:pem|key|p12|pfx|keychain(?:-db)?)$/u, /^credentials(?:\.json)?$/u];
const SECRET_FOLDERS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', 'Keychains']);

export function containsPath(root, path) {
	const tail = relative(root, path);
	return tail === '' || (tail !== '..' && !tail.startsWith(`..${sep}`) && !isAbsolute(tail));
}

export function isSecret(path) {
	const parts = path.split(/[\\/]/u);
	return SECRET_NAMES.some((pattern) => pattern.test(basename(path))) || parts.some((part) => SECRET_FOLDERS.has(part));
}

const refused = (status, message, code) => Object.assign(new Error(message), { statusCode: status, ...(code ? { code } : {}) });

/** A path as written for a JSON text (what a conversation's record has of it): its quotes and backslashes escaped. */
const asInJson = (value) => JSON.stringify(value).slice(1, -1);
const PATH_CHARACTER = /[\p{L}\p{N}_\-/~@+%]/u;

/**
 * Whether `record` (a conversation's items as JSON) names `path` whole: not as the start of a longer path (`/Users`
 * of `/Users/a/b.md` is not named) nor the end of one.
 */
export function namesPath(record, path) {
	const form = asInJson(path);
	if (form.length < 2) return false;
	for (let at = record.indexOf(form); at >= 0; at = record.indexOf(form, at + 1)) {
		// A line break or a tab before it or after it, as JSON writes them (\n): not of the path.
		const escaped = (from) => /^\\[nrt]$/u.test(record.slice(from, from + 2));
		const before = escaped(at - 2) ? ' ' : (record[at - 1] ?? '');
		const after = escaped(at + form.length) ? ' ' : (record[at + form.length] ?? '');
		if (!PATH_CHARACTER.test(before) && before !== '.' && !PATH_CHARACTER.test(after)) return true;
	}
	return false;
}

/**
 * @param {{ notesRoot: string, blogRoot: string, chatsRoot: string, home?: string }} roots
 */
export function chatFileView({ notesRoot, blogRoot, chatsRoot, home = homedir() }) {
	const roots = [notesRoot, blogRoot, chatsRoot].map((root) => resolve(root));
	/** The roots where they really are (/var is /private/var on a Mac), found once. */
	let real = null;
	const realRoots = () => (real ??= Promise.all(roots.map((root) => realpath(root).catch(() => root))));

	/** `path` as the author reads it: from where the AI works, else from the notes, else from home (~/…), else whole. */
	function shown(path, cwd) {
		const from = (root) => (root && containsPath(root, path) ? relative(root, path) || '.' : null);
		return from(cwd) ?? from(resolve(notesRoot)) ?? (containsPath(home, path) ? `~/${relative(home, path)}` : path);
	}

	/**
	 * Where `written` (as the conversation has it: absolute, from where it works, ~/…) is, checked: refused (403) when
	 * it may not be read, 404 when it is not there.
	 * @param {{ cwd?: string, items?: unknown[] }} session
	 * @param {string} written
	 * @param {{ remote?: boolean }} [options]
	 */
	async function locate(session, written, { remote = false } = {}) {
		const said = String(written ?? '').trim().replace(/^file:\/\//u, '');
		if (!said || said.includes('\0')) throw refused(400, t('要给出文件的路径'));
		const cwd = session.cwd ? resolve(session.cwd) : resolve(blogRoot);
		const expanded = said === '~' || said.startsWith('~/') ? resolve(home, said.slice(2)) : said;
		const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded);
		if (isSecret(absolute)) throw refused(403, t('这个文件可能存着密钥，不在这里显示'), 'secret');
		const where = await realpath(absolute).catch(() => null);
		if (!where) throw refused(404, t('没有这个文件：{path}', { path: shown(absolute, cwd) }), 'missing');
		if (isSecret(where)) throw refused(403, t('这个文件可能存着密钥，不在这里显示'), 'secret');
		const inNotes = (await realRoots()).some((root) => containsPath(root, where));
		if (!inNotes) {
			if (remote) throw refused(403, t('笔记文件夹外的文件只能在这台电脑上看'), 'outside');
			const record = JSON.stringify(session.items ?? []);
			const named = [said, said.replace(/\/+$/u, ''), absolute, where].some((form) => namesPath(record, form));
			if (!named) throw refused(403, t('{path} 在笔记文件夹外，这段对话里也没有提到它，不能打开', { path: shown(absolute, cwd) }), 'outside');
		}
		return { absolute, real: where, cwd, inNotes };
	}

	/** The page of the notes a file is of: its slug, its path in its folder ('index.md': the page itself). */
	async function pageOf(where) {
		const blog = await realpath(blogRoot).catch(() => resolve(blogRoot));
		if (!containsPath(blog, where)) return null;
		const [slug, ...rest] = relative(blog, where).split(sep);
		if (!slug || slug.startsWith('.') || !rest.length) return null;
		return { slug, path: rest.join('/') };
	}

	/** What the panel shows of `written`: its text, its entries (a folder), or what it is (a picture, a PDF, bytes). */
	async function look(session, written, options) {
		const { absolute, real: where, cwd, inNotes } = await locate(session, written, options);
		const info = await stat(where);
		const base = { path: absolute, shown: shown(absolute, cwd), where: inNotes ? 'notes' : 'outside', size: info.size, modified: info.mtimeMs, page: await pageOf(where) };
		if (info.isDirectory()) {
			const all = await readdir(where, { withFileTypes: true }).catch(() => []);
			const visible = all.filter((entry) => !isSecret(resolve(where, entry.name)));
			const listed = await Promise.all(
				visible
					.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
					.slice(0, ENTRIES_LIMIT)
					.map(async (entry) => ({ name: entry.name, folder: entry.isDirectory(), size: entry.isDirectory() ? null : ((await stat(resolve(where, entry.name)).catch(() => null))?.size ?? null) })),
			);
			return { ...base, kind: 'folder', entries: listed, more: Math.max(0, visible.length - ENTRIES_LIMIT) };
		}
		if (!info.isFile()) throw refused(415, t('{path} 不是文件', { path: base.shown }));
		const type = RAW_TYPES[extname(where).toLowerCase()];
		if (type) return { ...base, kind: type === 'application/pdf' ? 'pdf' : 'image' };
		const handle = await open(where, 'r');
		try {
			const buffer = Buffer.alloc(Math.min(info.size, TEXT_LIMIT));
			const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
			const bytes = buffer.subarray(0, bytesRead);
			if (bytes.subarray(0, 8000).includes(0)) return { ...base, kind: 'binary' };
			let text = bytes.toString('utf8');
			const truncated = info.size > bytesRead;
			// Cut at a line's end, and not in a character (its last bytes may be half of one).
			if (truncated) text = text.slice(0, Math.max(0, text.lastIndexOf('\n')));
			return { ...base, kind: 'text', text, truncated };
		} finally {
			await handle.close();
		}
	}

	/** A picture or a PDF to be sent as itself: where it is and its type (others refused). */
	async function raw(session, written, options) {
		const { real: where } = await locate(session, written, options);
		const type = RAW_TYPES[extname(where).toLowerCase()];
		if (!type) throw refused(415, t('只发送图片和 PDF'));
		const info = await stat(where);
		if (!info.isFile()) throw refused(415, t('不是文件'));
		return { path: where, type, size: info.size };
	}

	return { locate, look, raw, shown, roots: () => ({ notes: resolve(notesRoot), blog: resolve(blogRoot), chats: resolve(chatsRoot), home }) };
}
