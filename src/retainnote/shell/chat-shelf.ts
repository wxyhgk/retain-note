import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { ChatFolder, ChatLibraryShown, ChatPlaced, PlaceChange } from '../api/library.ts';
import { fuzzyScore, fuzzyScoreWithHint } from '../common/fuzzy-find.ts';
import type { ChatStatus } from './chat-status.ts';

/**
 * The conversations of AI 问答 and their folders, arranged: for the short list in the left column (ChatList.tsx: 要你处理,
 * 置顶, 最近) and for 对话管理, a page like a Finder window (ChatManager.tsx: the folders as a tree, what is in the place
 * shown, sorted; the path to it; where a conversation lives; what a drop onto a place does; the window of a long list
 * drawn). Only arranging here, nothing drawn or asked of the server.
 */

/** How deep folders go (as the server keeps them: ai/chat-library.mjs). */
export const DEPTH_MAX = 4;
/** 最近 in the left column: the latest conversations (in any folder) not listed above them. */
export const SIDEBAR_RECENT = 10;
/** 最近 in 对话管理: how many of the latest. */
export const MANAGER_RECENT = 100;

/** A place of 对话管理: the top (对话: those in no folder), a folder, or one of the lists above the folders. */
export type Place = { kind: 'root' } | { kind: 'folder'; id: string } | { kind: 'recent' } | { kind: 'attention' } | { kind: 'archived' };
export type Smart = 'recent' | 'attention' | 'archived';
export const ROOT_PLACE: Place = { kind: 'root' };

/** A place as words (kept, compared): `root`, `folder:<id>`, `recent`, `attention`, `archived`. */
export function placeKey(place: Place): string {
	return place.kind === 'folder' ? `folder:${place.id}` : place.kind;
}
export function placeOfKey(key: unknown): Place | null {
	if (typeof key !== 'string') return null;
	if (key === 'root' || key === 'recent' || key === 'attention' || key === 'archived') return { kind: key };
	if (key.startsWith('folder:') && key.length > 'folder:'.length) return { kind: 'folder', id: key.slice('folder:'.length) };
	return null;
}

/**
 * A folder or a conversation listed. Keys: `folder:<id>`, `chat:<id>`. `path`: where one shown out of its folder is
 * (pinned, 最近, 要你处理, 已归档, found); empty otherwise. A folder's `inside`: the conversations in it, all the way down.
 */
export type FolderRow = { kind: 'folder'; key: string; folder: ChatFolder; path: string; count: number; inside: Conversation[] };
export type ChatRow = { kind: 'chat'; key: string; chat: Conversation; path: string; archived: boolean };
export type Row = FolderRow | ChatRow;

export const chatKey = (id: string) => `chat:${id}`;
export const folderKey = (id: string) => `folder:${id}`;

/** When a conversation was last spoken in (ms; 0 when it cannot be read). */
export function spokenAt(chat: Conversation): number {
	const at = Date.parse(chat.updated || chat.created || '');
	return Number.isFinite(at) ? at : 0;
}

/** Whether a conversation is at work. */
export const isBusy = (chat: Conversation): boolean => chat.state === 'running' || chat.state === 'starting';

const newestFirst = (a: Conversation, b: Conversation) => spokenAt(b) - spokenAt(a) || a.id.localeCompare(b.id);

