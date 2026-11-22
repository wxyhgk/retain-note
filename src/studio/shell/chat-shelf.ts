import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown, ChatPlaced } from '../api/library.ts';
import { fuzzyScore, fuzzyScoreWithHint } from '../common/fuzzy-find.ts';

/**
 * The left column's 对话 arranged (ChatList.tsx draws it): what is pinned, the folders (nested, the busiest first; those
 * left alone a while together at their end), the conversations of the last days wherever they are, those in no
 * folder, what is archived. Only arranging here, nothing drawn or asked of the server.
 */

const DAY = 24 * 60 * 60 * 1000;
/** 最近: conversations spoken in within these days, wherever they are. */
export const RECENT_DAYS = 7;
/** Folders at the top not touched for these days go together into 其他文件夹. */
export const QUIET_DAYS = 14;
/** In a folder, conversations older than these days fold into 更早. */
export const EARLIER_DAYS = 30;

/** A folder as listed: its path of names, the folders in it, its conversations (newest first), all of them counted. */
export type FolderNode = {
	folder: ChatFolder;
	/** Its names from the top: 「课题 / HF 推导」. */
	path: string;
	depth: number;
	folders: FolderNode[];
	chats: Conversation[];
	/** How many conversations are in it, all the way down. */
	count: number;
	/** Whether one inside (all the way down) is at work. */
	busy: boolean;
	/** When something in it was last spoken in (ms); made, when it has nothing. */
	active: number;
};

export type ChatShelf = {
	pinnedFolders: FolderNode[];
	pinnedChats: Conversation[];
	/** The folders at the top, the busiest first; `quiet`, those not touched for QUIET_DAYS. */
	folders: FolderNode[];
	quiet: FolderNode[];
	/** Spoken in within RECENT_DAYS, wherever they are (not those pinned). */
	recent: Conversation[];
	/** In no folder and older than that. */
	loose: Conversation[];
	archivedFolders: FolderNode[];
	archivedChats: Conversation[];
	/** Each folder there is, by its id (those archived too). */
	nodes: Map<string, FolderNode>;
};

/** When a conversation was last spoken in (ms; 0 when it cannot be read). */
export function spokenAt(chat: Conversation): number {
	const at = Date.parse(chat.updated || chat.created || '');
	return Number.isFinite(at) ? at : 0;
}

/** Whether a conversation is at work (its dot in the list, its folder's). */
export const isBusy = (chat: Conversation): boolean => chat.state === 'running' || chat.state === 'starting';

const newestFirst = (a: Conversation, b: Conversation) => spokenAt(b) - spokenAt(a);

/** A folder's names from the top (「课题 / HF 推导」); none for a folder there is not. */
export function folderPath(folders: ChatFolder[], id: string | null | undefined): string {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const names: string[] = [];
	for (let at = id ? byId.get(id) : undefined, depth = 0; at && depth < 8; depth += 1) {
		names.unshift(at.name);
		at = at.parent ? byId.get(at.parent) : undefined;
	}
	return names.join(' / ');
}

/** Whether `id` or a folder it is in is archived. */
function archivedWithin(byId: Map<string, ChatFolder>, id: string | null): boolean {
	for (let at = id ? byId.get(id) : undefined, depth = 0; at && depth < 8; depth += 1) {
		if (at.archived) return true;
		at = at.parent ? byId.get(at.parent) : undefined;
	}
	return false;
}

/** The folder a conversation is in (null: none, or one there no longer is). */
function folderOf(byId: Map<string, ChatFolder>, placed: ChatPlaced | undefined): string | null {
	return placed?.folder && byId.has(placed.folder) ? placed.folder : null;
}

/** The conversations and how they are placed, arranged for the left column at `now`. */
export function shelve(chats: Conversation[], library: ChatLibraryShown | null, now = Date.now()): ChatShelf {
	const folders = library?.folders ?? [];
	const placedOf = (id: string): ChatPlaced | undefined => library?.chats[id];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const inFolder = new Map<string | null, Conversation[]>();
	for (const chat of chats) {
		const at = folderOf(byId, placedOf(chat.id));
		inFolder.set(at, [...(inFolder.get(at) ?? []), chat]);
	}
	const nodes = new Map<string, FolderNode>();
	/** A folder with what is in it; `whole`, everything (an archived one's): otherwise not what is archived. */
	function node(folder: ChatFolder, depth: number, path: string, whole: boolean): FolderNode {
		const inner = folders.filter((each) => each.parent === folder.id && (whole || !each.archived)).map((each) => node(each, depth + 1, `${path} / ${each.name}`, whole));
		const own = (inFolder.get(folder.id) ?? []).filter((chat) => whole || !placedOf(chat.id)?.archived).sort(newestFirst);
		inner.sort(busiestFirst);
		const made = { folder, path, depth, folders: inner, chats: own, count: own.length + inner.reduce((sum, each) => sum + each.count, 0), busy: own.some(isBusy) || inner.some((each) => each.busy), active: Math.max(0, ...own.map(spokenAt), ...inner.map((each) => each.active)) || folder.created || 0 };
		nodes.set(folder.id, made);
		return made;
	}
	const top = folders.filter((folder) => !folder.parent || !byId.has(folder.parent));
	const shown = top.filter((folder) => !folder.archived).map((folder) => node(folder, 0, folder.name, false));
	// Those archived where what they are in is not: listed (with what is in them) under 已归档.
	const archivedFolders = folders
		.filter((folder) => folder.archived && !archivedWithin(byId, folder.parent && byId.has(folder.parent) ? folder.parent : null))
		.map((folder) => node(folder, 0, folderPath(folders, folder.id), true))
		.sort(busiestFirst);
	// Folders inside others kept with the rest: those not reached above (an archived one's, a pinned one's own node) made.
	const pinnedFolders = folders
		.filter((folder) => folder.pinned && !archivedWithin(byId, folder.id))
		.map((folder) => nodes.get(folder.id) ?? node(folder, 0, folderPath(folders, folder.id), false))
		.sort(busiestFirst);
	const unpinned = shown.filter((each) => !each.folder.pinned).sort(busiestFirst);
	const quiet = unpinned.filter((each) => !each.busy && now - each.active > QUIET_DAYS * DAY);

	const live = chats.filter((chat) => !placedOf(chat.id)?.archived && !archivedWithin(byId, folderOf(byId, placedOf(chat.id))));
	const pinnedChats = live.filter((chat) => placedOf(chat.id)?.pinned).sort(newestFirst);
	const unpinnedChats = live.filter((chat) => !placedOf(chat.id)?.pinned);
	const fresh = (chat: Conversation) => isBusy(chat) || now - spokenAt(chat) <= RECENT_DAYS * DAY;
	return {
		pinnedFolders,
		pinnedChats,
		folders: unpinned.filter((each) => !quiet.includes(each)),
		quiet,
		recent: unpinnedChats.filter(fresh).sort(newestFirst),
		loose: unpinnedChats.filter((chat) => !fresh(chat) && !folderOf(byId, placedOf(chat.id))).sort(newestFirst),
		archivedFolders,
		archivedChats: chats.filter((chat) => placedOf(chat.id)?.archived && !archivedWithin(byId, folderOf(byId, placedOf(chat.id)))).sort(newestFirst),
		nodes,
	};
}

