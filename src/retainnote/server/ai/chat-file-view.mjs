import { open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { t } from '@blog/i18n/index.mjs';
import { officeKind } from '@blog/office/kinds.mjs';
import { previewText } from '@blog/office/preview-text.mjs';
import { chatWorkspacesRoot } from './chat-workspaces.mjs';

/**
 * A file a conversation of the AI panel names (a step read or changed, a path in what it said or printed), read to be
 * looked at in the panel (ai/panel/FileView.tsx): its text (the first 512 KB), a folder's entries, a picture, a PDF, a
 * Word or Excel file, a CSV by its bytes (the panel draws them itself). Only read, never written.
 *
 * What may be read (the API itself only answers this machine's own RetainNote pages, never another site's: api.mjs):
 * - a file of the notes (the notes' folder, blog/, chats/), wherever it is said: the AI works there, the author's own;
 * - a file outside them asked from this machine: the author's own computer, the files the author could open in Finder
 *   anyway (the AI may have named it anywhere: a 子 AI's card, a group chat, a step not kept); through 其他设备访问
 *   (a phone, an iPad) none of them;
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

/**
 * What else is sent by its bytes, to be drawn in the page (a Word document, a workbook: @blog/office; a CSV as a table):
 * the same files that may be read, only whole.
 */
export const DRAWN_TYPES = {
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12',
	'.xls': 'application/vnd.ms-excel',
	'.ods': 'application/vnd.oasis.opendocument.spreadsheet',
	'.csv': 'text/csv; charset=utf-8',
	'.tsv': 'text/tab-separated-values; charset=utf-8',
};

/**
 * What is not text, known by its name (an Office document, a Keynote, an archive, a program): not read at all, said to
 * be bytes (the panel offers to open it with its own app). Whatever else the first bytes tell.
 */
const OPAQUE = /\.(?:pptx?|docx?|xlsx?|key|pages|numbers|odt|ods|odp|rtfd|zip|gz|tgz|bz2|xz|7z|rar|tar|dmg|pkg|iso|app|exe|dll|so|dylib|o|a|class|jar|wasm|sqlite|db|psd|ai|sketch|fig|mp3|m4a|wav|flac|aac|mp4|mov|m4v|avi|mkv|webm|heic|tiff?|ico|icns|ttf|otf|woff2?)$/iu;

/**
 * A folder Finder shows as one file (a Mac package: an older Keynote, Pages, Numbers; RTF with pictures; an app): a
 * document, not listed; shown in Finder selected, not opened.
 */
const DOCUMENT_FOLDER = /\.(?:key|pages|numbers|rtfd|app)\/?$/iu;
export const isPackage = (path) => DOCUMENT_FOLDER.test(path);

/** Files that keep keys: never shown, inside the notes or out. */
const SECRET_NAMES = [/^\.env(?:\..*)?$/u, /^\.[\w-]*-settings\.json$/u, /^\.retainnote-local\.json$/u, /^\.netrc$/u, /^\.npmrc$/u, /^\.pgpass$/u, /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/u, /\.(?:pem|key|p12|pfx|keychain(?:-db)?)$/u, /^credentials(?:\.json)?$/u];
const SECRET_FOLDERS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', 'Keychains']);

export function containsPath(root, path) {
	const tail = relative(root, path);
	return tail === '' || (tail !== '..' && !tail.startsWith(`..${sep}`) && !isAbsolute(tail));
}

/** `keynote`: a `.key` is taken for a Keynote document, not a key (only once it is known to be one: `isKeynote`). */
export function isSecret(path, { keynote = false } = {}) {
	const parts = path.split(/[\\/]/u);
	if (parts.some((part) => SECRET_FOLDERS.has(part))) return true;
	const name = basename(path);
	if (keynote && /\.key$/iu.test(name)) return false;
	return SECRET_NAMES.some((pattern) => pattern.test(name));
}

/** Whether a `.key` is a Keynote document (a zip, or the folder older ones were), not a key (text, or DER bytes). */
async function isKeynote(path) {
	if (!/\.key$/iu.test(path)) return false;
	const info = await stat(path).catch(() => null);
	if (!info) return false;
	if (info.isDirectory()) return true;
	const handle = await open(path, 'r').catch(() => null);
	if (!handle) return false;
	try {
		const { bytesRead, buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
		return bytesRead === 4 && buffer.readUInt32BE(0) === 0x504b0304;
	} finally {
		await handle.close();
	}
}

/** Whether `path` keeps keys: by its name and folders, a Keynote document told from a key by its bytes. */
export async function keepsKeys(path) {
	return isSecret(path) && (isSecret(path, { keynote: true }) || !(await isKeynote(path)));
}

const refused = (status, message, code) => Object.assign(new Error(message), { statusCode: status, ...(code ? { code } : {}) });

/**
 * @param {{ notesRoot: string, blogRoot: string, chatsRoot: string, home?: string }} roots
 */
export function chatFileView({ notesRoot, blogRoot, chatsRoot, home = homedir() }) {
	// The conversations' own folders too (chat-workspaces.mjs): in the notes folder, but not under notesRoot when blog/ is
	// put elsewhere (RETAINNOTE_BLOG_DIR: the test servers).
	const roots = [notesRoot, blogRoot, chatsRoot, chatWorkspacesRoot(blogRoot)].map((root) => resolve(root));
	/** The roots where they really are (/var is /private/var on a Mac), found once. */
	let real = null;
	const realRoots = () => (real ??= Promise.all(roots.map((root) => realpath(root).catch(() => root))));

	/** `path` as the author reads it: from where the AI works, else from the notes, else from home (~/…), else whole. */
	function shown(path, cwd) {
		// Relative references in the panel use the same separators as note links on Windows too.
		const from = (root) => (root && containsPath(root, path) ? relative(root, path).split(sep).join('/') || '.' : null);
		return from(cwd) ?? from(resolve(notesRoot)) ?? (containsPath(home, path) ? `~/${from(home)}` : path);
	}

	/**
	 * Where `written` (as the conversation has it: absolute, from where it works, ~/…) is, checked: refused (403) when
	 * it may not be read, 404 when it is not there.
	 * @param {{ cwd?: string }} session
	 * @param {string} written
	 * @param {{ remote?: boolean }} [options]
	 */
	async function locate(session, written, { remote = false } = {}) {
		const said = String(written ?? '').trim().replace(/^file:\/\//u, '');
		if (!said || said.includes('\0')) throw refused(400, t('要给出文件的路径'));
		const cwd = session.cwd ? resolve(session.cwd) : resolve(blogRoot);
		const expanded = said === '~' || said.startsWith('~/') ? resolve(home, said.slice(2)) : said;
		const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded);
		if (await keepsKeys(absolute)) throw refused(403, t('这个文件可能存着密钥，不在这里显示'), 'secret');
		const where = await realpath(absolute).catch(() => null);
		if (!where) throw refused(404, t('没有这个文件：{path}', { path: shown(absolute, cwd) }), 'missing');
		if (await keepsKeys(where)) throw refused(403, t('这个文件可能存着密钥，不在这里显示'), 'secret');
		const inNotes = (await realRoots()).some((root) => containsPath(root, where));
		if (!inNotes && remote) throw refused(403, t('笔记文件夹外的文件只能在这台电脑上看'), 'outside');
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

	/**
	 * What the panel shows of `written`: its text, its entries (a folder), or what it is (a picture, a PDF, bytes).
	 * `opens`: it can be opened with its own app here (asked from this machine, not from another device).
	 */
	async function look(session, written, options) {
		const { absolute, real: where, cwd, inNotes } = await locate(session, written, options);
		const info = await stat(where);
		const base = { path: absolute, shown: shown(absolute, cwd), where: inNotes ? 'notes' : 'outside', size: info.size, modified: info.mtimeMs, page: await pageOf(where), opens: !options?.remote };
		// A folder's files; a document that is a folder (an older Keynote, say) is a document, below.
		if (info.isDirectory() && !DOCUMENT_FOLDER.test(where)) {
			const all = await readdir(where, { withFileTypes: true }).catch(() => []);
			const kept = await Promise.all(all.map(async (entry) => !(await keepsKeys(resolve(where, entry.name)))));
			const visible = all.filter((_, at) => kept[at]);
			const listed = await Promise.all(
				visible
					.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
					.slice(0, ENTRIES_LIMIT)
					.map(async (entry) => ({ name: entry.name, folder: entry.isDirectory(), size: entry.isDirectory() ? null : ((await stat(resolve(where, entry.name)).catch(() => null))?.size ?? null) })),
			);
			return { ...base, kind: 'folder', entries: listed, more: Math.max(0, visible.length - ENTRIES_LIMIT) };
		}
		if (info.isDirectory()) return { ...base, kind: 'binary' };
		if (!info.isFile()) throw refused(415, t('{path} 不是文件', { path: base.shown }));
		const type = RAW_TYPES[extname(where).toLowerCase()];
		if (type) return { ...base, kind: type === 'application/pdf' ? 'pdf' : 'image' };
		// A Word document, a workbook: drawn by the panel from its bytes (raw); a PowerPoint, an old `.doc` are not.
		const office = officeKind(where);
		if (office === 'document' || office === 'sheet') return { ...base, kind: 'office', office };
		if (OPAQUE.test(where)) return { ...base, kind: 'binary' };
		const handle = await open(where, 'r');
		try {
			const buffer = Buffer.alloc(Math.min(info.size, TEXT_LIMIT));
			const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
			const bytes = buffer.subarray(0, bytesRead);
			const truncated = info.size > bytesRead;
			const decoded = previewText(bytes, { encoding: options?.encoding, partial: truncated });
			if (!decoded) return { ...base, kind: 'binary' };
			const { encoding, marked } = decoded;
			let { text } = decoded;
			// Prefer a whole line. For a single long line the decoder has already
			// withheld the bytes of any partial final character.
			const cut = truncated ? text.lastIndexOf('\n') : -1;
			if (cut >= 0) text = text.slice(0, cut);
			return { ...base, kind: 'text', text, truncated, bytesRead, encoding, marked };
		} finally {
			await handle.close();
		}
	}

	/** A picture, a PDF, a Word or Excel file, a CSV to be sent as itself: where it is and its type (others refused). */
	async function raw(session, written, options) {
		const { real: where } = await locate(session, written, options);
		const extension = extname(where).toLowerCase();
		const type = RAW_TYPES[extension] ?? DRAWN_TYPES[extension];
		if (!type) throw refused(415, t('只发送图片、PDF、Word 和表格'));
		const info = await stat(where);
		if (!info.isFile()) throw refused(415, t('不是文件'));
		return { path: where, type, size: info.size };
	}

	/** A file (or a document that is a folder) to be opened with its own app: where it is (a plain folder refused). */
	async function openable(session, written, options) {
		const { real: where, absolute, cwd } = await locate(session, written, options);
		if ((await stat(where)).isDirectory() && !DOCUMENT_FOLDER.test(where)) throw refused(400, t('{path} 是文件夹', { path: shown(absolute, cwd) }));
		return where;
	}

	return { locate, look, raw, openable, shown, roots: () => ({ notes: resolve(notesRoot), blog: resolve(blogRoot), chats: resolve(chatsRoot), home }) };
}