/** The folders above `id` and it (nearest last), stopping at one there is not; at most DEPTH_MAX + 4 (a loop never ends it). */
function chainUp(byId: Map<string, ChatFolder>, id: string | null | undefined): ChatFolder[] {
	const chain: ChatFolder[] = [];
	for (let at = id ? byId.get(id) : undefined; at && chain.length < DEPTH_MAX + 4; at = at.parent ? byId.get(at.parent) : undefined) {
		if (chain.includes(at)) break;
		chain.unshift(at);
	}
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

/**
 * The 子 AI's conversations (tasks delegated from another: `delegatedFrom`) are not listed on their own: shown as their
 * AIs' logos on the line of the conversation they were delegated from (the author's call, 2026-12-02), reached from its
 * 「N 个子 AI」 card. Those listed, and those under another (their parent's id → them), the parent listed.
 */
export function nestDelegated(chats: Conversation[]): { roots: Conversation[]; under: Map<string, Conversation[]> } {
	const ids = new Set(chats.map((chat) => chat.id));
	const under = new Map<string, Conversation[]>();
	const roots: Conversation[] = [];
	for (const chat of chats) {
		const parent = chat.delegatedFrom?.conversationId;
		if (parent && parent !== chat.id && ids.has(parent)) under.set(parent, [...(under.get(parent) ?? []), chat]);
		else roots.push(chat);
	}
	return { roots, under };
}

/** The conversations and their folders, indexed once for every level drawn from them. */
export type Shelf = {
	folders: ChatFolder[];
	byId: Map<string, ChatFolder>;
	/** Every conversation (the 子 AI's too), by id. */
	chats: Map<string, Conversation>;
	/** Those listed (not a 子 AI's), newest first. */
	roots: Conversation[];
	/** The 子 AI's conversations under the one each was delegated from. */
	under: Map<string, Conversation[]>;
	/** The folders in each (null: at the top). */
	subfolders: Map<string | null, ChatFolder[]>;
	/** The conversations listed in each folder (null: in none), newest first. */
	inFolder: Map<string | null, Conversation[]>;
	placed(id: string): ChatPlaced;
};

export function shelve(chats: Conversation[], library: ChatLibraryShown | null): Shelf {
	const folders = library?.folders ?? [];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const { roots, under } = nestDelegated(chats);
	roots.sort(newestFirst);
	const placed = (id: string): ChatPlaced => library?.chats[id] ?? {};
	const subfolders = new Map<string | null, ChatFolder[]>();
	for (const folder of folders) {
		const parent = folder.parent && folder.parent !== folder.id && byId.has(folder.parent) ? folder.parent : null;
		subfolders.set(parent, [...(subfolders.get(parent) ?? []), folder]);
	}
	const inFolder = new Map<string | null, Conversation[]>();
	for (const chat of roots) {
		const at = folderOf(byId, placed(chat.id));
		const list = inFolder.get(at);
		if (list) list.push(chat);
		else inFolder.set(at, [chat]);
	}
	return { folders, byId, chats: new Map(chats.map((chat) => [chat.id, chat])), roots, under, subfolders, inFolder, placed };
}

/** Whether a conversation is archived, by itself or with its folder. */
function isArchived(shelf: Shelf, chat: Conversation): boolean {
	return Boolean(shelf.placed(chat.id).archived) || archivedWithin(shelf.byId, folderOf(shelf.byId, shelf.placed(chat.id)));
}

/** The conversations in a folder, all the way down (those archived only when `whole`: an archived folder's own). */
function within(shelf: Shelf, id: string, whole: boolean, depth = 0): Conversation[] {
	if (depth > DEPTH_MAX + 2) return [];
	const own = (shelf.inFolder.get(id) ?? []).filter((chat) => whole || !shelf.placed(chat.id).archived);
	const inner = (shelf.subfolders.get(id) ?? []).filter((folder) => whole || !folder.archived).flatMap((folder) => within(shelf, folder.id, whole, depth + 1));
	return [...own, ...inner];
}

function folderRow(shelf: Shelf, folder: ChatFolder, { path = '', whole = false }: { path?: string; whole?: boolean } = {}): FolderRow {
	const inside = within(shelf, folder.id, whole || archivedWithin(shelf.byId, folder.id));
	return { kind: 'folder', key: folderKey(folder.id), folder, path, count: inside.length, inside };
}

/** When something in a folder was last spoken in (made, when it has nothing). */
export const activeAt = (row: FolderRow) => row.inside.reduce((latest, chat) => Math.max(latest, spokenAt(chat)), 0) || row.folder.created || 0;
const busiestFirst = (a: FolderRow, b: FolderRow) => activeAt(b) - activeAt(a) || byName(a.folder.name, b.folder.name);

/** Names in order as the author reads them (Chinese by pinyin, numbers by value). */
const collator = new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'en'], { numeric: true, sensitivity: 'base' });
export const byName = (a: string, b: string) => collator.compare(a, b);

function chatRow(shelf: Shelf, chat: Conversation, path = ''): ChatRow {
	return { kind: 'chat', key: chatKey(chat.id), chat, path, archived: isArchived(shelf, chat) };
}

/** Where a conversation is, as its folder's path (empty: in none). */
function pathOf(shelf: Shelf, chat: Conversation): string {
	return chainUp(shelf.byId, folderOf(shelf.byId, shelf.placed(chat.id))).map((folder) => folder.name).join(' / ');
}

/** Most urgent first: waiting for the author, at work, failed, done unseen. */
const URGENCY: Record<Exclude<ChatStatus, null>, number> = { approval: 0, input: 0, working: 1, failed: 2, unseen: 3 };

/** 要你处理: every conversation (the 子 AI's too) waiting for the author, at work, failed or done unseen; the most urgent first. */
export function needingYou(shelf: Shelf, statusOf: (chat: Conversation) => ChatStatus): Conversation[] {
	return [...shelf.chats.values()]
		.map((chat) => ({ chat, status: statusOf(chat) }))
		.filter((each): each is { chat: Conversation; status: Exclude<ChatStatus, null> } => each.status !== null)
		.sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || newestFirst(a.chat, b.chat))
		.map((each) => each.chat);
}

