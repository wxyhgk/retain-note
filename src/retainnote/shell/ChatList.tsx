import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { dragAndDropFeature, hotkeysCoreFeature, renamingFeature, selectionFeature, syncDataLoaderFeature, type ItemInstance } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { Archive, ArchiveRestore, ChevronRight, CornerDownRight, Ellipsis, Folder, FolderInput, FolderOpen, FolderPlus, PencilLine, Pin, PinOff, Plus, Search, Trash2, Undo2, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { arriveNew } from '@retainnote/ui/arrive';
import type { ChatLibraryShown } from '../api/library';
import { acceptSuggestion, dismissSuggestion } from '../api/chat-tidy';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { keep, kept } from '../common/kept';
import { AgentLogo } from '../ai/logos/AgentLogo';
import { ChatFolderPicker } from './ChatFolderPicker';
import { DEPTH_MAX, ROOT, chatKey, dropPlan, filterShelf, folderDepth, folderKey, folds, foundTree, newFolderKey, partKey, shelfTree, shelve, type FolderNode, type PartId, type ShelfItem, type ShelfTree } from './chat-shelf';
import { useActions } from './shell-state';
import { chatStatus, folderDot, type ChatStatus, type FolderDot } from './chat-status';
import { onSeen, seenAt } from './chat-seen';
import { hasDraft, onDrafts } from '../common/chat-drafts';

/** What a conversation's line says of where it is (chat-status.ts), in words. */
const STATUS_WORDS: Record<Exclude<ChatStatus, null>, () => string> = {
	approval: () => t('等你批准'),
	input: () => t('等你回答'),
	working: () => t('在做'),
	failed: () => t('失败'),
	unseen: () => t('做完了没看'),
};
const DOT_WORDS: Record<Exclude<FolderDot, null>, () => string> = {
	attention: () => t('里面有对话在等你'),
	failed: () => t('里面有对话失败了'),
	unseen: () => t('里面有对话做完了没看'),
	working: () => t('里面有对话在进行'),
};

/** The conversations in a folder, all the way down. */
function chatsIn(node: FolderNode): Conversation[] {
	return [...node.chats, ...node.folders.flatMap(chatsIn)];
}

/** MIME type of conversations dragged out of the list (into the AI panel's input: given with what is said). */
export const CHATS_DRAGGED = 'application/x-retainnote-chats';

/** When a conversation was last spoken in: the time today, else the day. */
export function when(iso: string | undefined, now = new Date()): string {
	const date = new Date(iso ?? '');
	if (Number.isNaN(date.getTime())) return '';
	const pad = (value: number) => String(value).padStart(2, '0');
	if (date.toDateString() === now.toDateString()) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * What is unfolded, kept: the lines the author folded or unfolded, by their key in the tree (chat-shelf.ts); the rest
 * as they start: the parts open (but 已归档), folders, 更早 and 其他文件夹 folded. Before 2026-11-23 kept as two
 * (folders open, parts folded): read once from those.
 */
const UNFOLDED_KEY = 'retainnote.chats.unfolded';
const OPEN_KEY = 'retainnote.chats.open';
const SECTIONS_KEY = 'retainnote.chats.sections';
type Unfolded = Record<string, boolean>;
const isFlags = (value: unknown) => typeof value === 'object' && !Array.isArray(value);
const startsOpen = (key: string) => key.startsWith('part:') && key !== partKey('archived');
const isOpen = (unfolded: Unfolded, key: string) => unfolded[key] ?? startsOpen(key);
const PARTS: PartId[] = ['pinned', 'folders', 'loose', 'archived'];

function readUnfolded(): Unfolded {
	const now = kept<Unfolded | null>(UNFOLDED_KEY, null, isFlags);
	if (now) return now;
	const was: Unfolded = {};
	for (const [id, open] of Object.entries(kept<Record<string, boolean>>(OPEN_KEY, {}, isFlags))) if (open) was[folderKey(id)] = true;
	for (const [part, folded] of Object.entries(kept<Record<string, boolean>>(SECTIONS_KEY, {}, isFlags))) {
		if (part === 'quiet') was.quiet = !folded;
		else if ((PARTS as string[]).includes(part) && !folded !== startsOpen(partKey(part as PartId))) was[partKey(part as PartId)] = !folded;
	}
	return was;
}

/**
 * The 子 AI's conversations (tasks delegated from another: `delegatedFrom`) are not listed on their own: each under the
 * conversation it was delegated from, folded (the author's: 2026-12-01), as codeg's sidebar nests a child session
 * under its parent (Apache-2.0). Unfolded ones kept by the parent's id.
 */
const TEAMS_KEY = 'retainnote.chats.teams';

/** The conversations listed, and those under another (their parent's id → them), the parent listed. */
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

/** How far in each folder's lines are: as the page tree's and the files' (16px a level). */
const STEP = 16;
/** A line, as the left column's other rows (SidebarButtons.tsx ROW): 32px, 6px round, hovered and chosen alike. */
const ROW = 'group/row relative flex h-8 w-full cursor-default items-center gap-2 rounded-sm pr-2 text-left text-(length:--retainnote-fs-body) text-foreground outline-none select-none hover:bg-(--retainnote-hover) focus-visible:bg-(--retainnote-hover) focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]';
/** The place a drag would go: lit, and (fainter) what is in it. */
const LIT = 'bg-accent shadow-[inset_0_0_0_1.5px_rgb(var(--gray-dark))] hover:bg-accent';
const WITHIN = 'bg-(--retainnote-hover)';
/** Chosen with others (⌘-click, ⇧-click): the strongest of the fills, as the page tree's. */
const CHOSEN = 'is-chosen bg-(--retainnote-pressed) hover:bg-(--retainnote-pressed)';

/** What a line is called (read aloud; the drag's label). */
function nameOf(item: ShelfItem): string {
	switch (item.kind) {
		case 'part':
			return { pinned: t('置顶'), folders: t('文件夹'), loose: t('未归类'), archived: t('已归档') }[item.part!];
		case 'folder':
			return item.node.folder.name;
		case 'chat':
			return item.chat.title || t('新对话');
		case 'earlier':
			return t('更早（{count}）', { count: item.count });
		case 'quiet':
			return t('其他文件夹（{count}）', { count: item.count });
		case 'empty':
			return t('空的：把对话拖进来');
		case 'add-folder':
			return t('新建文件夹，把对话分组');
		case 'found-folder':
			return item.path;
		default:
			return '';
	}
}

/** A line the tree no longer has (asked for once, as the list changes): shown as nothing. */
const gone = (key: string): ShelfItem => ({ key, kind: 'empty', part: null, in: null });

/** How many folders a line is in (in the list: 更早, 其他文件夹 and the parts not counted). */
function depthIn(tree: ShelfTree, key: string): number {
	let depth = 0;
	for (let at = tree.parents.get(key); at && at !== ROOT; at = tree.parents.get(at)) if (at.startsWith('folder:')) depth += 1;
	return depth;
}

/**
 * The conversations of AI 问答 (chat-list.ts reads them and their folders), as chat-shelf.ts arranges them, drawn as one
 * tree by Headless Tree (its lines, focus, selection, keys, dragging, renaming): 置顶, 文件夹, 未归类, 已归档, each
 * conversation once. A click shows one in the middle; ⌘-click and ⇧-click choose several (↑↓ ←→ Enter, Escape lets go).
 * Dragged onto a folder (or a part) they go there, folders too; their menus move, pin, archive, rename and delete them;
 * names are typed in place. The words typed at the top find conversations and folders, the list flat meanwhile.
 */
export function ChatList({ chats, chosen: shown, library }: { chats: Conversation[] | null; chosen: string | null; library: ChatLibraryShown | null }) {
	const act = useActions();
	const [query, setQuery] = useState('');
	const [unfolded, setUnfolded] = useState<Unfolded>(readUnfolded);
	const [selected, setSelected] = useState<string[]>([]);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [naming, setNaming] = useState<{ parent: string | null } | null>(null);
	const [dragging, setDragging] = useState(false);
	const [picker, setPicker] = useState<{ ids: string[]; at: { x: number; y: number } } | null>(null);
	/** A line to bring into sight (those it is in unfolded); `focus`: and focused (a folder found by the filter). */
	const [reveal, setReveal] = useState<{ key: string; focus: boolean } | null>(null);
	/** Those chosen before a drag (the line dragged is chosen while it lasts): chosen again when it is given up. */
	const beforeDrag = useRef<string[] | null>(null);

	// When each was last looked at, and which have words not sent: their lines drawn again as these change.
	const [marks, setMarks] = useState(0);
	useEffect(() => {
		const again = () => setMarks((count) => count + 1);
		const unseen = onSeen(again);
		const undrafted = onDrafts(again);
		return () => {
			unseen();
			undrafted();
		};
	}, []);
	/** Where `chat` is (the one shown is never 做完了没看: it is being looked at). */
	const statusOf = (chat: Conversation): ChatStatus => {
		const status = chatStatus(chat, seenAt(chat.id));
		return chat.id === shown && status === 'unseen' ? null : status;
	};
	void marks;
	const now = useMemo(() => Date.now(), [chats, library]);
	// The 子 AI's conversations under the one each was delegated from (found by the filter as any other).
	const nested = useMemo(() => nestDelegated(chats ?? []), [chats]);
	const [teamsOpen, setTeamsOpen] = useState<Record<string, boolean>>(() => kept<Record<string, boolean>>(TEAMS_KEY, {}, isFlags));
	const shownParent = (chats ?? []).find((chat) => chat.id === shown)?.delegatedFrom?.conversationId ?? null;
	const teamOpen = (id: string) => teamsOpen[id] ?? id === shownParent;
	function toggleTeam(id: string): void {
		setTeamsOpen((was) => {
			const next = { ...was, [id]: !teamOpen(id) };
			keep(TEAMS_KEY, next);
			return next;
		});
	}
	const shelf = useMemo(() => shelve(nested.roots, library, now), [nested, library, now]);
	const filtering = query.trim().length > 0;
	const found = useMemo(() => (filtering ? filterShelf(chats ?? [], library, query) : null), [chats, library, query, filtering]);
	const data = useMemo(() => (found ? foundTree(found) : shelfTree(shelf, { now, naming, dragging })), [found, shelf, now, naming, dragging]);
	const current = useRef(data);
	current.current = data;
	const expandedItems = useMemo(() => [...data.items.values()].filter((item) => item.kind !== 'root' && folds(item) && isOpen(unfolded, item.key)).map((item) => item.key), [data, unfolded]);
	const itemOf = (instance: ItemInstance<ShelfItem>) => instance.getItemData();

	function unfold(keys: string[], open = true): void {
		setUnfolded((was) => {
			const next = { ...was };
			for (const key of keys) {
				if (open === startsOpen(key)) delete next[key];
				else next[key] = open;
			}
			keep(UNFOLDED_KEY, next);
			return next;
		});
	}

	const tree = useTree<ShelfItem>({
		rootItemId: ROOT,
		getItemName: (item) => nameOf(item.getItemData()),
		isItemFolder: (item) => folds(item.getItemData()),
		dataLoader: { getItem: (key) => current.current.items.get(key) ?? gone(key), getChildren: (key) => current.current.children.get(key) ?? [] },
		state: { expandedItems, selectedItems: selected, renamingItem: renaming },
		setExpandedItems: (next) => {
			const open = new Set(typeof next === 'function' ? next(expandedItems) : next);
			const changed = [...current.current.items.values()].filter((item) => item.kind !== 'root' && folds(item) && open.has(item.key) !== isOpen(unfolded, item.key));
			unfold(changed.filter((item) => open.has(item.key)).map((item) => item.key), true);
			unfold(changed.filter((item) => !open.has(item.key)).map((item) => item.key), false);
		},
		// Only conversations are chosen (what their menu and a drag act on); a range across folders takes the conversations in it.
		setSelectedItems: (next) => setSelected((was) => (typeof next === 'function' ? next(was) : next).filter((key) => key.startsWith('chat:'))),
		setRenamingItem: (next) => {
			const key = (typeof next === 'function' ? next(renaming) : next) ?? null;
			setRenaming(key);
			if (!key) setNaming(null);
		},
		canReorder: false,
		openOnDropDelay: 700,
		canDrag: (items) => !renaming && items.every((item) => ['chat', 'folder'].includes(itemOf(item).kind)),
		canDrop: (items, target) => Boolean(dropPlan(library, items.map(itemOf), itemOf(target.item))),
		onDrop: (items, target) => dropped(items.map(itemOf), itemOf(target.item)),
		createForeignDragObject: (items) => ({ format: 'text/plain', data: items.map((item) => item.getItemName()).join('\n'), effectAllowed: 'move' }),
		setDragImage: (items) => ({ imgElement: dragLabel(items.length > 1 ? t('{count} 个对话', { count: items.length }) : items[0]!.getItemName()), xOffset: -10, yOffset: -8 }),
		canRename: (item) => ['chat', 'folder', 'new-folder'].includes(itemOf(item).kind),
		onRename: (item, value) => renamed(itemOf(item), value),
		// Typing a name: its own keys (Enter keeps it, Escape gives it up; not while choosing characters).
		ignoreHotkeysOnInputs: true,
		hotkeys: {
			customOpen: { hotkey: 'Enter', handler: (_event, tree) => activate(tree.getFocusedItem()) },
			customLetGo: { hotkey: 'Escape', isEnabled: () => selected.length > 0, handler: () => setSelected([]) },
		},
		indent: STEP,
		features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature, dragAndDropFeature, renamingFeature],
	});
	// The lines read anew from what is arranged now (chat-shelf.ts), when it changes.
	const built = useRef<ShelfTree | null>(null);
	if (built.current !== data) {
		built.current = data;
		tree.scheduleRebuildTree();
	}

	// Those chosen that are gone from the list let go of.
	useEffect(() => {
		if (selected.some((key) => !data.items.has(key))) setSelected(selected.filter((key) => data.items.has(key)));
	}, [data]);

	// The conversation shown: brought into sight (the folders it is in unfolded: one begun in a folder, one opened from ⌘K).
	useEffect(() => {
		if (shown) setReveal({ key: chatKey(shown), focus: false });
	}, [shown]);
	useEffect(() => {
		if (!reveal || !data.items.has(reveal.key)) return;
		const above: string[] = [];
		for (let at = data.parents.get(reveal.key); at && at !== ROOT; at = data.parents.get(at)) above.push(at);
		const shut = above.filter((key) => !expandedItems.includes(key));
		if (shut.length) return unfold(shut);
		const instance = tree.getItemInstance(reveal.key);
		const element = instance.getElement();
		if (!element) return;
		element.scrollIntoView({ block: 'nearest' });
		if (reveal.focus) {
			instance.setFocused();
			tree.updateDomFocus();
		}
		setReveal(null);
	}, [reveal, data, expandedItems]);

	// A new folder's line: its name typed in place.
	useEffect(() => {
		if (!naming) return;
		const key = newFolderKey(naming.parent);
		// Where it was to go is no longer listed (the folder gone, the list filtered): given up.
		if (!data.items.has(key)) return void (naming.parent && !data.items.has(folderKey(naming.parent)) && setNaming(null));
		if (renaming !== key) tree.getItemInstance(key).startRenaming();
	}, [naming, data]);

	// A drag over or given up (dropped outside, Escape): the list as it was.
	useEffect(() => {
		const over = () => {
			setDragging(false);
			if (beforeDrag.current) setSelected(beforeDrag.current);
			beforeDrag.current = null;
		};
		window.addEventListener('dragend', over);
		return () => window.removeEventListener('dragend', over);
	}, []);

	const placedOf = (id: string) => library?.chats[id];

	function startNaming(parent: string | null): void {
		unfold([parent ? folderKey(parent) : partKey('folders')]);
		setNaming({ parent });
	}

	/** Enter, or a click: a conversation shown; a part, folder, 更早 folded or unfolded; a folder found shown in place. */
	function activate(instance: ItemInstance<ShelfItem>): void {
		const item = itemOf(instance);
		if (item.kind === 'chat') {
			setSelected([]);
			act.openChat(item.chat.id);
		} else if (folds(item)) {
			if (instance.isExpanded()) instance.collapse();
			else instance.expand();
		} else if (item.kind === 'add-folder') startNaming(null);
		else if (item.kind === 'found-folder') {
			setQuery('');
			setReveal({ key: folderKey(item.folder.id), focus: true });
		}
	}

	function renamed(item: ShelfItem, typed: string): void {
		const name = typed.trim();
		if (!name) return;
		if (item.kind === 'chat') act.renameChat(item.chat, name);
		else if (item.kind === 'folder' && name !== item.node.folder.name) void act.changeChatFolder(item.node.folder.id, { name });
		else if (item.kind === 'new-folder') {
			const { parent } = item;
			void act.addChatFolder(name, parent).then((made) => made && setReveal({ key: folderKey(made.id), focus: false }));
		}
	}

	function dropped(items: ShelfItem[], target: ShelfItem): void {
		const plan = dropPlan(library, items, target);
		setDragging(false);
		beforeDrag.current = [];
		setSelected([]);
		if (!plan) return;
		if (plan.into) unfold([folderKey(plan.into)]);
		if (plan.chats) void act.placeChats(plan.chats.ids, plan.chats.change);
		for (const { id, change } of plan.folders) void act.changeChatFolder(id, change);
	}

	function chatMenu(chat: Conversation, instance: ItemInstance<ShelfItem>, at: { x: number; y: number } | HTMLElement): void {
		const point = at instanceof HTMLElement ? (() => {
			const box = at.getBoundingClientRect();
			return { x: box.left + 24, y: box.bottom };
		})() : at;
		const key = chatKey(chat.id);
		if (selected.includes(key) && selected.length > 1) {
			const ids = selected.map((each) => each.slice('chat:'.length));
			const count = ids.length;
			const allPinned = ids.every((id) => placedOf(id)?.pinned);
			const allArchived = ids.every((id) => placedOf(id)?.archived);
			showContextMenu([
				{ label: t('移到…（{count} 个）', { count }), icon: FolderInput, action: () => setPicker({ ids, at: point }) },
				{ label: allPinned ? t('取消置顶（{count} 个）', { count }) : t('置顶（{count} 个）', { count }), icon: allPinned ? PinOff : Pin, action: () => void act.placeChats(ids, { pinned: !allPinned }) },
				{ label: allArchived ? t('取消归档（{count} 个）', { count }) : t('归档（{count} 个）', { count }), icon: allArchived ? ArchiveRestore : Archive, action: () => void act.placeChats(ids, { archived: !allArchived }).then(() => setSelected([])) },
			], at);
			return;
		}
		const placed = placedOf(chat.id);
		const items: MenuItem[] = [
			{ label: t('移到…'), icon: FolderInput, action: () => setPicker({ ids: [chat.id], at: point }) },
			{ label: placed?.pinned ? t('取消置顶') : t('置顶'), icon: placed?.pinned ? PinOff : Pin, action: () => void act.placeChats([chat.id], { pinned: !placed?.pinned }) },
			{ label: placed?.archived ? t('取消归档') : t('归档'), icon: placed?.archived ? ArchiveRestore : Archive, action: () => void act.placeChats([chat.id], { archived: !placed?.archived }) },
			...(placed?.by === 'ai' && placed.was ? [{ label: t('撤销 AI 的归类'), icon: Undo2, action: () => void act.undoChatPlace(chat.id) }] : []),
			'separator',
			{ label: t('重命名'), icon: PencilLine, action: () => instance.startRenaming() },
			'separator',
			{ label: t('删除这个对话'), danger: true, icon: Trash2, action: () => act.deleteChat(chat) },
		];
		showContextMenu(items, at);
	}

	function folderMenu(node: FolderNode, instance: ItemInstance<ShelfItem>, at: { x: number; y: number } | HTMLElement): void {
		const { folder } = node;
		showContextMenu([
			{ label: t('新建对话'), icon: Plus, action: () => act.newChatIn(folder.id) },
			...(folderDepth(library?.folders ?? [], folder.id) < DEPTH_MAX ? [{ label: t('新建子文件夹'), icon: FolderPlus, action: () => startNaming(folder.id) }] : []),
			{ label: t('重命名'), icon: PencilLine, action: () => instance.startRenaming() },
			'separator',
			{ label: folder.pinned ? t('取消置顶') : t('置顶'), icon: folder.pinned ? PinOff : Pin, action: () => void act.changeChatFolder(folder.id, { pinned: !folder.pinned }) },
			{ label: folder.archived ? t('取消归档') : t('归档'), icon: folder.archived ? ArchiveRestore : Archive, action: () => void act.changeChatFolder(folder.id, { archived: !folder.archived }) },
			...(folder.parent ? [{ label: t('移到最上层'), icon: FolderInput, action: () => void act.changeChatFolder(folder.id, { parent: null }) }] : []),
			'separator',
			{ label: t('删除文件夹'), danger: true, icon: Trash2, action: () => void act.removeChatFolder(folder) },
		], at);
	}

	/**
	 * No place lit (over one that takes nothing, out of the list). Headless Tree keeps the last place otherwise, and
	 * takes it away 100 ms after any dragleave, which also comes as the pointer crosses into a line's own text: lit then
	 * unlit while still over it. So its dragleave is not used; the place is worked out anew from the next dragover.
	 */
	function unlight(): void {
		tree.getDataRef<{ lastDragCode?: string }>().current.lastDragCode = undefined;
		if (tree.getState().dnd?.dragTarget) tree.applySubStateUpdate('dnd', (state) => ({ ...state, dragTarget: undefined, draggingOverItem: undefined }));
	}

	const dnd = tree.getState().dnd;
	const target = dnd?.dragTarget?.item.getId() ?? null;
	const draggedKeys = new Set(dnd?.draggedItems?.map((item) => item.getId()) ?? []);

	/** One line of the tree, as Headless Tree gives it (its focus, keys, selection, drag), drawn for what it is. */
	function line(instance: ItemInstance<ShelfItem>) {
		const item = itemOf(instance);
		const key = item.key;
		const props = instance.getProps();
		const depth = depthIn(data, key);
		const lit = target === key;
		const within = Boolean(target && !lit && instance.isDescendentOf(target));
		const common = {
			...props,
			'data-key': key,
			'data-section': item.part ?? undefined,
			'data-in': item.in ?? undefined,
			onDragStart: (event: DragEvent) => {
				beforeDrag.current = selected;
				props.onDragStart?.(event);
				if (event.defaultPrevented) return;
				setDragging(true);
				// Conversations dragged: also what the AI panel's input takes (given with what is said, @ as if named).
				const dragged = item.kind === 'chat' ? (selected.includes(key) ? selected : [key]).filter((each) => each.startsWith('chat:')).map((each) => each.slice('chat:'.length)) : [];
				const titled = dragged.map((id) => ({ id, title: (chats ?? []).find((chat) => chat.id === id)?.title || t('新对话') }));
				if (titled.length) event.dataTransfer?.setData(CHATS_DRAGGED, JSON.stringify(titled));
			},
			onDragOver: (event: DragEvent) => {
				props.onDragOver?.(event);
				if (!event.defaultPrevented) unlight();
			},
			onDragLeave: undefined,
			// Focused otherwise than by a click or the arrows (Tab, from elsewhere): the tree's focus too, for its keys.
			onFocus: (event: FocusEvent) => {
				if (event.target === event.currentTarget && !instance.isFocused()) instance.setFocused();
			},
			onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
				if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
				event.preventDefault();
				if (item.kind === 'chat') chatMenu(item.chat, instance, event.currentTarget);
				else if (item.kind === 'folder') folderMenu(item.node, instance, event.currentTarget);
			},
		};
		const click = (event: MouseEvent) => {
			props.onClick?.(event);
			if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !folds(item)) activate(instance);
		};
		const lighting = cn(lit && LIT, within && WITHIN, draggedKeys.has(key) && 'opacity-50');

		if (item.kind === 'part') {
			const open = instance.isExpanded();
			const count = !open || item.part === 'loose' || item.part === 'archived' ? item.count : undefined;
			const label = nameOf(item);
			return (
				<div key={key} {...common} onClick={click} data-part={item.part} className={cn('chat-part group/part mt-1.5 flex h-7 flex-none items-center rounded-sm pr-1 pl-2 outline-none first:mt-0 focus-visible:bg-(--retainnote-hover)', lighting)}>
					<span className="chat-part-title flex h-full min-w-0 flex-1 items-center gap-1 text-left text-(length:--retainnote-fs-caption) font-medium text-muted-foreground group-hover/part:text-foreground">
						<span className="truncate">{count === undefined ? label : t('{title}（{count}）', { title: label, count })}</span>
						{/* Folded: the chevron always there, so a folded part never looks empty. */}
						<ChevronRight aria-hidden className={cn('size-3 flex-none opacity-0 transition-transform group-hover/part:opacity-100', open && 'rotate-90', !open && 'opacity-100')} />
					</span>
					{item.part === 'folders' && (
						<button
							type="button"
							tabIndex={-1}
							className="grid size-6 place-items-center rounded-xs text-muted-foreground opacity-0 group-hover/part:opacity-100 hover:bg-(--retainnote-pressed) hover:text-foreground focus-visible:opacity-100"
							title={t('新建文件夹')}
							aria-label={t('新建文件夹')}
							onClick={(event) => {
								event.stopPropagation();
								startNaming(null);
							}}
						>
							<Plus aria-hidden className="size-3.5" />
						</button>
					)}
				</div>
			);
		}

		if (item.kind === 'earlier' || item.kind === 'quiet') {
			const open = instance.isExpanded();
			return (
				<div key={key} {...common} onClick={click} className={cn(item.kind === 'earlier' ? 'chat-earlier' : 'chat-quiet', ROW, 'gap-1 text-(length:--retainnote-fs-ui) text-muted-foreground hover:text-foreground', lighting)} style={{ paddingLeft: 6 + depth * STEP }}>
					<ChevronRight aria-hidden className={cn('size-3.5 flex-none transition-transform', open && 'rotate-90')} />
					<span className="truncate">{nameOf(item)}</span>
				</div>
			);
		}

		if (item.kind === 'empty' || item.kind === 'add-folder') {
			return (
				<div key={key} {...common} onClick={click} className={cn(ROW, item.kind === 'empty' ? 'chat-folder-empty h-7 text-(length:--retainnote-fs-caption) text-muted-foreground/80 hover:bg-transparent' : 'chat-add-folder gap-2 text-(length:--retainnote-fs-ui) text-muted-foreground hover:text-foreground', lighting)} style={{ paddingLeft: 8 + depth * STEP }}>
					{item.kind === 'add-folder' && <FolderPlus aria-hidden className="size-4 flex-none" />}
					<span className="truncate">{nameOf(item)}</span>
				</div>
			);
		}

		if (item.kind === 'new-folder') {
			return (
				<div key={key} {...common} className={cn(ROW, 'gap-1.5 bg-(--retainnote-hover) pr-1.5 hover:bg-(--retainnote-hover)')} style={{ paddingLeft: 6 + depth * STEP + 18 }}>
					<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
					{instance.isRenaming() && <NameInput instance={instance} label={t('新文件夹的名字')} className="chat-folder-name" />}
				</div>
			);
		}

		if (item.kind === 'found-folder') {
			const parts = item.path.split(' / ');
			return (
				<div key={key} {...common} onClick={click} data-found-folder={item.folder.id} title={item.path} className={cn(ROW, 'gap-2 pl-2', lighting)}>
					<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
					<span className="min-w-0 flex-1 truncate">
						{parts.length > 1 && <span className="text-muted-foreground">{`${parts.slice(0, -1).join(' / ')} / `}</span>}
						{parts.at(-1)}
					</span>
				</div>
			);
		}

		if (item.kind === 'folder') {
			const { node } = item;
			const { folder } = node;
			const open = instance.isExpanded();
			const naming = instance.isRenaming();
			return (
				<div
					key={key}
					{...common}
					onClick={click}
					data-folder={folder.id}
					aria-label={node.count ? t('{name}（{count} 个对话）', { name: folder.name, count: node.count }) : folder.name}
					title={node.path}
					className={cn('chat-folder-row', ROW, 'gap-1', naming && 'bg-(--retainnote-hover)', lighting)}
					style={{ paddingLeft: 6 + depth * STEP }}
					onContextMenu={(event) => {
						event.preventDefault();
						folderMenu(node, instance, { x: event.clientX, y: event.clientY });
					}}
				>
					{/* The chevron always there: a folded folder never looks empty, its count beside it. */}
					<ChevronRight aria-hidden className={cn('size-3.5 flex-none text-muted-foreground transition-transform', open && 'rotate-90')} />
					{open ? <FolderOpen aria-hidden className="size-4 flex-none text-muted-foreground" /> : <Folder aria-hidden className="size-4 flex-none text-muted-foreground" />}
					{naming ? (
						<NameInput instance={instance} label={t('文件夹的名字')} className="chat-folder-name ml-0.5" />
					) : (
						<>
							<span className="chat-folder-title ml-1 min-w-0 flex-1 truncate">{folder.name}</span>
							<span className="flex flex-none items-center gap-1.5 group-hover/row:hidden">
								{(() => {
									// The most urgent of those in it (t3code's folder dot): waiting for the author, failed, done unseen, at work.
									const dot = folderDot(chatsIn(node).map(statusOf));
									if (!dot) return null;
									return <span aria-label={DOT_WORDS[dot]()} title={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-folder-dot size-1.5 flex-none rounded-full', dot === 'working' && 'chat-folder-busy bg-foreground/40', dot === 'attention' && 'size-2 bg-foreground', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />;
								})()}
								{node.count > 0 && <span className="chat-folder-count text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{node.count}</span>}
							</span>
							<span className="hidden flex-none items-center group-hover/row:flex">
								<button
									type="button"
									tabIndex={-1}
									className="grid size-5 place-items-center rounded-xs text-muted-foreground hover:bg-(--retainnote-pressed) hover:text-foreground"
									title={t('在这里新建对话')}
									aria-label={t('在「{name}」里新建对话', { name: folder.name })}
									onClick={(event) => {
										event.stopPropagation();
										unfold([folderKey(folder.id)]);
										act.newChatIn(folder.id);
									}}
								>
									<Plus aria-hidden className="size-3.5" />
								</button>
								<button
									type="button"
									tabIndex={-1}
									className="grid size-5 place-items-center rounded-xs text-muted-foreground hover:bg-(--retainnote-pressed) hover:text-foreground"
									title={t('更多操作')}
									aria-label={t('{name} 的更多操作', { name: folder.name })}
									onClick={(event) => {
										event.stopPropagation();
										folderMenu(node, instance, event.currentTarget);
									}}
								>
									<Ellipsis aria-hidden className="size-3.5" />
								</button>
							</span>
						</>
					)}
				</div>
			);
		}

		if (item.kind !== 'chat') return null;
		const { chat } = item;
		const placed = placedOf(chat.id);
		const byAi = placed?.by === 'ai' && Boolean(placed.was);
		const suggest = placed?.suggest && !placed.archived ? placed.suggest : null;
		const suggested = suggest ? (suggest.folder ? (library?.folders.find((folder) => folder.id === suggest.folder)?.name ?? null) : suggest.newFolder ? t('新文件夹「{name}」', { name: suggest.newFolder.name }) : null) : null;
		const path = item.archived && !item.part ? (item.path ? t('{path} · 已归档', { path: item.path }) : t('已归档')) : item.path;
		const chosen = selected.includes(chatKey(chat.id)) && (selected.length > 1 || chat.id !== shown);
		const naming = instance.isRenaming();
		const status = statusOf(chat);
		// 先问我: where the AI would put it, under it, quietly: 放进, or 不用 (not asked again).
		const answer = (event: MouseEvent, accept: boolean) => {
			event.stopPropagation();
			void (accept ? acceptSuggestion(chat.id) : dismissSuggestion(chat.id)).catch((error: unknown) => window.alert(error instanceof Error ? error.message : t('没能办到')));
		};
		return (
			<div
				key={key}
				{...common}
				onClick={click}
				onDoubleClick={(event) => !event.metaKey && !event.shiftKey && !event.ctrlKey && instance.startRenaming()}
				onContextMenu={(event) => {
					event.preventDefault();
					chatMenu(chat, instance, { x: event.clientX, y: event.clientY });
				}}
				data-chat={chat.id}
				title={[chat.title || t('新对话'), chat.agent.name, path && when(chat.updated)].filter(Boolean).join(' · ')}
				className={cn('chat-row flex flex-col rounded-sm outline-none focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]', chat.id === shown && 'active', chosen && CHOSEN, lighting)}
			>
				<div className={cn(ROW, 'focus-visible:shadow-none', chat.id === shown && 'bg-accent hover:bg-accent', (chosen || lit || within) && 'bg-transparent hover:bg-transparent')} style={{ paddingLeft: 8 + depth * STEP }}>
					{/* Which AI it is with (as Vibex's list shows it): small, grey as the words (ai-panel.css), its name on hover. */}
					<AgentLogo id={chat.agent.id} name={chat.agent.name} named className="chat-row-agent" />
					{naming ? (
						<NameInput instance={instance} label={t('对话的新名字')} className="chat-row-rename" />
					) : (
						<span className="chat-row-title min-w-0 flex-1 truncate">{chat.title || t('新对话')}</span>
					)}
					{/* The conversation words from the author's phone go to (server/notify/qq-link.mjs). */}
					{placed?.channel === 'qq' && !naming && (
						<span className="chat-row-qq flex-none rounded-xs border border-border px-1 text-(length:--retainnote-fs-caption) leading-4 font-medium text-muted-foreground" title={t('在手机 QQ 上和机器人说的话都发到这个对话')}>
							QQ
						</span>
					)}
					{byAi && !naming && (
						<span className="chat-row-ai flex-none rounded-xs bg-accent px-1 text-(length:--retainnote-fs-caption) leading-4 text-muted-foreground" title={t('AI 放到这里的。右键可以撤销')}>
							{t('AI 放的')}
						</span>
					)}
					{/* Words written to it, not sent (common/chat-drafts.ts). */}
					{!naming && chat.id !== shown && hasDraft(chat.id) && (
						<span className="chat-row-draft flex-none text-(length:--retainnote-fs-caption) text-muted-foreground" title={t('写了还没发的话')}>
							{t('草稿')}
						</span>
					)}
					{/* Where it is (chat-status.ts: waiting for the author, at work, failed, done unseen), or where it is kept (when out
					    of its folder: pinned, archived, found), or when. */}
					{naming ? null : status ? (
						<span data-status={status} className={cn('chat-row-status flex flex-none items-center gap-1 text-(length:--retainnote-fs-caption)', status === 'working' ? 'text-muted-foreground' : 'font-medium text-foreground', status === 'failed' && 'text-destructive')}>
							{status !== 'working' && <span aria-hidden className={cn('size-1.5 rounded-full bg-current', (status === 'approval' || status === 'input') && 'size-2')} />}
							{STATUS_WORDS[status]()}
						</span>
					) : path ? (
						<span className="chat-row-folder max-w-[45%] flex-none truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{path}</span>
					) : (
						<span className="chat-row-when flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{when(chat.updated)}</span>
					)}
				</div>
				{/* Its 子 AI (conversations delegated from it): folded under it, a line to unfold them. */}
				{!filtering && nested.under.has(chat.id) && (
					<TeamUnder parent={chat} chats={nested.under.get(chat.id)!} open={teamOpen(chat.id)} indent={8 + depth * STEP} shown={shown} statusOf={statusOf} onToggle={() => toggleTeam(chat.id)} onOpen={(id) => act.openChat(id)} />
				)}
				{suggest && suggested && (
					<div className="chat-row-suggest flex items-center gap-1.5 pr-2 pb-1 text-(length:--retainnote-fs-caption) text-muted-foreground" style={{ paddingLeft: 8 + depth * STEP + 4 }} title={suggest.why}>
						<span className="min-w-0 flex-1 truncate">{t('放进 {folder}？', { folder: suggested })}</span>
						<button type="button" tabIndex={-1} className="chat-suggest-accept flex-none rounded-xs px-1 text-foreground hover:bg-accent" onClick={(event) => answer(event, true)}>
							{t('放进')}
						</button>
						<button type="button" tabIndex={-1} className="chat-suggest-dismiss flex-none rounded-xs px-1 hover:bg-accent" onClick={(event) => answer(event, false)}>
							{t('不用')}
						</button>
					</div>
				)}
			</div>
		);
	}

	// A conversation, a folder or what a folder holds come since it was drawn: rising in (ui/arrive.ts).
	const treeBox = useRef<HTMLDivElement>(null);
	const rowsSeen = useRef<Set<string> | null>(null);
	useLayoutEffect(() => arriveNew(treeBox.current, '[data-key]', (row) => row.dataset.key, rowsSeen));
	if (!chats) return null;
	const empty = !filtering && !chats.length && !library?.folders.length;
	const container = tree.getContainerProps(t('对话列表'));
	return (
		<div className="chat-library">
			{/* The filter: titles, folders' names and paths; at the top as the list scrolls. */}
			<div className="sticky top-0 z-10 -mx-2 mb-1 bg-(--retainnote-sidebar) px-2 pb-1">
				<div className="relative flex h-7 items-center rounded-md bg-(--retainnote-hover) px-2 text-muted-foreground focus-within:bg-accent">
					<Search aria-hidden className="size-3.5 flex-none" />
					<input
						id="chat-filter"
						type="text"
						value={query}
						placeholder={t('搜对话或文件夹…')}
						aria-label={t('搜对话或文件夹')}
						className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing) return;
							if (event.key === 'Escape') setQuery('');
							else if (event.key === 'ArrowDown') {
								// Into the list: its first line.
								event.preventDefault();
								tree.getItems()[0]?.setFocused();
								tree.updateDomFocus();
							} else if (event.key === 'Enter') {
								const first = found?.chats[0]?.chat;
								if (first) act.openChat(first.id);
								else if (found?.folders[0]) {
									setQuery('');
									setReveal({ key: folderKey(found.folders[0].folder.id), focus: true });
								}
							}
						}}
					/>
					{filtering && (
						<button type="button" className="grid size-5 place-items-center rounded-xs hover:bg-(--retainnote-pressed) hover:text-foreground" aria-label={t('清除')} onClick={() => setQuery('')}>
							<X aria-hidden className="size-3.5" />
						</button>
					)}
				</div>
			</div>
			<div ref={treeBox} className={cn('chat-tree', filtering && 'chat-found')}>
				<div
					{...container}
					className="flex flex-col"
					onDragOver={(event: DragEvent) => {
						container.onDragOver?.(event);
						unlight();
					}}
					onDragLeave={(event: DragEvent) => {
						if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) unlight();
					}}
				>
					{tree.getItems().map(line)}
				</div>
				{filtering && !found?.folders.length && !found?.chats.length && <p className="mx-2 mt-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到')}</p>}
				{empty && <p className="chat-list-empty mx-2 mt-0.5 mb-1.5 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('还没有对话。＋ 开一个，或在右边的 AI 面板里说话')}</p>}
			</div>
			{picker && <ChatFolderPicker ids={picker.ids} at={picker.at} library={library} onClose={() => setPicker(null)} onPicked={() => setSelected([])} />}
		</div>
	);
}

