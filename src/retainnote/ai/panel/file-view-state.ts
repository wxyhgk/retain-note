import { createStore } from '../../common/create-store.ts';
import type { ChatFileRoots } from '../../api/chat-files.ts';

/**
 * The files a conversation of the AI panel names, opened in its file view (FileView.tsx): which is shown (and those
 * gone through to it, for ←), where the notes are (paths said from them), and how a path written in what the AI did
 * or said is read (its lines after it). Pure: it loads in node (tests/chat-file-view.test.ts).
 */

/** Lines of a file to be shown and marked (a read's, `a.ts:12`, `#L10-L40`). */
export type FileLines = { from: number; to: number };

/** A file asked to be looked at: by the conversation that names it, as it is written there. */
export type FileRequest = {
	/** The conversation that names it: a relative path is from where its AI works (a 子 AI's, on its card: its own). */
	conversation: string;
	/** The conversation shown when it was asked, when not `conversation` (a 子 AI's file asked on its card: the parent). */
	askedIn?: string | null;
	/** Where the conversation's AI works: a relative path is from there. */
	cwd: string;
	path: string;
	lines?: FileLines | null;
	/** Its change, as a step made it (the step's diff: maybe only a stretch of the file, from its `line`). */
	diff?: { before: string; after: string; line?: number } | null;
	/** A turn's change of it (改了 N 个文件): its texts before and after the turn, asked when shown. */
	changes?: string | null;
	/** The conversation that turn is of, when not this one (a 子 AI's, on its card). */
	changesOf?: string | null;
};

/** The file shown on top; those under it, gone back to with ←. */
export const fileView = createStore<{ stack: FileRequest[] }>({ stack: [] });

/** A file shown: in place of what was (`push`: over it, ← back to it). */
export function openFileView(request: FileRequest, { push = false }: { push?: boolean } = {}): void {
	fileView.set({ stack: push ? [...fileView.get().stack, request] : [request] });
}

export function backFileView(): void {
	fileView.set({ stack: fileView.get().stack.slice(0, -1) });
}

export function closeFileView(): void {
	fileView.set({ stack: [] });
}

/** Where the notes are (null till the server has said). */
export const fileRoots = createStore<{ roots: ChatFileRoots | null }>({ roots: null });

const trimmed = (path: string) => path.replace(/\/+$/u, '');
/** Whether `path` is `root` or inside it. */
export const isUnder = (root: string, path: string): boolean => Boolean(root) && (path === trimmed(root) || path.startsWith(`${trimmed(root)}/`));

/** `path` from where the AI works (`cwd`), else from the notes, else from home (`~/…`), else whole; as the server says it. */
export function shownPath(path: string, cwd: string | null | undefined, roots: ChatFileRoots | null): string {
	if (!path.startsWith('/')) return path;
	const from = (root: string | null | undefined) => (root && isUnder(root, path) ? path.slice(trimmed(root).length + 1) || '.' : null);
	return from(cwd) ?? from(roots?.notes) ?? (roots?.home && isUnder(roots.home, path) ? `~/${path.slice(trimmed(roots.home).length + 1)}` : path);
}

/** Whether `path` (absolute) is outside the notes' folders (known only once the roots are). */
export function isOutside(path: string, roots: ChatFileRoots | null): boolean {
	if (!roots || !path.startsWith('/')) return false;
	return ![roots.notes, roots.blog, roots.chats].some((root) => isUnder(root, path));
}

/**
 * A path as written with its place after it (`a.ts:12`, `a.ts:12:3`, `a.ts:12-20`, `a.md#L10-L40`, `file:///a.md`):
 * the path and its lines.
 */
export function parseFileRef(written: string): { path: string; lines: FileLines | null } {
	let path = written.trim().replace(/^file:\/\//u, '');
	try {
		if (/%[0-9a-f]{2}/iu.test(path)) path = decodeURI(path);
	} catch {
		// Not encoded after all: as written.
	}
	const anchor = /#L(\d+)(?:[-–]L?(\d+))?$/u.exec(path);
	if (anchor) {
		const from = Number(anchor[1]);
		return { path: path.slice(0, anchor.index), lines: { from, to: Math.max(from, Number(anchor[2] ?? from)) } };
	}
	const place = /:(\d+)(?:[-–](\d+)|:\d+)?:?$/u.exec(path);
	if (place && place.index > 0) {
		const from = Number(place[1]);
		const to = place[2] ? Number(place[2]) : from;
		return { path: path.slice(0, place.index), lines: { from, to: Math.max(from, to) } };
	}
	return { path: path.replace(/#.*$/u, ''), lines: null };
}

/** Extensions a bare name (`report.md`, `run.py`) is taken for a file by. */
const FILE_EXTENSIONS = /\.(?:md|markdown|mdx|txt|rst|tex|bib|log|out|err|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|xml|html?|css|scss|svg|png|jpe?g|gif|webp|avif|bmp|pdf|ts|tsx|js|jsx|mjs|cjs|py|ipynb|rs|go|java|kt|swift|c|h|cc|cpp|hpp|cs|rb|php|lua|r|jl|m|f|f90|f95|sh|zsh|bash|fish|sql|gjf|com|inp|xyz|mol|mol2|sdf|pdb|cif|fchk|chk|cube|dat|vue|svelte|pptx|docx|xlsx|zip)$/iu;

/**
 * Whether code written in what the AI said is a path to a file or a folder (`src/a.ts`, `a.py:12`, `~/x/`, `/tmp/a.log`,
 * `ai/delegations/t1/`): one word, no address, a `/` in it or a file's extension.
 */
export function looksLikePath(text: string): boolean {
	const written = text.trim();
	if (!written || written.length > 400 || /[\s"'`<>{}()=,;|*?$!]/u.test(written) || /^[a-z][a-z0-9+.-]*:\/\//iu.test(written)) return false;
	const { path } = parseFileRef(written);
	if (!path || path === '/' || path === '~' || path.startsWith('//') || /^-/u.test(path) || /^@[\w-]+\//u.test(path)) return false;
	const segments = path.replace(/^~\//u, '').replace(/^\.{1,2}\//u, '').split('/').filter(Boolean);
	if (!segments.length || segments.some((segment) => segment === '...')) return false;
	if (path.includes('/')) return segments.every((segment) => /^[\p{L}\p{N}._@+%~-]+$/u.test(segment)) && (FILE_EXTENSIONS.test(path) || (path.endsWith('/') && !/^\/[^/]+\/$/u.test(path)) || (path.startsWith('/') && segments.length >= 2) || path.startsWith('~/') || path.startsWith('./') || path.startsWith('../') || segments.length >= 3);
	if (!FILE_EXTENSIONS.test(path) || !/^[\p{L}\p{N}._@+-]+$/u.test(path) || /^\.\w+$/u.test(path)) return false;
	// A bare name whose ending is also a word of code or prose (`console.log`, `System.out`, `Node.js`): a file only
	// when it looks like one (`run-1.log`, `index.js`).
	const [, stem = '', ending = ''] = /^(.*)\.([^.]+)$/u.exec(path) ?? [];
	if (/^(?:log|out|err|m|r|f|h|c|cc|com|dat|chk)$/iu.test(ending)) return /[\d_-]/u.test(stem);
	if (/^(?:js|ts)$/iu.test(ending)) return !/^\p{Lu}/u.test(stem);
	return true;
}