function busiestFirst(a: FolderNode, b: FolderNode): number {
	return b.active - a.active || a.folder.name.localeCompare(b.folder.name);
}

/** A folder's conversations: those of the last EARLIER_DAYS, and the older ones (folded into 更早). */
export function splitEarlier(chats: Conversation[], now = Date.now()): { recent: Conversation[]; earlier: Conversation[] } {
	const old = (chat: Conversation) => !isBusy(chat) && now - spokenAt(chat) > EARLIER_DAYS * DAY;
	return { recent: chats.filter((chat) => !old(chat)), earlier: chats.filter(old) };
}

/**
 * What the filter at the top finds: the folders whose path has the words, and the conversations whose title, or their
 * folder's path, has them (those archived last, then the best matched, then the newest), each with its folder's path.
 * The words by their letters or pinyin, as ⌘K (fuzzy-find.ts): `zb` finds 周报.
 */
export function filterShelf(chats: Conversation[], library: ChatLibraryShown | null, query: string): { folders: Array<{ folder: ChatFolder; path: string }>; chats: Array<{ chat: Conversation; path: string; archived: boolean }> } {
	const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
	if (!words.length) return { folders: [], chats: [] };
	const folders = library?.folders ?? [];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const found = chats
		.map((chat) => {
			const placed = library?.chats[chat.id];
			const folder = folderOf(byId, placed);
			const path = folderPath(folders, folder);
			return { chat, path, archived: Boolean(placed?.archived) || archivedWithin(byId, folder), score: fuzzyScoreWithHint(query, chat.title ?? '', path) };
		})
		.filter((each) => each.score !== null)
		.sort((a, b) => Number(a.archived) - Number(b.archived) || b.score! - a.score! || newestFirst(a.chat, b.chat))
		.map(({ score: _score, ...each }) => each);
	return {
		folders: folders
			.filter((folder) => !archivedWithin(byId, folder.id))
			.map((folder) => {
				const path = folderPath(folders, folder.id);
				return { folder, path, score: fuzzyScore(query, path) };
			})
			.filter((each) => each.score !== null)
			.sort((a, b) => b.score! - a.score! || a.path.localeCompare(b.path))
			.map(({ score: _score, ...each }) => each),
		chats: found,
	};
}

/** The folders a conversation (or folder) can be moved into, by path, those with the words first; not archived ones. */
export function folderChoices(library: ChatLibraryShown | null, query = '', { except }: { except?: string } = {}): Array<{ id: string; path: string; depth: number }> {
	const folders = library?.folders ?? [];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
	/** Inside `except` (or it): a folder cannot go into itself. */
	const within = (id: string) => {
		for (let at = byId.get(id), depth = 0; at && depth < 8; depth += 1) {
			if (at.id === except) return true;
			at = at.parent ? byId.get(at.parent) : undefined;
		}
		return false;
	};
	return folders
		.filter((folder) => !archivedWithin(byId, folder.id) && !(except && within(folder.id)))
		.map((folder) => {
			const path = folderPath(folders, folder.id);
			return { id: folder.id, path, depth: path.split(' / ').length - 1 };
		})
		.filter(({ path }) => !words.length || fuzzyScore(query, path) !== null)
		.sort((a, b) => a.path.localeCompare(b.path));
}

/** The folders a folder is in, from the top (to unfold them when it is shown). */
export function foldersAbove(folders: ChatFolder[], id: string): string[] {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const above: string[] = [];
	for (let at = byId.get(id)?.parent ? byId.get(byId.get(id)!.parent!) : undefined, depth = 0; at && depth < 8; depth += 1) {
		above.unshift(at.id);
		at = at.parent ? byId.get(at.parent) : undefined;
	}
	return above;
}
