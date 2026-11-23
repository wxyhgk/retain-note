import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown, ChatPlaced, PlaceChange } from '../api/library.ts';
import { fuzzyScore, fuzzyScoreWithHint } from '../common/fuzzy-find.ts';

/**
 * The left column's 对话 arranged (ChatList.tsx draws it as a tree, @headless-tree): what is pinned, the folders
 * (nested, the busiest first; those left alone a while together at their end), the conversations in no folder (older
 * ones folded into 更早), what is archived. Each conversation is listed once: in its folder, or pinned, or 未归类, or
 * 已归档. Also what a drag onto a place does (or that it makes no sense). Only arranging here, nothing drawn or asked
 * of the server.
 */

const DAY = 24 * 60 * 60 * 1000;
/** 未归类: conversations in no folder spoken in within these days shown; older ones fold into 更早. */
export const RECENT_DAYS = 7;
/** Folders at the top not touched for these days go together into 其他文件夹. */
export const QUIET_DAYS = 14;
/** In a folder, conversations older than these days fold into 更早. */
export const EARLIER_DAYS = 30;
/** How deep folders go (as the server keeps them: ai/chat-library.mjs). */
export const DEPTH_MAX = 4;

/** A folder as listed: its path of names, the folders in it, its conversations (newest first), all of them counted. */
export type FolderNode = {
	folder: ChatFolder;
	/** Its names from the top: 「课题 / HF 推导」. */
	path: string;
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
	/** Pinned folders (wherever they are: listed here only, not in the folder they are in) and conversations. */
	pinnedFolders: FolderNode[];
	pinnedChats: Conversation[];
	/** The folders at the top, the busiest first; `quiet`, those not touched for QUIET_DAYS. */
	folders: FolderNode[];
	quiet: FolderNode[];
	/** In no folder (not pinned, not archived), newest first: 未归类. */
	loose: Conversation[];
	archivedFolders: FolderNode[];
	archivedChats: Conversation[];
	/** The path of the folder each conversation in one is in (shown beside those listed out of it: pinned, archived). */
	paths: Map<string, string>;
};

/** When a conversation was last spoken in (ms; 0 when it cannot be read). */
export function spokenAt(chat: Conversation): number {
	const at = Date.parse(chat.updated || chat.created || '');
	return Number.isFinite(at) ? at : 0;
}

/** Whether a conversation is at work (its dot in the list, its folder's). */
export const isBusy = (chat: Conversation): boolean => chat.state === 'running' || chat.state === 'starting';

const newestFirst = (a: Conversation, b: Conversation) => spokenAt(b) - spokenAt(a);

/** The folders above `id` (nearest last), stopping at one there is not; at most DEPTH_MAX + 4 (a loop never ends it). */
function chainUp(byId: Map<string, ChatFolder>, id: string | null | undefined): ChatFolder[] {
	const chain: ChatFolder[] = [];
	for (let at = id ? byId.get(id) : undefined; at && chain.length < DEPTH_MAX + 4; at = at.parent ? byId.get(at.parent) : undefined) chain.unshift(at);
	return chain;
}

/** A folder's names from the top (「课题 / HF 推导」); none for a folder there is not. */
export function folderPath(folders: ChatFolder[], id: string | null | undefined): string {
	return chainUp(new Map(folders.map((folder) => [folder.id, folder])), id)
		.map((folder) => folder.name)
		.join(' / ');
}