/** One row per team. Keep its place during streaming, until it moves to another urgency group. */
export type ActiveOrder = ReadonlyMap<string, { urgency: number; since: number }>;
export function attentionOrder(shelf: Shelf, statusOf: (chat: Conversation) => ChatStatus, previous?: ActiveOrder): ActiveOrder {
	const listed = new Map<string, { urgency: number; since: number }>();
	for (const chat of shelf.chats.values()) {
		const status = statusOf(chat);
		if (!status) continue;
		let top = chat;
		for (let hops = 0; top.delegatedFrom?.conversationId && hops < 4; hops += 1) {
			const parent = shelf.chats.get(top.delegatedFrom.conversationId);
			if (!parent || parent === top) break;
			top = parent;
		}
		const urgency = URGENCY[status];
		const group = listed.get(top.id);
		if (group && group.urgency < urgency) continue;
		const last = previous?.get(top.id);
		const since = Math.max(group?.urgency === urgency ? group.since : 0, spokenAt(chat));
		listed.set(top.id, last?.urgency === urgency ? last : { urgency, since });
	}
	return new Map([...listed].sort(([a, left], [b, right]) => left.urgency - right.urgency || right.since - left.since || a.localeCompare(b)));
}

export function needingYouListed(shelf: Shelf, statusOf: (chat: Conversation) => ChatStatus): Conversation[] {
	return Array.from(attentionOrder(shelf, statusOf).keys(), (id) => shelf.chats.get(id)!);
}

/** What is archived (not inside something archived): the folders, then the conversations. */
function archivedRows(shelf: Shelf): Row[] {
	const folders = shelf.folders
		.filter((folder) => folder.archived && !archivedWithin(shelf.byId, folder.parent && folder.parent !== folder.id && shelf.byId.has(folder.parent) ? folder.parent : null))
		.map((folder) => folderRow(shelf, folder, { path: folderPath(shelf.folders, folder.parent), whole: true }))
		.sort(busiestFirst);
	const chats = shelf.roots.filter((chat) => shelf.placed(chat.id).archived && !archivedWithin(shelf.byId, folderOf(shelf.byId, shelf.placed(chat.id)))).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat)));
	return [...folders, ...chats];
}

/** Whether a conversation is not archived (by itself or with its folder). */
const liveIn = (shelf: Shelf) => (chat: Conversation) => !isArchived(shelf, chat);

/**
 * What a place of 对话管理 holds (unsorted: sortRows): the top, the folders at the top and the conversations in none; a
 * folder, its folders and its conversations (an archived one: everything in it); 最近, the latest MANAGER_RECENT in any
 * folder; 要你处理, those needing the author (the most urgent first; a 子 AI's by the one it was delegated from); 已归档,
 * what is archived. Those out of their
 * folder with their folder's path.
 */
export function placeRows(shelf: Shelf, place: Place, { statusOf = () => null }: { statusOf?: (chat: Conversation) => ChatStatus } = {}): Row[] {
	const live = liveIn(shelf);
	if (place.kind === 'recent') return shelf.roots.filter(live).slice(0, MANAGER_RECENT).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat)));
	if (place.kind === 'attention') return needingYouListed(shelf, statusOf).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat)));
	if (place.kind === 'archived') return archivedRows(shelf);
	if (place.kind === 'folder') {
		if (!shelf.byId.has(place.id)) return [];
		const whole = archivedWithin(shelf.byId, place.id);
		const folders = (shelf.subfolders.get(place.id) ?? []).filter((folder) => whole || !folder.archived).map((folder) => folderRow(shelf, folder, { whole }));
		const chats = (shelf.inFolder.get(place.id) ?? []).filter((chat) => whole || !shelf.placed(chat.id).archived).map((chat) => chatRow(shelf, chat));
		return [...folders, ...chats];
	}
	const folders = (shelf.subfolders.get(null) ?? []).filter((folder) => !folder.archived).map((folder) => folderRow(shelf, folder));
	return [...folders, ...(shelf.inFolder.get(null) ?? []).filter(live).map((chat) => chatRow(shelf, chat))];
}

/** How 对话管理's list is sorted: by a column, one way or the other. */
export type SortBy = 'name' | 'agent' | 'time' | 'status';
export type Sort = { by: SortBy; desc: boolean };
export const SORT_DEFAULT: Sort = { by: 'time', desc: true };

/**
 * Rows sorted as Finder's columns sort them: the folders first, always; then by the column (`agent`: the AI's name;
 * `status`: the most urgent first, those with nothing to say last), each tie by time (the newest first). A folder's
 * time: when something in it was last spoken in; folders are sorted by name for the AI's and the status's columns.
 */
