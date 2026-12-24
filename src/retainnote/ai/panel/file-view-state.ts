import { createStore } from '../../common/create-store.ts';
import type { ChatFileRoots } from '../../api/chat-files.ts';
import type { FileLines } from '@blog/answer-text/paths.ts';

/**
 * The files a conversation of the AI panel names, opened in its file view (FileView.tsx): which is shown (and those
 * gone through to it, for ←), where the notes are (paths said from them), and how a path written in what the AI did
 * or said is read (its lines after it). Pure: it loads in node (tests/chat-file-view.test.ts).
 */

/** How a path written in what the AI said is read (and whether code in it is one): @blog/answer-text/paths.ts. */
export { looksLikePath, parseFileRef, type FileLines } from '@blog/answer-text/paths.ts';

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
	/**
	 * Where that change is: of the notes (`path` then made whole from them: listed by its path from blog/), or of the
	 * conversation's own working folder (对话文件夹, from where it works). None: a step's (its path as the step has it).
	 */
	changesWhere?: 'notes' | 'workspace' | null;
	/** The file's path as the turn's changes list it, when `path` is not that (a note's made whole). */
	changesPath?: string | null;
};

export type FileMode = 'diff' | 'file' | 'drawn' | 'sheet' | 'preview';
export type FilePlace = { mode?: FileMode; top?: number; left?: number };

/** In AI 问答 the workbench owns the tabs. Each file tab keeps its own ← history. */
export type FileDock = {
	target: HTMLElement;
	open(stack: FileRequest[]): void;
	close(): void;
};

/** The file shown on top; those under it, gone back to with ←. */
export const fileView = createStore<{ stack: FileRequest[]; dock?: FileDock; place?: FilePlace }>({ stack: [] });

function display(stack: FileRequest[]): void {
	const { dock } = fileView.get();
	if (!dock) fileView.set({ stack });
	else if (stack.length) dock.open(stack);
	else dock.close();
}

/** A file shown: in place of what was (`push`: over it, ← back to it). */
export function openFileView(request: FileRequest, { push = false }: { push?: boolean } = {}): void {
	display(push ? [...fileView.get().stack, request] : [request]);
}

export function backFileView(): void {
	display(fileView.get().stack.slice(0, -1));
}

export function closeFileView(): void {
	display([]);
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