/** Whether `id` or a folder it is in is archived. */
function archivedWithin(byId: Map<string, ChatFolder>, id: string | null): boolean {
	return chainUp(byId, id).some((folder) => folder.archived);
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
	const made = new Map<string, FolderNode>();
	/**
	 * A folder with what is in it. `whole`: everything (an archived one's); otherwise not what is archived, pinned
	 * (listed under 置顶 instead) or archived.
	 */
	function node(folder: ChatFolder, path: string, whole: boolean, depth = 0): FolderNode {
		const known = made.get(folder.id);
		if (known) return known;
		const inner =
			depth > DEPTH_MAX + 2
				? []
				: folders.filter((each) => each.parent === folder.id && each.id !== folder.id && (whole || (!each.archived && !each.pinned))).map((each) => node(each, `${path} / ${each.name}`, whole, depth + 1));
		const own = (inFolder.get(folder.id) ?? []).filter((chat) => whole || (!placedOf(chat.id)?.archived && !placedOf(chat.id)?.pinned)).sort(newestFirst);
		inner.sort(busiestFirst);
		const shaped: FolderNode = {
			folder,
			path,
			folders: inner,
			chats: own,
			count: own.length + inner.reduce((sum, each) => sum + each.count, 0),
			busy: own.some(isBusy) || inner.some((each) => each.busy),
			active: Math.max(0, ...own.map(spokenAt), ...inner.map((each) => each.active)) || folder.created || 0,
		};
		made.set(folder.id, shaped);
		return shaped;
	}
	const top = folders.filter((folder) => !folder.parent || !byId.has(folder.parent));
	// Those archived where what they are in is not: listed (with everything in them) under 已归档.
	const archivedFolders = folders
		.filter((folder) => folder.archived && !archivedWithin(byId, folder.parent && byId.has(folder.parent) ? folder.parent : null))
		.map((folder) => node(folder, folderPath(folders, folder.id), true))
		.sort(busiestFirst);
	const pinnedFolders = folders
		.filter((folder) => folder.pinned && !archivedWithin(byId, folder.id))
		.map((folder) => node(folder, folderPath(folders, folder.id), false))
		.sort(busiestFirst);
	const unpinned = top
		.filter((folder) => !folder.archived && !folder.pinned)
		.map((folder) => node(folder, folder.name, false))
		.sort(busiestFirst);
	const quiet = unpinned.filter((each) => !each.busy && now - each.active > QUIET_DAYS * DAY);

	const live = chats.filter((chat) => !placedOf(chat.id)?.archived && !archivedWithin(byId, folderOf(byId, placedOf(chat.id))));
	return {
		pinnedFolders,
		pinnedChats: live.filter((chat) => placedOf(chat.id)?.pinned).sort(newestFirst),
		folders: unpinned.filter((each) => !quiet.includes(each)),
		quiet,
		loose: live.filter((chat) => !placedOf(chat.id)?.pinned && !folderOf(byId, placedOf(chat.id))).sort(newestFirst),
		archivedFolders,
		archivedChats: chats.filter((chat) => placedOf(chat.id)?.archived && !archivedWithin(byId, folderOf(byId, placedOf(chat.id)))).sort(newestFirst),
		paths: new Map(chats.flatMap((chat) => {
			const folder = folderOf(byId, placedOf(chat.id));
			return folder ? [[chat.id, folderPath(folders, folder)] as const] : [];
		})),
	};
}

function busiestFirst(a: FolderNode, b: FolderNode): number {
	return b.active - a.active || a.folder.name.localeCompare(b.folder.name);
}

/**
 * Conversations split: those of the last `days` (a folder's: EARLIER_DAYS; 未归类's: RECENT_DAYS), and the older ones
 * (folded into 更早); those at work always among the first.
 */
export function splitEarlier(chats: Conversation[], now = Date.now(), days = EARLIER_DAYS): { recent: Conversation[]; earlier: Conversation[] } {
	const old = (chat: Conversation) => !isBusy(chat) && now - spokenAt(chat) > days * DAY;
	return { recent: chats.filter((chat) => !old(chat)), earlier: chats.filter(old) };
}

/** The parts of the list, in order. */
export type PartId = 'pinned' | 'folders' | 'loose' | 'archived';