export function sortRows(rows: Row[], sort: Sort, statusOf: (chat: Conversation) => ChatStatus = () => null): Row[] {
	const flip = sort.desc ? -1 : 1;
	// Worked out once for each row, not at each comparison (a folder's time looks at all in it).
	const times = new Map(rows.map((row) => [row.key, row.kind === 'folder' ? activeAt(row) : spokenAt(row.chat)]));
	const urgencies = sort.by === 'status' ? new Map(rows.map((row) => [row.key, row.kind === 'chat' ? (statusOf(row.chat) === null ? 9 : URGENCY[statusOf(row.chat)!]) : 9])) : null;
	const timeOf = (row: Row) => times.get(row.key) ?? 0;
	const nameOf = (row: Row) => (row.kind === 'folder' ? row.folder.name : row.chat.title || '');
	const compare = (a: Row, b: Row): number => {
		if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
		const newest = timeOf(b) - timeOf(a);
		if (sort.by === 'time') return flip * (timeOf(a) - timeOf(b)) || byName(nameOf(a), nameOf(b));
		if (a.kind === 'folder' || b.kind === 'folder' || sort.by === 'name') return flip * byName(nameOf(a), nameOf(b)) || newest;
		if (sort.by === 'agent') return flip * byName(a.chat.agent.name, b.chat.agent.name) || newest;
		return flip * ((urgencies?.get(a.key) ?? 9) - (urgencies?.get(b.key) ?? 9)) || newest;
	};
	return [...rows].sort(compare);
}

/** A folder of 对话管理's tree: how deep (one at the top: 1), whether it holds folders, whether it is open. */
export type TreeRow = { row: FolderRow; depth: number; kids: boolean; open: boolean };

/**
 * 对话管理's tree of folders (not those archived: they are in 已归档), each under the one it is in, by name; those
 * inside a folder only while it is open (`open`, by id).
 */
export function treeRows(shelf: Shelf, open: ReadonlySet<string>): TreeRow[] {
	const rows: TreeRow[] = [];
	const visit = (parent: string | null, depth: number) => {
		if (depth > DEPTH_MAX + 1) return;
		const folders = (shelf.subfolders.get(parent) ?? []).filter((folder) => !folder.archived).sort((a, b) => byName(a.name, b.name));
		for (const folder of folders) {
			const kids = (shelf.subfolders.get(folder.id) ?? []).some((each) => !each.archived);
			const isOpen = kids && open.has(folder.id);
			rows.push({ row: folderRow(shelf, folder), depth, kids, open: isOpen });
			if (isOpen) visit(folder.id, depth + 1);
		}
	};
	visit(null, 1);
	return rows;
}

/** The folders above a place (its own not), from the top: to be opened in the tree so that it is seen. */
export function foldersAbove(shelf: Shelf, place: Place): string[] {
	if (place.kind !== 'folder') return [];
	return chainUp(shelf.byId, place.id)
		.slice(0, -1)
		.map((folder) => folder.id);
}

/** An opened folder in the left column: how many of its conversations show before 「显示更多」, and how many more each time. */
export const FOLDER_REVEAL = 10;

/** A row of 置顶 or 课题, with how deep it is. */
export type SideFolderRow = FolderRow & { depth: number; open: boolean; kids: boolean };
export type SideChatRow = ChatRow & { depth: number };
/** 「显示更多」 at the end of an opened folder (`folder`) or of 最近 (null): those not shown yet. */
export type SideReveal = { kind: 'reveal'; key: string; depth: number; folder: string | null; hidden: Conversation[] };
export type SideRow = SideFolderRow | SideChatRow;

/**
 * The left column's short list: 要你处理 (every conversation waiting for the author, at work, failed or done unseen, the
 * most urgent first; a 子 AI's by the one it was delegated from), 置顶 (the folders and conversations pinned, anywhere), 课题 (other folders), 最近 (the latest `recent` of those left, in
 * any folder). Each conversation listed once; those archived not at all (but in 要你处理).
 *
 * A folder `opened` (by id) lists what is in it under it, as OpenChamber's session folders do
 * (components/session/SessionFolderItem.tsx): its folders (those not pinned themselves: they are at the top already), each
 * opened in turn when it is, then its conversations not listed above, the first FOLDER_REVEAL (or `reveal`'s count for it)
 * and a 「显示更多」 for the rest. What is in an opened folder is its own: none of it in 最近 (OpenChamber's folders own
 * their sessions). 最近 shows `reveal`'s count for `recent` when more were asked for; `recentHidden`, those after them.
 */
