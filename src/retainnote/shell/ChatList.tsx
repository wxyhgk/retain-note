import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Archive, ArchiveRestore, BellDot, ChevronLeft, ChevronRight, Clock, Ellipsis, Folder, FolderInput, FolderOpen, FolderPlus, PencilLine, Pin, PinOff, Plus, Search, Trash2, Undo2, X, type LucideIcon } from 'lucide-react';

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
import {
	DEPTH_MAX,
	archivedFolder,
	ROOT_PLACE,
	chatKey,
	crumbsOf,
	dropPlan,
	filterShelf,
	folderDepth,
	folderKey,
	foundRows,
	homeOf,
	levelRows,
	offsetsOf,
	parentOf,
	placeKey,
	placeOfKey,
	placeThere,
	rowShowing,
	samePlace,
	shelve,
	windowOf,
	type ChatRow,
	type FolderRow,
	type Place,
	type Row,
	type Shelf,
	type Smart,
} from './chat-shelf';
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
const SMART: Record<Smart, { name: () => string; icon: LucideIcon }> = {
	recent: { name: () => t('最近'), icon: Clock },
	attention: { name: () => t('要你处理'), icon: BellDot },
	archived: { name: () => t('已归档'), icon: Archive },
};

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
 * Where the column was left (the place) and the conversation shown then, kept in this browser: a reload comes back to
 * the same folder (the conversation shown is the same one); a conversation opened from a link instead goes to its own.
 */
const PLACE_KEY = 'retainnote.chats.place';
type KeptPlace = { place: string; shown: string | null };
const isKeptPlace = (value: unknown) => typeof value === 'object' && value !== null && typeof (value as KeptPlace).place === 'string';

/** A row of the list: one of a level (chat-shelf.ts), or a new folder's name being typed. */
type ListRow = Row | { kind: 'new-folder'; key: 'new-folder' };

/**
 * Each row's height, fixed (so that a level of thousands is drawn a window at a time without measuring): a line as the
 * left column's other rows (SidebarButtons.tsx ROW: 32px), a conversation the AI would file with its question under it.
 */
const ROW_H = 32;
const SUGGEST_H = 22;
const GAP_H = 9;
const EMPTY_H = 28;
/** Levels with more rows than this are drawn a window at a time. */
const WINDOW_FROM = 200;

/** A line, as the left column's other rows (SidebarButtons.tsx ROW): 32px, 6px round, hovered and chosen alike. */
const ROW = 'group/row relative flex h-8 w-full flex-none cursor-default items-center gap-2 rounded-sm pr-2 pl-2 text-left text-(length:--retainnote-fs-body) text-foreground outline-none select-none hover:bg-(--retainnote-hover) focus-visible:bg-(--retainnote-hover) focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]';
/** The place a drag would go: lit. */
const LIT = 'bg-accent shadow-[inset_0_0_0_1.5px_rgb(var(--gray-dark))] hover:bg-accent';
/** Chosen with others (⌘-click, ⇧-click): the strongest of the fills, as the page tree's. */
const CHOSEN = 'is-chosen bg-(--retainnote-pressed) hover:bg-(--retainnote-pressed)';
const ICON_BUTTON = 'grid size-6 flex-none place-items-center rounded-sm text-muted-foreground outline-none hover:bg-(--retainnote-hover) hover:text-foreground focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)] disabled:pointer-events-none disabled:opacity-35';
const SMALL_BUTTON = 'grid size-5 place-items-center rounded-xs text-muted-foreground hover:bg-(--retainnote-pressed) hover:text-foreground';

/** How deep a place is: the top 0, a list at the top 1, a folder as many folders as it is in (for the way it slides). */
const depthOf = (shelf: Shelf, place: Place) => (place.kind === 'root' ? 0 : place.kind === 'folder' ? folderDepth(shelf.folders, place.id) : 1);

/** The name of the top or a list at the top. */
const placeName = (place: Place, name: string | null) => name ?? (place.kind === 'root' ? t('对话') : place.kind === 'folder' ? '' : SMART[place.kind].name());

/** What is dragged: conversations and folders, by id. */
type Dragged = { chats: string[]; folders: string[] };

/**
 * The conversations of AI 问答 (chat-list.ts reads them and their folders) as a folder browser, as Finder's or Explorer's
 * (the author's call, 2026-12-02: one long tree of thousands was no help): one place at a time — the top (最近, 要你处理,
 * 已归档, what is pinned, the folders, the conversations in none) or a folder (its folders, its conversations) — and at
 * the top ← → and the path to it, each part of it a place to go back to (or drop on). A click on a folder goes into it,
 * on a conversation shows it; ⌘-click and ⇧-click choose several. Dragged onto a folder, a part of the path or 已归档
 * they go there; their menus move, pin, archive, rename and delete them; names are typed in place. The words typed in
 * the filter find conversations and folders anywhere. A level of thousands is drawn a window at a time.
 */