/**
 * One line of the tree. `part`: the part of the list it is in; `in`: the folder it is in (null: none, or the part
 * itself). Keys: `part:…`, `folder:<id>`, `chat:<id>`, `earlier:<key of what it is in>`, `quiet`, `empty:<folder>`,
 * `add-folder`, `new:<parent>` (a new folder's name being typed), `found:<folder>` (a folder the filter found).
 */
export type ShelfItem = { key: string; part: PartId | null; in: string | null } & (
	| { kind: 'root' }
	| { kind: 'part'; count: number }
	| { kind: 'folder'; node: FolderNode }
	| { kind: 'chat'; chat: Conversation; path: string; archived: boolean }
	| { kind: 'earlier'; count: number }
	| { kind: 'quiet'; count: number }
	| { kind: 'empty' }
	| { kind: 'add-folder' }
	| { kind: 'new-folder'; parent: string | null }
	| { kind: 'found-folder'; folder: ChatFolder; path: string }
);

/** The tree the list draws: each line by its key, what is under each (in order), and what each is under. */
export type ShelfTree = { items: Map<string, ShelfItem>; children: Map<string, string[]>; parents: Map<string, string> };

export const ROOT = 'root';
export const partKey = (part: PartId) => `part:${part}`;
export const folderKey = (id: string) => `folder:${id}`;
export const chatKey = (id: string) => `chat:${id}`;
export const newFolderKey = (parent: string | null) => `new:${parent ?? ''}`;

/** Lines that fold: those with lines under them. */
export const folds = (item: ShelfItem): boolean => item.kind === 'root' || item.kind === 'part' || item.kind === 'folder' || item.kind === 'earlier' || item.kind === 'quiet';

function growing(): ShelfTree & { add(under: string, item: ShelfItem): void } {
	const items = new Map<string, ShelfItem>([[ROOT, { key: ROOT, kind: 'root', part: null, in: null }]]);
	const children = new Map<string, string[]>([[ROOT, []]]);
	const parents = new Map<string, string>();
	return {
		items,
		children,
		parents,
		add(under, item) {
			// Each line once (a folder or conversation met twice, from a library changed by hand, kept where first met).
			if (items.has(item.key)) return;
			items.set(item.key, item);
			children.set(item.key, []);
			children.get(under)?.push(item.key);
			parents.set(item.key, under);
		},
	};
}

/**
 * The list as a tree: the parts (置顶 when anything is pinned; 文件夹 always; 未归类 and 已归档 when they hold
 * something, or while something is dragged: places to drop it), and in them what chat-shelf arranged. `naming`: a new
 * folder's name being typed under that folder (null: at the top).
 */