export function sidebarSections(
	shelf: Shelf,
	statusOf: (chat: Conversation) => ChatStatus,
	recent = SIDEBAR_RECENT,
	{ opened = new Set<string>(), reveal = new Map<string, number>(), active = attentionOrder(shelf, statusOf), sort = 'time' }: {
		opened?: ReadonlySet<string>; reveal?: ReadonlyMap<string, number>; active?: ActiveOrder; sort?: 'time' | 'name';
	} = {},
): { attention: ChatRow[]; pinned: Array<SideRow | SideReveal>; topics: Array<SideRow | SideReveal>; recent: ChatRow[]; recentHidden: Conversation[] } {
	const live = liveIn(shelf);
	const attention = Array.from(active.keys(), (id) => {
		const chat = shelf.chats.get(id)!;
		return chatRow(shelf, chat, pathOf(shelf, chat));
	});
	const listed = new Set(attention.map((row) => row.chat.id));
	// A stream should not reorder the folder tree either. Calculate each folder's time once per list.
	const times = new Map<string, number>();
	const lastIn = (row: FolderRow): number => {
		if (!times.has(row.key)) {
			const latest = row.inside.reduce((at, chat) => Math.max(at, active.get(chat.id)?.since ?? spokenAt(chat)), 0);
			times.set(row.key, latest || row.folder.created || 0);
		}
		return times.get(row.key)!;
	};
	const orderFolders = (a: FolderRow, b: FolderRow) =>
		(sort === 'time' ? lastIn(b) - lastIn(a) : 0) || byName(a.folder.name, b.folder.name) || a.folder.id.localeCompare(b.folder.id);
	const orderChats = (a: Conversation, b: Conversation) => (sort === 'name' ? byName(a.title || '', b.title || '') : 0) || newestFirst(a, b);
	const pinnedFolders = shelf.folders
		.filter((folder) => folder.pinned && !archivedWithin(shelf.byId, folder.id))
		.map((folder) => folderRow(shelf, folder, { path: folderPath(shelf.folders, folder.parent) }))
		.sort(orderFolders);
	const pinnedChats = shelf.roots.filter((chat) => live(chat) && shelf.placed(chat.id).pinned && !listed.has(chat.id)).sort(orderChats).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat)));
	for (const row of pinnedChats) listed.add(row.chat.id);
	const pinned: Array<SideRow | SideReveal> = [];
	const topics: Array<SideRow | SideReveal> = [];
	const seen = new Set<string>();
	const subfolders = (id: string | null) => (shelf.subfolders.get(id) ?? []).filter((folder) => !folder.archived && !folder.pinned);
	const children = (id: string | null) => subfolders(id).map((folder) => folderRow(shelf, folder)).sort(orderFolders);
	const visit = (out: Array<SideRow | SideReveal>, row: FolderRow, depth: number) => {
		if (seen.has(row.folder.id) || depth > DEPTH_MAX + 1) return;
		seen.add(row.folder.id);
		const id = row.folder.id;
		const available = (chat: Conversation) => !shelf.placed(chat.id).archived && !listed.has(chat.id);
		const own = shelf.inFolder.get(id) ?? [];
		const kids = subfolders(id).length > 0 || own.some(available);
		const open = kids && opened.has(id);
		out.push({ ...row, depth, open, kids });
		if (!open) return;
		for (const folder of children(id)) visit(out, folder, depth + 1);
		const chats = own.filter(available).sort(orderChats);
		const shown = reveal.get(id) ?? FOLDER_REVEAL;
		for (const chat of chats.slice(0, shown)) out.push({ ...chatRow(shelf, chat), depth: depth + 1 });
		if (chats.length > shown) out.push({ kind: 'reveal', key: `reveal:${id}`, depth: depth + 1, folder: id, hidden: chats.slice(shown) });
		for (const chat of chats) listed.add(chat.id);
	};
	for (const row of pinnedFolders) visit(pinned, row, 0);
	pinned.push(...pinnedChats.map((row) => ({ ...row, depth: 0 })));
	for (const row of children(null)) visit(topics, row, 0);
	const left = shelf.roots.filter((chat) => live(chat) && !listed.has(chat.id));
	const count = reveal.get('recent') ?? recent;
	const latest = left.slice(0, count).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat)));
	return { attention, pinned, topics, recent: latest, recentHidden: left.slice(count) };
}

/** How many conversations are listed (the 子 AI's not, those archived not). */
export function countLive(shelf: Shelf): number {
	return shelf.roots.filter(liveIn(shelf)).length;
}

/** The path to a place, from the top: each crumb with its folder's name (null: the top's or a list's, named by the caller). */
export function crumbsOf(shelf: Shelf, place: Place): Array<{ place: Place; name: string | null }> {
	const top = { place: ROOT_PLACE, name: null };
	if (place.kind === 'root') return [top];
	if (place.kind !== 'folder') return [top, { place, name: null }];
	return [top, ...chainUp(shelf.byId, place.id).map((folder) => ({ place: { kind: 'folder', id: folder.id } as Place, name: folder.name }))];
}

