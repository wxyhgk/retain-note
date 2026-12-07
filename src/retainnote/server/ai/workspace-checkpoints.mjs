import { TurnCheckpoints } from '@blog/agents/turn-checkpoints.mjs';

import { isSecret } from './chat-file-view.mjs';
import { chatCheckpointsFolder, chatWorkspaceOf } from './chat-workspaces.mjs';

/**
 * What a turn changed in a conversation's own working folder (chat-workspaces.mjs), kept as the notes' turns are
 * (turn-checkpoints.mjs): listed under the turn with the notes' (对话文件夹), looked at, put back, gone back to. A 子 AI
 * works in its parent's folder: its turns keep that one. Only such a folder is kept, never an article's or a code
 * repository's (an article's is in the notes, kept already).
 *
 * A folder the AI computes in may hold large output, so it is kept within these limits (the notes are not):
 * - as the notes': pictures, videos, PDFs, archives, Office files and any file over 1 MB are not copied, only noted by
 *   their size and time (one the turn made can be taken away; one it changed or deleted cannot be put back);
 * - files that keep keys (chat-file-view.mjs `isSecret`: .env, keys, credentials) never read: noted the same way;
 * - virtual environments and tools' caches not looked into (SKIPPED);
 * - at most BUDGET bytes newly copied in one snapshot: files past it noted, not copied (copied once, a file stays
 *   copied while under 1 MB);
 * - a folder of more than MAX_FILES files not kept at all: that turn lists only the notes' changes.
 */
export const WORKSPACE_LIMITS = Object.freeze({
	/** Bytes newly copied in one snapshot, at most. */
	budget: 32 * 1024 * 1024,
	/** Files in the folder, at most; more: not kept. */
	maxFiles: 20_000,
	skipFolders: ['.venv', 'venv', '.tox', '.mypy_cache', '.pytest_cache', '.ruff_cache', '.ipynb_checkpoints'],
	secret: (path) => isSecret(path),
});

/** The snapshots of a conversation's folder, by its cwd (null: not a conversation's own folder); one for each. */
export function workspaceCheckpoints(blogRoot, limits = WORKSPACE_LIMITS) {
	/** @type {Map<string, TurnCheckpoints>} */
	const made = new Map();
	return (cwd) => {
		const root = chatWorkspaceOf(blogRoot, cwd);
		if (!root) return null;
		let found = made.get(root);
		if (!found) {
			found = new TurnCheckpoints(root, chatCheckpointsFolder(blogRoot), limits);
			made.set(root, found);
		}
		return found;
	};
}