export function shelfTree(shelf: ChatShelf, { now = Date.now(), naming, dragging = false }: { now?: number; naming?: { parent: string | null } | null; dragging?: boolean } = {}): ShelfTree {
	const tree = growing();
	function chats(under: string, list: Conversation[], part: PartId, folder: string | null, days: number | null, path: (chat: Conversation) => string = () => ''): void {
		const { recent, earlier } = days === null ? { recent: list, earlier: [] } : splitEarlier(list, now, days);
		for (const chat of recent) tree.add(under, { key: chatKey(chat.id), kind: 'chat', chat, path: path(chat), archived: part === 'archived', part, in: folder });
		if (!earlier.length) return;
		const key = `earlier:${under}`;
		tree.add(under, { key, kind: 'earlier', count: earlier.length, part, in: folder });
		for (const chat of earlier) tree.add(key, { key: chatKey(chat.id), kind: 'chat', chat, path: path(chat), archived: part === 'archived', part, in: folder });
	}
	function folder(under: string, node: FolderNode, part: PartId, parent: string | null): void {
		const key = folderKey(node.folder.id);
		tree.add(under, { key, kind: 'folder', node, part, in: parent });
		if (naming?.parent === node.folder.id) tree.add(key, { key: newFolderKey(node.folder.id), kind: 'new-folder', parent: node.folder.id, part, in: node.folder.id });
		for (const inner of node.folders) folder(key, inner, part, node.folder.id);
		chats(key, node.chats, part, node.folder.id, EARLIER_DAYS);
		if (!node.folders.length && !node.chats.length && naming?.parent !== node.folder.id) tree.add(key, { key: `empty:${node.folder.id}`, kind: 'empty', part, in: node.folder.id });
	}
	function part(id: PartId, count: number): string {
		const key = partKey(id);
		tree.add(ROOT, { key, kind: 'part', count, part: id, in: null });
		return key;
	}
	/** Where a conversation out of its folder (pinned, archived) is: shown beside its title. */
	const placeOf = (chat: Conversation) => shelf.paths.get(chat.id) ?? '';

	if (shelf.pinnedFolders.length || shelf.pinnedChats.length) {
		const under = part('pinned', shelf.pinnedFolders.length + shelf.pinnedChats.length);
		for (const node of shelf.pinnedFolders) folder(under, node, 'pinned', null);
		chats(under, shelf.pinnedChats, 'pinned', null, null, placeOf);
	}
	const folders = part('folders', shelf.folders.length + shelf.quiet.length);
	if (naming && naming.parent === null) tree.add(folders, { key: newFolderKey(null), kind: 'new-folder', parent: null, part: 'folders', in: null });
	for (const node of shelf.folders) folder(folders, node, 'folders', null);
	if (shelf.quiet.length) {
		tree.add(folders, { key: 'quiet', kind: 'quiet', count: shelf.quiet.length, part: 'folders', in: null });
		for (const node of shelf.quiet) folder('quiet', node, 'folders', null);
	}
	if (!shelf.folders.length && !shelf.quiet.length && !naming) tree.add(folders, { key: 'add-folder', kind: 'add-folder', part: 'folders', in: null });
	if (shelf.loose.length || dragging) chats(part('loose', shelf.loose.length), shelf.loose, 'loose', null, RECENT_DAYS);
	const archived = shelf.archivedFolders.length + shelf.archivedChats.length;
	if (archived || dragging) {
		const under = part('archived', archived);
		for (const node of shelf.archivedFolders) folder(under, node, 'archived', null);
		chats(under, shelf.archivedChats, 'archived', null, null, placeOf);
	}
	return tree;
}

/** What the filter found, as a tree: the folders, then the conversations, each a line at the top. */
export function foundTree(found: ReturnType<typeof filterShelf>): ShelfTree {
	const tree = growing();
	for (const { folder, path } of found.folders) tree.add(ROOT, { key: `found:${folder.id}`, kind: 'found-folder', folder, path, part: null, in: null });
	for (const { chat, path, archived } of found.chats) tree.add(ROOT, { key: chatKey(chat.id), kind: 'chat', chat, path, archived, part: null, in: null });
	return tree;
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
	return folders
		.filter((folder) => !archivedWithin(byId, folder.id) && !(except && chainUp(byId, folder.id).some((each) => each.id === except)))
		.map((folder) => {
			const path = folderPath(folders, folder.id);
			return { id: folder.id, path, depth: path.split(' / ').length - 1 };
		})
		.filter(({ path }) => !words.length || fuzzyScore(query, path) !== null)
		.sort((a, b) => a.path.localeCompare(b.path));
}

/** How deep a folder is (one at the top: 1). */
export function folderDepth(folders: ChatFolder[], id: string): number {
	return chainUp(new Map(folders.map((folder) => [folder.id, folder])), id).length;
}

/** How many levels a folder and those inside it take (one with none inside: 1). */
function folderHeight(folders: ChatFolder[], id: string, seen = 0): number {
	if (seen > DEPTH_MAX + 1) return seen;
	return 1 + Math.max(0, ...folders.filter((each) => each.parent === id && each.id !== id).map((each) => folderHeight(folders, each.id, seen + 1)));
}

/** A folder's change (ShellActions.changeChatFolder). */
export type FolderChange = { parent?: string | null; pinned?: boolean; archived?: boolean };