/** The place above (null: at the top). */
export function parentOf(shelf: Shelf, place: Place): Place | null {
	if (place.kind === 'root') return null;
	if (place.kind !== 'folder') return ROOT_PLACE;
	const folder = shelf.byId.get(place.id);
	if (folder?.parent && folder.parent !== folder.id && shelf.byId.has(folder.parent)) return { kind: 'folder', id: folder.parent };
	return folder?.archived ? { kind: 'archived' } : ROOT_PLACE;
}

/** A place there still is (a folder gone: the top). */
export function placeThere(shelf: Shelf, place: Place): Place {
	return place.kind === 'folder' && !shelf.byId.has(place.id) ? ROOT_PLACE : place;
}

/**
 * Where a conversation lives: its folder (an archived one's too); 已归档 when it is archived by itself; the top when
 * it is in no folder. A 子 AI's: where the conversation it was delegated from lives. Null: not listed.
 */
export function homeOf(shelf: Shelf, id: string): Place | null {
	let chat = shelf.chats.get(id);
	for (let hops = 0; chat?.delegatedFrom?.conversationId && hops < 4; hops += 1) {
		const parent = shelf.chats.get(chat.delegatedFrom.conversationId);
		if (!parent || parent === chat) break;
		chat = parent;
	}
	if (!chat) return null;
	const folder = folderOf(shelf.byId, shelf.placed(chat.id));
	if (folder && archivedWithin(shelf.byId, folder)) return { kind: 'folder', id: folder };
	if (shelf.placed(chat.id).archived) return { kind: 'archived' };
	return folder ? { kind: 'folder', id: folder } : ROOT_PLACE;
}

/** The row a conversation is shown by in `rows` (-1: none): its own, or (a 子 AI's) the one it was delegated from. */
export function rowShowing(shelf: Shelf, rows: ReadonlyArray<{ kind: string; chat?: Conversation }>, id: string, hops = 0): number {
	const at = rows.findIndex((row) => row.kind === 'chat' && row.chat?.id === id);
	if (at >= 0 || hops > 4) return at;
	const parent = shelf.chats.get(id)?.delegatedFrom?.conversationId;
	return parent && parent !== id ? rowShowing(shelf, rows, parent, hops + 1) : -1;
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
	const paths = new Map(folders.map(({ id }) => [id, chainUp(byId, id).map((folder) => folder.name).join(' / ')]));
	const found = chats
		.map((chat) => {
			const placed = library?.chats[chat.id];
			const folder = folderOf(byId, placed);
			const path = folder ? paths.get(folder) ?? '' : '';
			return { chat, path, archived: Boolean(placed?.archived) || archivedWithin(byId, folder), score: fuzzyScoreWithHint(query, chat.title ?? '', path) };
		})
		.filter((each) => each.score !== null)
		.sort((a, b) => Number(a.archived) - Number(b.archived) || b.score! - a.score! || newestFirst(a.chat, b.chat))
		.map(({ score: _score, ...each }) => each);
	return {
		folders: folders
			.filter((folder) => !archivedWithin(byId, folder.id))
			.map((folder) => {
				const path = paths.get(folder.id)!;
				return { folder, path, score: fuzzyScore(query, path) };
			})
			.filter((each) => each.score !== null)
			.sort((a, b) => b.score! - a.score! || a.path.localeCompare(b.path))
			.map(({ score: _score, ...each }) => each),
		chats: found,
	};
}

/** Status and text narrow each other. A delegated request leads straight to the conversation waiting for an answer. */
export function sidebarMatches(shelf: Shelf, library: ChatLibraryShown | null, query: string, status: ChatStatus, statusOf: (chat: Conversation) => ChatStatus): ReturnType<typeof filterShelf> | null {
	if (!status && !query) return null;
	const chats = [...shelf.chats.values()].filter((chat) => !status || statusOf(chat) === status);
	if (query) {
		const found = filterShelf(chats, library, query);
		return status ? { folders: [], chats: found.chats } : found;
	}
	return { folders: [], chats: chats.sort(newestFirst).map((chat) => chatRow(shelf, chat, pathOf(shelf, chat))) };
}

/** What the filter found, as rows: the folders (the path above each beside it), then the conversations with theirs. */
export function foundRows(shelf: Shelf, found: ReturnType<typeof filterShelf>): Row[] {
	return [
		...found.folders.map(({ folder }) => folderRow(shelf, folder, { path: folderPath(shelf.folders, folder.parent) })),
		...found.chats.map(({ chat, path, archived }): Row => ({ kind: 'chat', key: chatKey(chat.id), chat, path, archived })),
	];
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
		// Keep Latin paths before Chinese paths on every system, including a Chinese Windows desktop.
		.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }) || a.id.localeCompare(b.id));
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