export function ChatList({ chats, chosen: shown, library, hidden, looking }: { chats: Conversation[] | null; chosen: string | null; library: ChatLibraryShown | null; hidden?: boolean; looking?: { onPointerOver(event: { target: EventTarget | null }): void; onPointerLeave(): void } }) {
	const act = useActions();
	const remembered = useRef<KeptPlace | null>(kept<KeptPlace | null>(PLACE_KEY, null, isKeptPlace));
	const [place, setPlace] = useState<Place>(() => placeOfKey(remembered.current?.place) ?? ROOT_PLACE);
	const [history, setHistory] = useState<{ back: Place[]; forward: Place[] }>({ back: [], forward: [] });
	/** Which way the level slides in as it is gone to: from the right (deeper), from the left (up), not at all. */
	const [slide, setSlide] = useState<'right' | 'left' | null>(null);
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState<string[]>([]);
	const anchor = useRef<string | null>(null);
	const [focusKey, setFocusKey] = useState<string | null>(null);
	/** A row to focus once it is drawn (the arrows, a folder gone into or out of). */
	const focusNext = useRef<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [naming, setNaming] = useState(false);
	const [dragged, setDragged] = useState<Dragged | null>(null);
	const [lit, setLit] = useState<string | null>(null);
	const [picker, setPicker] = useState<{ ids: string[]; at: { x: number; y: number } } | null>(null);
	/**
	 * A new conversation begun by ＋ in a folder: it lives there, though not yet put there when it is first listed. Its
	 * id: the next conversation shown after (`was`: the one shown then).
	 */
	const bornIn = useRef<{ folder: string; known: Set<string>; was: string | null; id?: string } | null>(null);
	function beginIn(folder: string): void {
		bornIn.current = { folder, known: new Set(shelf.chats.keys()), was: shown };
		act.newChatIn(folder);
	}
	const scroller = useRef<HTMLElement>(null);
	const listBox = useRef<HTMLDivElement>(null);
	const [view, setView] = useState({ top: 0, height: 800 });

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

	const shelf = useMemo(() => shelve(chats ?? [], library), [chats, library]);
	/** The place shown: a folder gone (once the folders are read) is the top. */
	const here = library ? placeThere(shelf, place) : place;
	const filtering = query.trim().length > 0;
	const found = useMemo(() => (filtering ? filterShelf(chats ?? [], library, query) : null), [chats, library, query, filtering]);
	const rows = useMemo<ListRow[]>(() => {
		const level = found ? foundRows(shelf, found) : levelRows(shelf, here, { statusOf });
		const listed = naming && !found ? level.filter((row) => row.kind !== 'empty') : level;
		return naming && !found ? [{ kind: 'new-folder', key: 'new-folder' }, ...listed] : listed;
		// statusOf reads when each was seen (marks) and the one shown.
	}, [shelf, found, placeKey(here), naming, marks, shown]);
	const heights = useMemo(() => rows.map((row) => (row.kind === 'gap' ? GAP_H : row.kind === 'empty' ? EMPTY_H : row.kind === 'chat' && suggestionOf(library, row.chat) ? ROW_H + SUGGEST_H : ROW_H)), [rows, library]);
	const offsets = useMemo(() => offsetsOf(heights), [heights]);
	const windowed = rows.length > WINDOW_FROM;
	const listTop = () => (listBox.current && scroller.current ? listBox.current.getBoundingClientRect().top - scroller.current.getBoundingClientRect().top + scroller.current.scrollTop : 0);
	const [first, last] = windowed ? windowOf(offsets, view.top - listTop(), view.height) : [0, rows.length];

	// The scroller's size and place, for the window of a long level.
	useLayoutEffect(() => {
		const box = scroller.current;
		if (!box) return;
		const measure = () => setView({ top: box.scrollTop, height: box.clientHeight || 800 });
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, []);
	const scrolling = useRef(0);
	function scrolled(): void {
		if (!windowed || scrolling.current) return;
		scrolling.current = requestAnimationFrame(() => {
			scrolling.current = 0;
			const box = scroller.current;
			if (box) setView({ top: box.scrollTop, height: box.clientHeight || 800 });
		});
	}

	/** Row `index` scrolled into sight (drawn, if the level is drawn a window at a time). */
	function bringIntoSight(index: number): void {
		const box = scroller.current;
		if (!box || index < 0) return;
		const top = listTop() + offsets[index]!;
		const bottom = top + heights[index]!;
		if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 4);
		else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 4;
		setView({ top: box.scrollTop, height: box.clientHeight || 800 });
	}

	/** The place gone to. `focus`: the row to focus there (true: the first); `from` for ← and →: the history as it is then. */
	function go(to: Place, { focus, history: next }: { focus?: string | boolean; history?: { back: Place[]; forward: Place[] } } = {}): void {
		setRenaming(null);
		setNaming(false);
		setSelected([]);
		if (samePlace(to, here)) {
			if (typeof focus === 'string') revealRow(focus, true);
			return;
		}
		const was = scroller.current?.scrollTop ?? 0;
		scrolls.current.set(placeKey(here), was);
		setSlide(depthOf(shelf, to) >= depthOf(shelf, here) ? 'right' : 'left');
		setHistory(next ?? { back: [...history.back, here].slice(-50), forward: [] });
		setPlace(to);
		goneTo.current = { focus: focus ?? false, scroll: scrolls.current.get(placeKey(to)) ?? 0 };
	}
	/** Where each place was scrolled to when left (← brings it back so). */
	const scrolls = useRef(new Map<string, number>());
	/** A place just gone to: scrolled as it was, a row focused. */
	const goneTo = useRef<{ focus: string | boolean; scroll: number } | null>(null);
	useLayoutEffect(() => {
		const arrived = goneTo.current;
		if (!arrived) return;
		goneTo.current = null;
		rowsSeen.current = null;
		const box = scroller.current;
		if (box) {
			box.scrollTop = typeof arrived.focus === 'string' ? box.scrollTop : arrived.scroll;
			setView({ top: box.scrollTop, height: box.clientHeight || 800 });
		}
		if (typeof arrived.focus === 'string') revealRow(arrived.focus, true);
		else if (arrived.focus) {
			const firstRow = rows.find(focusable);
			if (firstRow) revealRow(firstRow.key, true);
		}
	}, [place]);

	function back(): void {
		const to = history.back.at(-1);
		if (to) go(to, { history: { back: history.back.slice(0, -1), forward: [here, ...history.forward] } });
	}
	function forward(): void {
		const to = history.forward[0];
		if (to) go(to, { history: { back: [...history.back, here], forward: history.forward.slice(1) } });
	}
	/** Up a level, the folder come out of focused there. */
	function up(focus = true): void {
		const to = parentOf(shelf, here);
		if (to) go(to, { focus: focus ? (here.kind === 'folder' ? folderKey(here.id) : `smart:${here.kind}`) : undefined });
	}

	/** A row brought into sight; `focus`: and focused once drawn. */
	function revealRow(key: string, focus: boolean): void {
		const index = rows.findIndex((row) => row.key === key);
		if (index >= 0) bringIntoSight(index);
		if (focus) {
			setFocusKey(key);
			focusNext.current = key;
		}
	}
	useLayoutEffect(() => {
		const key = focusNext.current;
		if (!key) return;
		const element = listBox.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
		if (!element) return;
		focusNext.current = null;
		element.focus({ preventScroll: true });
	});

	// The conversation begun by ＋ in a folder: the next one shown; another shown after it, it is over.
	useEffect(() => {
		const born = bornIn.current;
		if (!born || shown === born.was) return;
		if (born.id === undefined) born.id = shown ?? undefined;
		else if (born.id !== shown) bornIn.current = null;
	}, [shown]);
	// The conversation shown (opened here, from ⌘K, a link, 对话记录, a new one): its place gone to and its row brought
	// into sight, unless the place shown lists it already. Once listed (a new one is listed once something is said).
	const revealed = useRef<string | null>(null);
	const firstReveal = useRef(true);
	useEffect(() => {
		if (!chats || !library || !shown || revealed.current === shown || !shelf.chats.has(shown)) return;
		revealed.current = shown;
		const first = firstReveal.current;
		firstReveal.current = false;
		// Found by the filter: the list stays as found (cleared, back where it was).
		if (filtering) return;
		const at = rowShowing(shelf, rows as Row[], shown);
		if (at >= 0) return void bringIntoSight(at);
		// The page loaded again with the conversation shown as it was left: the place as it was left too.
		if (first && remembered.current?.shown === shown && here.kind !== 'root') return;
		let home = homeOf(shelf, shown);
		const born = bornIn.current;
		if (born?.id === shown && home?.kind === 'root' && !born.known.has(shown) && shelf.byId.has(born.folder)) home = { kind: 'folder', id: born.folder };
		if (home) go(home, { focus: false });
		pendingSight.current = shown;
	}, [shown, shelf, chats, library]);
	/** The conversation shown, to bring into sight once its place is drawn. */
	const pendingSight = useRef<string | null>(null);
	useLayoutEffect(() => {
		const id = pendingSight.current;
		if (!id) return;
		const at = rowShowing(shelf, rows as Row[], id);
		if (at < 0) return;
		pendingSight.current = null;
		bringIntoSight(at);
	});
	// Kept with the conversation shown now (a reload with it comes back here).
	useEffect(() => {
		if (chats && library) keep(PLACE_KEY, { place: placeKey(here), shown } satisfies KeptPlace);
	}, [shown, placeKey(here), Boolean(chats && library)]);

	// Those chosen that are gone from the level let go of.
	useEffect(() => {
		const listed = new Set(rows.flatMap((row) => (row.kind === 'chat' ? [row.chat.id] : [])));
		if (selected.some((id) => !listed.has(id))) setSelected(selected.filter((id) => listed.has(id)));
	}, [rows]);

	// A drag over or given up (dropped outside, Escape): the list as it was. The row dragged may be gone meanwhile (a
	// folder gone into on the way): then no dragend comes to it, and the next move of the pointer says it is over.
	const dragSeen = useRef(0);
	const springTimer = useRef(0);
	useEffect(() => {
		const over = () => {
			window.clearTimeout(springTimer.current);
			setDragged(null);
			setLit(null);
		};
		const still = () => {
			dragSeen.current = Date.now();
		};
		const moved = () => {
			if (Date.now() - dragSeen.current > 400) over();
		};
		window.addEventListener('dragend', over);
		window.addEventListener('drop', over);
		window.addEventListener('dragover', still);
		window.addEventListener('pointermove', moved);
		return () => {
			window.removeEventListener('dragend', over);
			window.removeEventListener('drop', over);
			window.removeEventListener('dragover', still);
			window.removeEventListener('pointermove', moved);
		};
	}, []);

	const placedOf = (id: string) => library?.chats[id];
	/** The folder new things go in: the one shown (not an archived one), else none. */
	const archivedHere = here.kind === 'folder' && archivedFolder(shelf, here.id);
	const newIn = here.kind === 'folder' && shelf.byId.has(here.id) && !archivedHere ? here.id : null;
	const canNameFolder = !newIn || folderDepth(shelf.folders, newIn) < DEPTH_MAX;

	function newChat(): void {
		if (!newIn) return act.newChat();
		beginIn(newIn);
	}
	function startNaming(): void {
		setQuery('');
		setNaming(true);
		scroller.current?.scrollTo({ top: 0 });
	}

	/** A row chosen (Enter, a click): a folder or a list gone into; a conversation shown. */
	function activate(row: ListRow, focus = true): void {
		if (row.kind === 'chat') {
			setSelected([]);
			anchor.current = row.chat.id;
			act.openChat(row.chat.id);
		} else if (row.kind === 'folder') {
			if (filtering) setQuery('');
			go({ kind: 'folder', id: row.folder.id }, { focus });
		} else if (row.kind === 'smart') go({ kind: row.smart }, { focus });
	}

	function renamed(row: ListRow, typed: string | null): void {
		setRenaming(null);
		const name = typed?.trim();
		if (!name) return;
		if (row.kind === 'chat') act.renameChat(row.chat, name);
		else if (row.kind === 'folder' && name !== row.folder.name) void act.changeChatFolder(row.folder.id, { name });
	}
	function named(typed: string | null): void {
		setNaming(false);
		const name = typed?.trim();
		if (!name) return;
		void act.addChatFolder(name, newIn).then((made) => {
			if (made) pendingFolder.current = made.id;
		});
	}
	/** A folder just made: brought into sight and focused once listed. */
	const pendingFolder = useRef<string | null>(null);
	useEffect(() => {
		const id = pendingFolder.current;
		if (id && rows.some((row) => row.key === folderKey(id))) {
			pendingFolder.current = null;
			revealRow(folderKey(id), true);
		}
	}, [rows]);

	/** What dropping what is dragged onto `target` does (null: nothing). */
	const planFor = (target: Place) => (dragged ? dropPlan(library, dragged, target) : null);
	function dropOn(target: Place): void {
		const plan = planFor(target);
		window.clearTimeout(springTimer.current);
		setDragged(null);
		setLit(null);
		setSelected([]);
		if (!plan) return;
		if (plan.chats) void act.placeChats(plan.chats.ids, plan.chats.change);
		for (const { id, change } of plan.folders) void act.changeChatFolder(id, change);
	}
	/** The handlers of a place things can be dropped on (lit while over it; a folder or a part of the path gone into after a while). */
	function dropTarget(key: string, target: Place, spring: boolean) {
		return {
			onDragOver: (event: DragEvent) => {
				if (!planFor(target)) return;
				event.preventDefault();
				event.stopPropagation();
				if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
				if (lit === key) return;
				setLit(key);
				window.clearTimeout(springTimer.current);
				if (spring) springTimer.current = window.setTimeout(() => go(target), 900);
			},
			onDragLeave: (event: DragEvent) => {
				if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
				if (lit === key) {
					setLit(null);
					window.clearTimeout(springTimer.current);
				}
			},
			onDrop: (event: DragEvent) => {
				if (!planFor(target)) return;
				event.preventDefault();
				event.stopPropagation();
				dropOn(target);
			},
		};
	}
	function dragStart(event: DragEvent, row: ChatRow | FolderRow): void {
		const ids = row.kind === 'chat' ? (selected.includes(row.chat.id) ? selected : [row.chat.id]) : [];
		const what: Dragged = row.kind === 'chat' ? { chats: ids, folders: [] } : { chats: [], folders: [row.folder.id] };
		const names = row.kind === 'chat' ? ids.map((id) => shelf.chats.get(id)?.title || t('新对话')) : [row.folder.name];
		const transfer = event.dataTransfer;
		if (transfer) {
			transfer.effectAllowed = 'copyMove';
			transfer.setData('text/plain', names.join('\n'));
			// Conversations dragged: also what the AI panel's input takes (given with what is said, @ as if named).
			if (row.kind === 'chat') transfer.setData(CHATS_DRAGGED, JSON.stringify(ids.map((id, at) => ({ id, title: names[at] }))));
			transfer.setDragImage?.(dragLabel(names.length > 1 ? t('{count} 个对话', { count: names.length }) : names[0]!), -10, -8);
		}
		dragSeen.current = Date.now();
		setDragged(what);
	}

	function chatMenu(chat: Conversation, at: { x: number; y: number } | HTMLElement): void {
		const point = at instanceof HTMLElement ? (() => {
			const box = at.getBoundingClientRect();
			return { x: box.left + 24, y: box.bottom };
		})() : at;
		if (selected.includes(chat.id) && selected.length > 1) {
			const ids = [...selected];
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
			{ label: t('重命名'), icon: PencilLine, action: () => setRenaming(chatKey(chat.id)) },
			'separator',
			{ label: t('删除这个对话'), danger: true, icon: Trash2, action: () => act.deleteChat(chat) },
		];
		showContextMenu(items, at);
	}

	function folderMenu(row: FolderRow, at: { x: number; y: number } | HTMLElement): void {
		const { folder } = row;
		showContextMenu([
			{ label: t('打开'), icon: FolderOpen, action: () => go({ kind: 'folder', id: folder.id }, { focus: true }) },
			{ label: t('新建对话'), icon: Plus, action: () => beginIn(folder.id) },
			...(folderDepth(shelf.folders, folder.id) < DEPTH_MAX ? [{ label: t('新建子文件夹'), icon: FolderPlus, action: () => {
				go({ kind: 'folder', id: folder.id });
				setNaming(true);
			} }] : []),
			{ label: t('重命名'), icon: PencilLine, action: () => setRenaming(folderKey(folder.id)) },
			'separator',
			{ label: folder.pinned ? t('取消置顶') : t('置顶'), icon: folder.pinned ? PinOff : Pin, action: () => void act.changeChatFolder(folder.id, { pinned: !folder.pinned }) },
			{ label: folder.archived ? t('取消归档') : t('归档'), icon: folder.archived ? ArchiveRestore : Archive, action: () => void act.changeChatFolder(folder.id, { archived: !folder.archived }) },
			...(folder.parent ? [{ label: t('移到最上层'), icon: FolderInput, action: () => void act.changeChatFolder(folder.id, { parent: null }) }] : []),
			'separator',
			{ label: t('删除文件夹'), danger: true, icon: Trash2, action: () => void act.removeChatFolder(folder) },
		], at);
	}

	/** The rows that take the focus (not the gaps, nor what an empty place says). */
	const focusable = (row: ListRow) => row.kind !== 'gap' && row.kind !== 'empty' && row.kind !== 'new-folder';
	function moveFocus(from: number, step: number): void {
		for (let at = from + step; at >= 0 && at < rows.length; at += step) {
			if (focusable(rows[at]!)) return revealRow(rows[at]!.key, true);
		}
	}

	function keyDown(event: KeyboardEvent<HTMLElement>): void {
		if (event.nativeEvent.isComposing) return;
		const index = rows.findIndex((row) => row.key === (event.target as HTMLElement).dataset?.key);
		const row = rows[index];
		const meta = event.metaKey || event.ctrlKey;
		if (meta && event.key === '[') return void (event.preventDefault(), back());
		if (meta && event.key === ']') return void (event.preventDefault(), forward());
		if ((meta && event.key === 'ArrowUp') || (!meta && event.key === 'ArrowLeft')) return void (event.preventDefault(), up());
		if (!row) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			moveFocus(index, event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			moveFocus(event.key === 'Home' ? -1 : rows.length, event.key === 'Home' ? 1 : -1);
		} else if (event.key === 'Enter' || event.key === 'ArrowRight' || (meta && event.key === 'ArrowDown')) {
			event.preventDefault();
			activate(row);
		} else if (event.key === 'F2' && (row.kind === 'chat' || row.kind === 'folder')) {
			event.preventDefault();
			setRenaming(row.key);
		} else if (event.key === 'Escape' && selected.length) {
			event.preventDefault();
			setSelected([]);
		} else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
			event.preventDefault();
			if (row.kind === 'chat') chatMenu(row.chat, event.target as HTMLElement);
			else if (row.kind === 'folder') folderMenu(row, event.target as HTMLElement);
		}
	}

	/** A click on a conversation: shown; with ⌘ chosen or let go of, with ⇧ those from the last one to it chosen. */
	function clickChat(event: MouseEvent, row: ChatRow): void {
		const id = row.chat.id;
		setFocusKey(row.key);
		if (event.metaKey || event.ctrlKey) {
			setSelected((was) => {
				// The one shown counts as chosen when another is added to it.
				const base = was.length === 0 && shown && shown !== id && rows.some((each) => each.kind === 'chat' && each.chat.id === shown) ? [shown] : was;
				return base.includes(id) ? base.filter((each) => each !== id) : [...base, id];
			});
			anchor.current = id;
			return;
		}
		if (event.shiftKey) {
			const ids = rows.flatMap((each) => (each.kind === 'chat' ? [each.chat.id] : []));
			const from = ids.indexOf(anchor.current ?? shown ?? id);
			const to = ids.indexOf(id);
			setSelected(from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1));
			return;
		}
		activate(row);
	}

	// A conversation or a folder come since the level was drawn: rising in (ui/arrive.ts); not a level gone to, nor
	// rows scrolled into a window.
	const rowsSeen = useRef<Set<string> | null>(null);
	useLayoutEffect(() => {
		if (windowed) rowsSeen.current = null;
		else arriveNew(listBox.current, '[data-key]', (row) => row.dataset.key, rowsSeen);
	});

	const crumbs = crumbsOf(shelf, here).map((crumb) => ({ ...crumb, name: placeName(crumb.place, crumb.name) }));
	const empty = !filtering && chats && !chats.length && !library?.folders.length;
	const shownParent = shown ? (shelf.chats.get(shown)?.delegatedFrom?.conversationId ?? null) : null;
	const rowFocusKey = focusKey && rows.some((row) => row.key === focusKey) ? focusKey : (rows.find(focusable)?.key ?? null);

	function line(row: ListRow, index: number): ReactNode {
		const key = row.key;
		const common = {
			'data-key': key,
			'data-index': index,
			role: 'treeitem',
			tabIndex: key === rowFocusKey ? 0 : -1,
			onFocus: (event: { target: EventTarget; currentTarget: EventTarget }) => {
				if (event.target === event.currentTarget) setFocusKey(key);
			},
		};
		if (row.kind === 'gap') return <div key={key} aria-hidden className="chat-gap mx-2 flex h-[9px] flex-none items-center"><span className="h-px flex-1 bg-border/70" /></div>;
		if (row.kind === 'empty') {
			const words = { folder: t('空的：把对话拖进来'), attention: t('没有要你处理的对话'), archived: t('没有归档的对话'), recent: t('还没有对话'), root: '' }[row.place];
			return <div key={key} className={cn('chat-folder-empty flex h-7 flex-none items-center px-2 text-(length:--retainnote-fs-caption) text-muted-foreground/80', row.place !== 'folder' && 'chat-place-empty')}>{words}</div>;
		}
		if (row.kind === 'new-folder') {
			return (
				<div key={key} data-key={key} className={cn(ROW, 'gap-1.5 bg-(--retainnote-hover) pr-1.5 hover:bg-(--retainnote-hover)')}>
					<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
					<NameInput initial="" label={t('新文件夹的名字')} className="chat-folder-name" onDone={named} />
				</div>
			);
		}
		if (row.kind === 'smart') {
			const { name, icon: Icon } = SMART[row.smart];
			const target = { kind: row.smart } as Place;
			const dot = row.smart === 'attention' ? folderDot([...shelf.chats.values()].map(statusOf)) : null;
			return (
				<div
					key={key}
					{...common}
					{...(row.smart === 'archived' ? dropTarget(key, target, true) : {})}
					data-smart={row.smart}
					onClick={() => activate(row)}
					className={cn('chat-smart-row', ROW, lit === key && LIT)}
				>
					<Icon aria-hidden className="size-4 flex-none text-muted-foreground" strokeWidth={1.75} />
					<span className="chat-smart-title min-w-0 flex-1 truncate">{name()}</span>
					{dot && dot !== 'working' && <span aria-hidden data-dot={dot} className={cn('size-1.5 flex-none rounded-full', dot === 'attention' && 'size-2 bg-(--warning)', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />}
					{row.count > 0 && row.smart !== 'recent' && <span className={cn('chat-smart-count text-(length:--retainnote-fs-caption) tabular-nums', row.smart === 'attention' ? 'font-medium text-foreground' : 'text-muted-foreground')}>{row.count}</span>}
					<ChevronRight aria-hidden className="size-3.5 flex-none text-muted-foreground/70" />
				</div>
			);
		}
		if (row.kind === 'folder') {
			const { folder } = row;
			const naming = renaming === key;
			const dot = folderDot(row.inside.map(statusOf));
			return (
				<div
					key={key}
					{...common}
					{...dropTarget(key, { kind: 'folder', id: folder.id }, true)}
					draggable={!naming}
					onDragStart={(event) => dragStart(event, row)}
					onClick={() => !naming && activate(row)}
					onContextMenu={(event) => {
						event.preventDefault();
						folderMenu(row, { x: event.clientX, y: event.clientY });
					}}
					data-folder={folder.id}
					data-in={folder.parent ?? undefined}
					data-pinned={folder.pinned || undefined}
					aria-label={row.count ? t('{name}（{count} 个对话）', { name: folder.name, count: row.count }) : folder.name}
					title={row.path ? `${row.path} / ${folder.name}` : folder.name}
					className={cn('chat-folder-row', ROW, naming && 'bg-(--retainnote-hover)', lit === key && LIT, dragged?.folders.includes(folder.id) && 'opacity-50')}
				>
					<Folder aria-hidden className="size-4 flex-none text-muted-foreground" strokeWidth={1.75} />
					{naming ? (
						<NameInput initial={folder.name} label={t('文件夹的名字')} className="chat-folder-name" onDone={(name) => renamed(row, name)} />
					) : (
						<>
							<span className="chat-folder-title min-w-0 flex-1 truncate">
								{row.path && <span className="chat-folder-path text-muted-foreground">{`${row.path} / `}</span>}
								{folder.name}
							</span>
							<span className="flex flex-none items-center gap-1.5 group-hover/row:hidden">
								{/* The most urgent of those in it (t3code's folder dot): waiting for the author, failed, done unseen, at work. */}
								{dot && <span aria-label={DOT_WORDS[dot]()} title={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-folder-dot size-1.5 flex-none rounded-full', dot === 'working' && 'chat-folder-busy bg-foreground/40', dot === 'attention' && 'size-2 bg-foreground', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />}
								{row.count > 0 && <span className="chat-folder-count text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{row.count}</span>}
								<ChevronRight aria-hidden className="size-3.5 flex-none text-muted-foreground/70" />
							</span>
							<span className="hidden flex-none items-center group-hover/row:flex">
								<button
									type="button"
									tabIndex={-1}
									className={SMALL_BUTTON}
									title={t('在这里新建对话')}
									aria-label={t('在「{name}」里新建对话', { name: folder.name })}
									onClick={(event) => {
										event.stopPropagation();
										beginIn(folder.id);
									}}
								>
									<Plus aria-hidden className="size-3.5" />
								</button>
								<button
									type="button"
									tabIndex={-1}
									className={SMALL_BUTTON}
									title={t('更多操作')}
									aria-label={t('{name} 的更多操作', { name: folder.name })}
									onClick={(event) => {
										event.stopPropagation();
										folderMenu(row, event.currentTarget);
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

		const { chat } = row;
		const placed = placedOf(chat.id);
		const byAi = placed?.by === 'ai' && Boolean(placed.was);
		const suggest = suggestionOf(library, chat);
		const path = row.archived && (filtering || here.kind === 'recent' || here.kind === 'attention') ? (row.path ? t('{path} · 已归档', { path: row.path }) : t('已归档')) : row.path;
		const chosen = selected.includes(chat.id);
		const naming = renaming === key;
		const status = statusOf(chat);
		const team = shelf.under.get(chat.id) ?? [];
		const holdsShown = shownParent === chat.id;
		// 先问我: where the AI would put it, under it, quietly: 放进, or 不用 (not asked again).
		const answer = (event: MouseEvent, accept: boolean) => {
			event.stopPropagation();
			void (accept ? acceptSuggestion(chat.id) : dismissSuggestion(chat.id)).catch((error: unknown) => window.alert(error instanceof Error ? error.message : t('没能办到')));
		};
		return (
			<div
				key={key}
				{...common}
				draggable={!naming}
				onDragStart={(event) => dragStart(event, row)}
				onClick={(event) => !naming && clickChat(event, row)}
				onDoubleClick={(event) => !event.metaKey && !event.shiftKey && !event.ctrlKey && setRenaming(key)}
				onContextMenu={(event) => {
					event.preventDefault();
					chatMenu(chat, { x: event.clientX, y: event.clientY });
				}}
				aria-selected={chosen || chat.id === shown}
				data-chat={chat.id}
				data-in={placed?.folder ?? undefined}
				data-pinned={placed?.pinned || undefined}
				title={[chat.title || t('新对话'), chat.agent.name, path && when(chat.updated)].filter(Boolean).join(' · ')}
				className={cn('chat-row flex flex-none flex-col rounded-sm outline-none focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]', chat.id === shown && 'active', holdsShown && 'holds-shown', chosen && CHOSEN, dragged?.chats.includes(chat.id) && 'opacity-50')}
			>
				<div className={cn(ROW, 'focus-visible:shadow-none', (chat.id === shown || holdsShown) && 'bg-accent hover:bg-accent', chosen && 'bg-transparent hover:bg-transparent')}>
					{/* Which AI it is with (as Vibex's list shows it): small, in its own colours, its name on hover. */}
					<AgentLogo id={chat.agent.id} name={chat.agent.name} named className="chat-row-agent" />
					{naming ? (
						<NameInput initial={chat.title || t('新对话')} label={t('对话的新名字')} className="chat-row-rename" onDone={(name) => renamed(row, name)} />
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
					{/* Its 子 AI (conversations delegated from it): their logos, one over another; opened from its 「N 个子 AI」 card. */}
					{!naming && team.length > 0 && <TeamLogos chats={team} statusOf={statusOf} />}
					{/* Where it is (chat-status.ts: waiting for the author, at work, failed, done unseen), or where it is kept (when out
					    of its folder: pinned at the top, 最近, found…), or when. */}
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
				{suggest && (
					<div className="chat-row-suggest flex h-[22px] flex-none items-center gap-1.5 pr-2 pb-1 pl-3 text-(length:--retainnote-fs-caption) text-muted-foreground" title={suggest.why}>
						<span className="min-w-0 flex-1 truncate">{t('放进 {folder}？', { folder: suggest.where })}</span>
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

	/** A part of the path: gone to by a click; things dropped on it go there. */
	function crumb(at: { place: Place; name: string }, index: number, count: number): ReactNode {
		const key = `crumb:${placeKey(at.place)}`;
		const current = index === count - 1;
		const takes = at.place.kind === 'root' || at.place.kind === 'folder' || at.place.kind === 'archived';
		return (
			<button
				key={key}
				type="button"
				data-crumb={placeKey(at.place)}
				aria-current={current ? 'location' : undefined}
				title={at.name}
				{...(takes ? dropTarget(key, at.place, !current) : {})}
				onClick={() => !current && go(at.place)}
				className={cn(
					'chat-crumb h-6 min-w-0 truncate rounded-sm px-[3px] text-left text-(length:--retainnote-fs-caption) outline-none hover:bg-(--retainnote-hover) focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]',
					// The folder shown keeps its name longest; those above it give way first (down to a letter or two), the top never.
					current ? 'flex-[0_1_auto] font-medium text-foreground' : index === 0 ? 'flex-none text-muted-foreground hover:text-foreground' : 'max-w-[96px] min-w-[1.75em] flex-[0_100_auto] text-muted-foreground hover:text-foreground',
					lit === key && LIT,
				)}
			>
				{at.name}
			</button>
		);
	}

	/** The path, the middle of a long one (deeper than two folders) folded into 「…」 (a menu of those it hides). */
	function path(): ReactNode {
		const shownCrumbs = crumbs.length > 3 ? [crumbs[0]!, null, crumbs.at(-1)!] : crumbs;
		const hiddenCrumbs = crumbs.length > 3 ? crumbs.slice(1, -1) : [];
		const parts: ReactNode[] = [];
		shownCrumbs.forEach((each, index) => {
			if (index) parts.push(<ChevronRight key={`sep:${index}`} aria-hidden className="size-3 flex-none text-muted-foreground/60" />);
			if (each) parts.push(crumb(each, crumbs.indexOf(each), crumbs.length));
			else
				parts.push(
					<button
						key="more"
						type="button"
						className="chat-crumb-more h-6 flex-none rounded-sm px-[3px] text-(length:--retainnote-fs-caption) text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground"
						title={hiddenCrumbs.map((hidden) => hidden.name).join(' / ')}
						aria-label={t('上层文件夹')}
						onClick={(event) => showContextMenu(hiddenCrumbs.map((hidden) => ({ label: hidden.name, icon: Folder, action: () => go(hidden.place) })), event.currentTarget)}
					>
						…
					</button>,
				);
		});
		return parts;
	}

	if (!chats) return null;
	return (
		<>
			{/* ← → and the path (对话 › 课题 › HF), as Finder's; 搜索对话 and 新建对话 (in the folder shown). */}
			<div className="chat-path flex min-h-8 items-center gap-0.5 pt-2 pr-2 pl-2" hidden={hidden}>
				<button id="chat-back" type="button" className={cn(ICON_BUTTON, 'size-5')} disabled={!history.back.length} title={t('后退（⌘[）')} aria-label={t('后退')} onClick={back}>
					<ChevronLeft aria-hidden className="size-3.5" />
				</button>
				<button id="chat-forward" type="button" className={cn(ICON_BUTTON, 'size-5')} disabled={!history.forward.length} title={t('前进（⌘]）')} aria-label={t('前进')} onClick={forward}>
					<ChevronRight aria-hidden className="size-3.5" />
				</button>
				<nav aria-label={t('对话的位置')} className="chat-crumbs ml-0.5 flex min-w-0 flex-1 items-center overflow-hidden">
					{path()}
				</nav>
				<button id="search-chats" type="button" className={ICON_BUTTON} title={t('搜索对话')} aria-label={t('搜索对话')} onClick={act.searchChats}>
					<Search aria-hidden className="size-3.5" />
				</button>
				<button id="new-chat" type="button" className={ICON_BUTTON} title={newIn ? t('在「{name}」里新建对话', { name: shelf.byId.get(newIn)?.name ?? '' }) : t('新建对话')} aria-label={t('新建对话')} onClick={newChat}>
					<Plus aria-hidden className="size-3.5" />
				</button>
			</div>
			{/* The filter: titles, folders' names and paths, in every folder; 新建文件夹 (in the folder shown) beside it. */}
			<div className="flex items-center gap-1 px-2 pt-1 pb-1" hidden={hidden}>
				<div className="relative flex h-7 min-w-0 flex-1 items-center rounded-md bg-(--retainnote-hover) px-2 text-muted-foreground focus-within:bg-accent">
					<Search aria-hidden className="size-3.5 flex-none" />
					<input
						id="chat-filter"
						type="text"
						value={query}
						placeholder={t('搜对话或文件夹…')}
						aria-label={t('搜对话或文件夹')}
						className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
						onChange={(event) => {
							setQuery(event.target.value);
							rowsSeen.current = null;
							scroller.current?.scrollTo({ top: 0 });
						}}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing) return;
							if (event.key === 'Escape') setQuery('');
							else if (event.key === 'ArrowDown') {
								// Into the list: its first line.
								event.preventDefault();
								const firstRow = rows.find(focusable);
								if (firstRow) revealRow(firstRow.key, true);
							} else if (event.key === 'Enter') {
								const firstChat = found?.chats[0]?.chat;
								if (firstChat) act.openChat(firstChat.id);
								else if (found?.folders[0]) {
									setQuery('');
									go({ kind: 'folder', id: found.folders[0].folder.id }, { focus: true });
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
				<button id="new-chat-folder" type="button" className={cn(ICON_BUTTON, 'size-7')} disabled={!canNameFolder || archivedHere} title={newIn ? t('在「{name}」里新建文件夹', { name: shelf.byId.get(newIn)?.name ?? '' }) : t('新建文件夹')} aria-label={t('新建文件夹')} onClick={startNaming}>
					<FolderPlus aria-hidden className="size-4" strokeWidth={1.75} />
				</button>
			</div>
			<nav
				id="chat-list"
				ref={scroller}
				aria-label={t('对话列表')}
				className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-px pb-8"
				hidden={hidden}
				onScroll={scrolled}
				onPointerOver={looking?.onPointerOver}
				onPointerLeave={looking?.onPointerLeave}
				onContextMenu={(event) => {
					if (event.target !== event.currentTarget && !(event.target as HTMLElement).classList.contains('chat-level')) return;
					event.preventDefault();
					showContextMenu([
						{ label: t('新建对话'), icon: Plus, action: newChat },
						...(canNameFolder && !archivedHere ? [{ label: t('新建文件夹'), icon: FolderPlus, action: startNaming }] : []),
					], { x: event.clientX, y: event.clientY });
				}}
			>
				<div
					key={filtering ? 'found' : placeKey(here)}
					ref={listBox}
					role="tree"
					aria-label={filtering ? t('找到的对话') : crumbs.at(-1)!.name}
					aria-multiselectable
					data-place={filtering ? 'found' : placeKey(here)}
					className={cn('chat-level flex flex-col', filtering && 'chat-found', !filtering && slide && `chat-level-from-${slide}`)}
					onKeyDown={keyDown}
				>
					{windowed && <div aria-hidden className="flex-none" style={{ height: offsets[first] }} />}
					{rows.slice(first, last).map((row, at) => line(row, first + at))}
					{windowed && <div aria-hidden className="flex-none" style={{ height: offsets.at(-1)! - offsets[last]! }} />}
				</div>
				{filtering && !found?.folders.length && !found?.chats.length && <p className="mx-2 mt-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到')}</p>}
				{empty && <p className="chat-list-empty mx-2 mt-0.5 mb-1.5 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('还没有对话。＋ 开一个，或在右边的 AI 面板里说话')}</p>}
			</nav>
			{picker && <ChatFolderPicker ids={picker.ids} at={picker.at} library={library} onClose={() => setPicker(null)} onPicked={() => setSelected([])} />}
		</>
	);
}

/** Where the AI would put a conversation (先问我), when it asks: the question, and the folder in words. */
function suggestionOf(library: ChatLibraryShown | null, chat: Conversation): { why?: string; where: string } | null {
	const placed = library?.chats[chat.id];
	const suggest = placed?.suggest && !placed.archived ? placed.suggest : null;
	if (!suggest) return null;
	const where = suggest.folder ? (library?.folders.find((folder) => folder.id === suggest.folder)?.name ?? null) : suggest.newFolder ? t('新文件夹「{name}」', { name: suggest.newFolder.name }) : null;
	return where ? { why: suggest.why, where } : null;
}

/**
 * A conversation's 子 AI, at the end of its line: their logos one over another (three at most, then how many more);
 * the most urgent of where they are as a dot. Opened from the 「N 个子 AI」 card in the conversation.
 */
function TeamLogos({ chats, statusOf }: { chats: Conversation[]; statusOf: (chat: Conversation) => ChatStatus }) {
	const dot = folderDot(chats.map(statusOf));
	const label = t('{count} 个子 AI', { count: chats.length });
	return (
		<span className="chat-row-team relative flex flex-none items-center" data-count={chats.length} title={t('{count} 个子 AI：{names}', { count: chats.length, names: chats.map((chat) => chat.agent.name).join(', ') })} aria-label={label}>
			{chats.slice(0, 3).map((chat, at) => (
				<span key={chat.id} className={cn('chat-team-logo grid place-items-center rounded-[4px] bg-(--retainnote-sidebar) p-px', at > 0 && '-ml-1.5')}>
					<AgentLogo id={chat.agent.id} name={chat.agent.name} className="chat-row-agent" />
				</span>
			))}
			{chats.length > 3 && <span className="ml-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">+{chats.length - 3}</span>}
			{dot && dot !== 'working' && <span aria-label={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-team-dot absolute -top-0.5 -right-0.5 size-1.5 rounded-full', dot === 'attention' && 'bg-(--warning)', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />}
		</span>
	);
}

/** A name typed in place: Enter or leaving keeps it, Escape gives it up (null). */
function NameInput({ initial, label, className, onDone }: { initial: string; label: string; className?: string; onDone(name: string | null): void }) {
	const [value, setValue] = useState(initial);
	const done = useRef(false);
	const finish = (name: string | null) => {
		if (done.current) return;
		done.current = true;
		onDone(name);
	};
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
			autoFocus
			value={value}
			aria-label={label}
			placeholder={label}
			className={cn('h-6 min-w-0 flex-1 rounded-xs bg-background px-1.5 text-(length:--retainnote-fs-ui) shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.25)] outline-none placeholder:text-muted-foreground', className)}
			onChange={(event) => setValue(event.target.value)}
			onFocus={(event) => event.currentTarget.select()}
			onBlur={(event) => {
				// The conversation the same double-click opened takes the focus a moment later (its AI panel's input): taken back.
				if (!moved.current && Date.now() - began.current < 2000) {
					const input = event.currentTarget;
					requestAnimationFrame(() => input.isConnected && input.focus());
					return;
				}
				finish(value);
			}}
			onClick={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
			onPointerDown={(event) => event.stopPropagation()}
			draggable={false}
			onDragStart={(event) => {
				event.preventDefault();
				event.stopPropagation();
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Tab') moved.current = true;
				if (event.nativeEvent.isComposing || event.keyCode === 229) return;
				if (event.key === 'Enter') {
					event.preventDefault();
					finish(value);
				} else if (event.key === 'Escape') {
					event.preventDefault();
					finish(null);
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