/** What a drop does: conversations placed, folders changed; `into`, the folder to unfold to show them. */
export type DropPlan = { chats: { ids: string[]; change: PlaceChange } | null; folders: Array<{ id: string; change: FolderChange }>; into: string | null };

/**
 * What dropping `dragged` (conversations and folders: lines of the tree) onto `target` does, or null when it makes no
 * sense: a folder takes conversations and folders (no folder into itself or one inside it, none deeper than
 * DEPTH_MAX; an archived one takes nothing); 文件夹 takes folders (to the top), 未归类 conversations (out of their
 * folder), 置顶 and 已归档 both. What is there already is left alone; nothing to do at all is no drop either. Pinned
 * or archived things dropped into a folder (or to the top, or 未归类) are no longer, so they are seen to go there.
 */
export function dropPlan(library: ChatLibraryShown | null, dragged: ShelfItem[], target: ShelfItem): DropPlan | null {
	const folders = library?.folders ?? [];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	if (!dragged.length || dragged.some((item) => item.kind !== 'chat' && item.kind !== 'folder')) return null;
	const chatIds = dragged.flatMap((item) => (item.kind === 'chat' ? [item.chat.id] : []));
	const folderIds = dragged.flatMap((item) => (item.kind === 'folder' ? [item.node.folder.id] : []));
	const placed = (id: string): ChatPlaced => library?.chats[id] ?? {};
	const into = target.kind === 'folder' ? target.node.folder.id : target.kind === 'found-folder' ? target.folder.id : null;

	let chatChange: PlaceChange | null = null;
	let chatMoves = (_id: string) => false;
	let folderChange: FolderChange | null = null;
	let folderMoves = (_id: string) => false;
	if (into) {
		if (!byId.has(into) || archivedWithin(byId, into)) return null;
		chatChange = { folder: into, pinned: false, archived: false };
		chatMoves = (id) => folderOf(byId, placed(id)) !== into || Boolean(placed(id).pinned || placed(id).archived);
		folderChange = { parent: into, pinned: false, archived: false };
		for (const id of folderIds) {
			if (id === into || chainUp(byId, into).some((each) => each.id === id)) return null;
			if (folderDepth(folders, into) + folderHeight(folders, id) > DEPTH_MAX) return null;
		}
		folderMoves = (id) => byId.get(id)?.parent !== into || Boolean(byId.get(id)?.pinned || byId.get(id)?.archived);
	} else if (target.kind === 'part') {
		const part = target.part;
		if (part === 'folders') {
			if (chatIds.length) return null;
			folderChange = { parent: null, pinned: false, archived: false };
			folderMoves = (id) => Boolean(byId.get(id)?.parent || byId.get(id)?.pinned || byId.get(id)?.archived);
		} else if (part === 'loose') {
			if (folderIds.length) return null;
			chatChange = { folder: null, pinned: false, archived: false };
			chatMoves = (id) => Boolean(folderOf(byId, placed(id)) || placed(id).pinned || placed(id).archived);
		} else if (part === 'pinned') {
			chatChange = { pinned: true, archived: false };
			chatMoves = (id) => !placed(id).pinned || Boolean(placed(id).archived);
			folderChange = { pinned: true, archived: false };
			folderMoves = (id) => !byId.get(id)?.pinned || Boolean(byId.get(id)?.archived);
		} else if (part === 'archived') {
			chatChange = { archived: true };
			chatMoves = (id) => !placed(id).archived;
			folderChange = { archived: true };
			folderMoves = (id) => !byId.get(id)?.archived;
		}
	} else return null;

	const ids = chatIds.filter(chatMoves);
	const moved = folderIds.filter(folderMoves);
	if (!ids.length && !moved.length) return null;
	return { chats: ids.length && chatChange ? { ids, change: chatChange } : null, folders: folderChange ? moved.map((id) => ({ id, change: folderChange! })) : [], into };
}