/** What a drop does: conversations placed, folders changed. */
export type DropPlan = { chats: { ids: string[]; change: PlaceChange } | null; folders: Array<{ id: string; change: FolderChange }> };

/**
 * What dropping conversations and folders onto a place (a folder's row, a crumb of the path, 已归档) does, or null when
 * it makes no sense: a folder takes conversations and folders (no folder into itself or one inside it, none deeper
 * than DEPTH_MAX; an archived one takes nothing); the top takes both out of their folder; 已归档 archives them; 最近 and
 * 要你处理 take nothing. What is archived and moved is archived no longer (seen to go there); what is pinned stays
 * pinned (shown in its folder too). What is there already is left alone; nothing to do at all is no drop either.
 */
export function dropPlan(library: ChatLibraryShown | null, dragged: { chats: string[]; folders: string[] }, target: Place): DropPlan | null {
	const folders = library?.folders ?? [];
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const { chats: chatIds, folders: folderIds } = dragged;
	if (!chatIds.length && !folderIds.length) return null;
	const placed = (id: string): ChatPlaced => library?.chats[id] ?? {};
	const parentThere = (id: string) => {
		const parent = byId.get(id)?.parent;
		return parent && parent !== id && byId.has(parent) ? parent : null;
	};

	let chatChange: PlaceChange;
	let chatMoves: (id: string) => boolean;
	let folderChange: FolderChange;
	let folderMoves: (id: string) => boolean;
	if (target.kind === 'folder') {
		const into = target.id;
		if (!byId.has(into) || archivedWithin(byId, into)) return null;
		chatChange = { folder: into, archived: false };
		chatMoves = (id) => folderOf(byId, placed(id)) !== into || Boolean(placed(id).archived);
		folderChange = { parent: into, archived: false };
		for (const id of folderIds) {
			if (id === into || chainUp(byId, into).some((each) => each.id === id)) return null;
			if (folderDepth(folders, into) + folderHeight(folders, id) > DEPTH_MAX) return null;
		}
		folderMoves = (id) => parentThere(id) !== into || Boolean(byId.get(id)?.archived);
	} else if (target.kind === 'root') {
		chatChange = { folder: null, archived: false };
		chatMoves = (id) => Boolean(folderOf(byId, placed(id)) || placed(id).archived);
		folderChange = { parent: null, archived: false };
		folderMoves = (id) => Boolean(parentThere(id) || byId.get(id)?.archived);
	} else if (target.kind === 'archived') {
		chatChange = { archived: true };
		chatMoves = (id) => !placed(id).archived;
		folderChange = { archived: true };
		folderMoves = (id) => !byId.get(id)?.archived;
	} else return null;

	const ids = chatIds.filter(chatMoves);
	const moved = folderIds.filter(folderMoves);
	if (!ids.length && !moved.length) return null;
	return { chats: ids.length ? { ids, change: chatChange } : null, folders: moved.map((id) => ({ id, change: folderChange })) };
}

/** Where each row begins, and (last) where the last ends: from each row's height. */
export function offsetsOf(heights: number[]): number[] {
	const offsets = [0];
	for (const height of heights) offsets.push(offsets.at(-1)! + height);
	return offsets;
}

/**
 * The rows to draw of a long level (the others stand in as space): those between `top` and `top + height` (px, from the
 * level's top), `overscan` more on each side. `offsets` as offsetsOf gives them. [first, after the last).
 */
export function windowOf(offsets: number[], top: number, height: number, overscan = 12): [number, number] {
	const count = offsets.length - 1;
	if (count <= 0) return [0, 0];
	/** The first row ending after `y`. */
	const rowAt = (y: number) => {
		let low = 0;
		let high = count - 1;
		while (low < high) {
			const mid = (low + high) >> 1;
			if (offsets[mid + 1]! <= y) low = mid + 1;
			else high = mid;
		}
		return low;
	};
	const first = rowAt(Math.max(0, top));
	const last = rowAt(Math.max(0, top + height));
	return [Math.max(0, first - overscan), Math.min(count, last + 1 + overscan)];
}

/** Whether a folder is archived, by itself or with one it is in (it takes nothing new then). */
export function archivedFolder(shelf: Shelf, id: string): boolean {
	return archivedWithin(shelf.byId, id);
}

/**
 * The tiles to draw of a long grid (对话管理's icons): those of the rows of tiles between `top` and `top + height` (px),
 * `overscan` rows more on each side. [first, after the last), as indices of the tiles.
 */