/**
 * The 子 AI's conversations under the one they were delegated from: a line (how many, the most urgent of where they
 * are), unfolded a line each (its AI, its title, where it is), opened by a click.
 */
function TeamUnder({ parent, chats, open, indent, shown, statusOf, onToggle, onOpen }: { parent: Conversation; chats: Conversation[]; open: boolean; indent: number; shown: string | null; statusOf: (chat: Conversation) => ChatStatus; onToggle(): void; onOpen(id: string): void }) {
	const dot = folderDot(chats.map(statusOf));
	const stop = (event: MouseEvent | KeyboardEvent) => event.stopPropagation();
	return (
		<div className="chat-team flex flex-col" data-team={parent.id} onClick={stop} onDoubleClick={stop} onKeyDown={stop}>
			<button
				type="button"
				tabIndex={-1}
				className="chat-team-toggle flex h-6 items-center gap-1 rounded-sm pr-2 text-left text-(length:--retainnote-fs-caption) text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground"
				style={{ paddingLeft: indent + 6 }}
				aria-expanded={open}
				onClick={onToggle}
			>
				<ChevronRight aria-hidden className={cn('size-3 flex-none transition-transform', open && 'rotate-90')} />
				<span className="truncate">{t('{count} 个子 AI', { count: chats.length })}</span>
				{dot && <span aria-label={DOT_WORDS[dot]()} title={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-folder-dot size-1.5 flex-none rounded-full', dot === 'working' && 'chat-folder-busy bg-foreground/40', dot === 'attention' && 'size-2 bg-(--warning)', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />}
			</button>
			{open &&
				chats.map((chat) => {
					const status = statusOf(chat);
					return (
						<button
							key={chat.id}
							type="button"
							tabIndex={-1}
							data-chat={chat.id}
							title={[chat.title || t('新对话'), chat.agent.name].join(' · ')}
							className={cn('chat-team-row flex h-7 items-center gap-2 rounded-sm pr-2 text-left text-(length:--retainnote-fs-ui) text-foreground hover:bg-(--retainnote-hover)', chat.id === shown && 'active bg-accent hover:bg-accent')}
							style={{ paddingLeft: indent + 6 }}
							onClick={() => onOpen(chat.id)}
						>
							<CornerDownRight aria-hidden className="size-3 flex-none text-muted-foreground" />
							<AgentLogo id={chat.agent.id} name={chat.agent.name} named className="chat-row-agent" />
							<span className="min-w-0 flex-1 truncate">{chat.title || t('新对话')}</span>
							{status ? (
								<span data-status={status} className={cn('chat-row-status flex flex-none items-center gap-1 text-(length:--retainnote-fs-caption)', status === 'working' ? 'text-muted-foreground' : 'font-medium text-foreground', status === 'failed' && 'text-destructive', (status === 'approval' || status === 'input') && 'text-(--warning)')}>
									{status !== 'working' && <span aria-hidden className={cn('size-1.5 rounded-full bg-current', (status === 'approval' || status === 'input') && 'size-2')} />}
									{STATUS_WORDS[status]()}
								</span>
							) : (
								<span className="chat-row-when flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{when(chat.updated)}</span>
							)}
						</button>
					);
				})}
		</div>
	);
}

/** A name typed in place (Headless Tree's renaming): Enter or leaving keeps it, Escape gives it up. */
function NameInput({ instance, label, className }: { instance: ItemInstance<ShelfItem>; label: string; className?: string }) {
	const tree = instance.getTree();
	const props = instance.getRenameInputProps();
	const began = useRef(Date.now());
	/** Whether the author has pressed or tabbed anywhere since (leaving it then is theirs). */
	const moved = useRef(false);
	useEffect(() => {
		const pressed = () => {
			moved.current = true;
		};
		document.addEventListener('pointerdown', pressed, true);
		return () => document.removeEventListener('pointerdown', pressed, true);
	}, []);
	return (
		<input
			{...props}
			aria-label={label}
			placeholder={label}
			className={cn('h-6 min-w-0 flex-1 rounded-xs bg-background px-1.5 text-(length:--retainnote-fs-ui) shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.25)] outline-none placeholder:text-muted-foreground', className)}
			onFocus={(event) => event.currentTarget.select()}
			onBlur={(event) => {
				// The conversation the same double-click opened takes the focus a moment later (its AI panel's input): taken back.
				if (!moved.current && Date.now() - began.current < 2000) {
					const input = event.currentTarget;
					requestAnimationFrame(() => input.isConnected && input.focus());
					return;
				}
				tree.completeRenaming();
			}}
			onClick={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Tab') moved.current = true;
				if (event.nativeEvent.isComposing || event.keyCode === 229) return;
				if (event.key === 'Enter') {
					event.preventDefault();
					tree.completeRenaming();
				} else if (event.key === 'Escape') {
					event.preventDefault();
					tree.abortRenaming();
				}
			}}
		/>
	);
}

/** The label a drag carries: the conversation's (or folder's) name, or how many. */
function dragLabel(text: string): HTMLElement {
	const label = document.createElement('div');
	label.textContent = text;
	Object.assign(label.style, {
		position: 'fixed',
		top: '0',
		left: '0',
		zIndex: '-1',
		pointerEvents: 'none',
		maxWidth: '240px',
		padding: '3px 8px',
		borderRadius: '6px',
		font: '13px/20px system-ui, sans-serif',
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		color: 'rgb(var(--gray-dark))',
		background: 'var(--surface)',
		boxShadow: '0 0 0 1px rgb(var(--gray-dark) / 0.15), 0 2px 6px rgb(0 0 0 / 0.12)',
	});
	document.body.append(label);
	setTimeout(() => label.remove(), 0);
	return label;
}