export function gridWindow(count: number, columns: number, rowHeight: number, top: number, height: number, overscan = 2): [number, number] {
	const across = Math.max(1, columns);
	const rows = Math.ceil(count / across);
	const first = Math.max(0, Math.floor(Math.max(0, top) / rowHeight) - overscan);
	const last = Math.min(rows, Math.ceil((Math.max(0, top) + height) / rowHeight) + overscan);
	return [Math.min(count, first * across), Math.min(count, last * across)];
}

/** ⇧-click: those from `anchor` to `to` as listed (both in; just `to` when the anchor is not listed). */
export function rangeOf(keys: readonly string[], anchor: string | null, to: string): string[] {
	const from = anchor ? keys.indexOf(anchor) : -1;
	const at = keys.indexOf(to);
	if (at < 0) return [];
	if (from < 0) return [to];
	return keys.slice(Math.min(from, at), Math.max(from, at) + 1);
}

/** A rectangle (px, in a list's own coordinates: from its content's top left, scrolled or not). */
export type Box = { left: number; top: number; right: number; bottom: number };

/** The rectangle between two corners (a lasso: where it was pressed, where the pointer is). */
export function boxBetween(a: { x: number; y: number }, b: { x: number; y: number }): Box {
	return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

/**
 * The rows of a list a lasso touches, worked out from where they are (each `rowHeight` tall, the first at `top`), not
 * from what is drawn: those scrolled out of sight are in too. Only how high counts (a row is as wide as the list, as
 * in Finder's list). [first, after the last); [0, 0] for none.
 */
export function listHits(count: number, rowHeight: number, top: number, box: Box): [number, number] {
	if (count <= 0 || rowHeight <= 0 || box.bottom < top || box.top >= top + count * rowHeight) return [0, 0];
	const first = Math.max(0, Math.floor((box.top - top) / rowHeight));
	const last = Math.min(count, Math.floor((box.bottom - top) / rowHeight) + 1);
	return first < last ? [first, last] : [0, 0];
}

/**
 * The tiles of a grid a lasso touches (对话管理's icons): `columns` across, each in a cell of `cell` (the first at
 * `origin`), the tile itself `inset` in from its cell's sides, so that the gaps between tiles touch none. From where
 * they are, not from what is drawn (those scrolled out of sight too). Their indices, in order.
 */
export function gridHits(count: number, columns: number, cell: { width: number; height: number }, inset: number, origin: { left: number; top: number }, box: Box): number[] {
	const across = Math.max(1, columns);
	const rows = Math.ceil(count / across);
	if (count <= 0 || cell.width <= 0 || cell.height <= 0) return [];
	const rowFrom = Math.max(0, Math.floor((box.top - origin.top) / cell.height));
	const rowTo = Math.min(rows - 1, Math.floor((box.bottom - origin.top) / cell.height));
	const colFrom = Math.max(0, Math.floor((box.left - origin.left) / cell.width));
	const colTo = Math.min(across - 1, Math.floor((box.right - origin.left) / cell.width));
	const hits: number[] = [];
	for (let row = rowFrom; row <= rowTo; row += 1) {
		const top = origin.top + row * cell.height + inset;
		const bottom = origin.top + (row + 1) * cell.height - inset;
		if (box.bottom < top || box.top > bottom) continue;
		for (let col = colFrom; col <= colTo; col += 1) {
			const index = row * across + col;
			if (index >= count) break;
			const left = origin.left + col * cell.width + inset;
			const right = origin.left + (col + 1) * cell.width - inset;
			if (box.right < left || box.left > right) continue;
			hits.push(index);
		}
	}
	return hits;
}

/**
 * What is chosen once a lasso touches `hits` (keys), as in Finder: only those (`replace`); those added to what was
 * chosen before it (`add`, ⇧); or those it touches turned over, chosen ones let go of (`toggle`, ⌘). In the list's order.
 */
export function lassoChoose(keys: readonly string[], before: readonly string[], hits: Iterable<string>, how: 'replace' | 'add' | 'toggle'): string[] {
	const hit = new Set(hits);
	const was = new Set(before);
	return keys.filter((key) => (how === 'replace' ? hit.has(key) : how === 'add' ? was.has(key) || hit.has(key) : was.has(key) !== hit.has(key)));
}

/**
 * How far a list scrolls itself (px, each frame) while a lasso is drawn with the pointer at `y` near its top or bottom
 * (`top`, `bottom`): nothing farther in than `edge`; faster the nearer the edge, fastest past it (at most `most`).
 */
export function edgeScroll(y: number, top: number, bottom: number, edge = 28, most = 24): number {
	const speed = (depth: number) => Math.max(1, Math.round(most * Math.min(1, depth / edge)));
	if (y < top + edge) return -speed(top + edge - y);
	if (y > bottom - edge) return speed(y - (bottom - edge));
	return 0;
}
