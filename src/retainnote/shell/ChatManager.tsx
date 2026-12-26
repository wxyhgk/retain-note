import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Folder, FolderInput, FolderOpen, FolderPlus, LayoutGrid, List, Pin, Plus, Search, Trash2, X } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import type { ChatFolder } from '../api/library';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { keep, kept } from '../common/kept';
import { useStore } from '../common/store';
import { AgentLogo } from '../ai/logos/AgentLogo';
import { FOCUS_RING, ICON_BUTTON as ROW_ICON } from './SidebarButtons';
import { APP_KEYS, shownKey } from '../common/shortcuts';
import { ChatFolderPicker } from './ChatFolderPicker';
import {
	DEPTH_MAX,
	ROOT_PLACE,
	SORT_DEFAULT,
	activeAt,
	archivedFolder,
	boxBetween,
	crumbsOf,
	dropPlan,
	edgeScroll,
	filterShelf,
	folderDepth,
	folderKey,
	foldersAbove,
	foundRows,
	gridHits,
	gridWindow,
	lassoChoose,
	listHits,
	needingYouListed,
	offsetsOf,
	parentOf,
	placeKey,
	placeOfKey,
	placeRows,
	placeThere,
	rangeOf,
	shelve,
	sortRows,
	spokenAt,
	treeRows,
	windowOf,
	type Box,
	type Place,
	type Row,
	type Smart,
	type Sort,
	type SortBy,
} from './chat-shelf';
import { folderDot } from './chat-status';
import { Dot, NameInput, SMART, StatusWords, TOP_ICON, TOP_NAME, TeamLogos, applyDrop, chatDrag, selectionMenu, startDrag, useStatusOf, whenLong, type Dragged } from './chat-ui';
import { useActions, useShell, type ShellState } from './shell-state';

/** How 对话管理 shows a place: a list with columns, or icons. Kept in this browser, as the sort and the folders open. */
type Look = 'list' | 'icons';
const LOOK_KEY = 'retainnote.chats.manager.look';
const SORT_KEY = 'retainnote.chats.manager.sort';
const OPEN_KEY = 'retainnote.chats.manager.open';
const SORTS: SortBy[] = ['name', 'agent', 'time', 'status'];
const isSort = (value: unknown) => typeof value === 'object' && value !== null && SORTS.includes((value as Sort).by) && typeof (value as Sort).desc === 'boolean';

/** A row of the list, a tile of the icons: fixed sizes, so that thousands are drawn a window at a time without measuring. */
const ROW_H = 30;
const TILE_W = 112;
const TILE_H = 116;
/** Lists longer than this are drawn a window at a time. */
const WINDOW_FROM = 120;
/** Where the first row of the list begins (the rows' own padding), where the first tile's cell does; how far a tile is in from its cell. */
const LIST_TOP = 2;
const GRID_TOP = 8;
const GRID_LEFT = 8;
const TILE_INSET = 4;
/** In a row of the list, what is dragged to move it (its logo or icon and its name); pressed elsewhere in it, a lasso begins (as in Finder's list). */
const GRAB = '.cm-title, .cm-logo, .cm-grab';
/** How far the pointer goes before a press becomes a lasso (px). */
const LASSO_FROM = 4;

/**
 * A lasso being drawn (Finder's rubber band) or about to be: where it was pressed (in the list's own coordinates: from
 * its content's top left, so that it stays where it began as the list scrolls), where the pointer is (on the screen),
 * how it chooses (⌘ turns over, ⇧ adds), what was chosen before it; `on` once the pointer has moved far enough.
 */
type Lasso = { pointer: number; from: { x: number; y: number }; client: { x: number; y: number }; how: 'replace' | 'add' | 'toggle'; before: string[]; on: boolean; frame: number };

const COLUMN_NAMES: Record<SortBy, () => string> = { name: () => t('名称'), agent: () => t('AI'), time: () => t('修改时间'), status: () => t('状态') };
const ICON_BUTTON = `${ROW_ICON} disabled:pointer-events-none disabled:opacity-35 aria-pressed:text-foreground`;
/** A line of the tree (the left pane). */
const TREE_ROW = `group/tree flex h-7 w-full flex-none cursor-default items-center gap-1.5 rounded-sm pr-2 text-left text-(length:--retainnote-fs-ui) text-foreground outline-none select-none hover:bg-(--retainnote-hover) ${FOCUS_RING}`;
/** The place a drag would go: lit. */
const LIT = 'bg-accent shadow-[inset_0_0_0_1.5px_rgb(var(--gray-dark))] hover:bg-accent';

/**
 * 对话管理: the conversations of AI 问答 and their folders as a Finder window, in the middle in place of the
 * conversation (the author's call, 2026-12-02: the left column keeps a short list). Drawn only while it is open
 * (wiring/ai-chat.ts manageChats: ⌘⇧O, 「对话管理」 at the foot of the column, a pinned folder there).
 */
export function ChatManager() {
	const state = useShell();
	if (!state.chatManage || state.view !== 'chat') return null;
	return <Manager state={state} manage={state.chatManage} />;
}

/**
 * The window: on the left the lists above the folders (最近, 要你处理, 已归档) and the folders as a tree (its folders
 * opened and closed, kept); on the right what is in the place chosen (← →, the path, the search that finds in every
 * folder, a list with columns to sort by or icons, 新建文件夹 and ＋ there), chosen as Finder's are (a click, ⌘ and ⇧,
 * ⌘A, the arrows, a lasso drawn from empty space), opened by a double-click or Enter, dragged onto a folder (of the tree, the path, the list), their
 * menu and the bar's buttons pinning, moving, archiving, renaming and deleting them (撤销 at the foot); and how many.
 */
function Manager({ state, manage }: { state: ShellState; manage: NonNullable<ShellState['chatManage']> }) {
	const act = useActions();
	const { chats, chat: shown, chatLibrary: library, chatUndo } = state;
	const shelf = useMemo(() => shelve(chats ?? [], library), [chats, library]);
	const { statusOf, marks } = useStatusOf(shown);
	const asked = placeOfKey(manage.place) ?? ROOT_PLACE;
	const here = library ? placeThere(shelf, asked) : asked;
	const hereKey = placeKey(here);
	const archivedHere = here.kind === 'folder' && archivedFolder(shelf, here.id);

	const [look, setLook] = useState<Look>(() => (kept<Look>(LOOK_KEY, 'list', (value) => value === 'list' || value === 'icons')));
	const [sort, setSort] = useState<Sort>(() => kept<Sort>(SORT_KEY, SORT_DEFAULT, isSort));
	const [open, setOpen] = useState<Set<string>>(() => new Set(kept<string[]>(OPEN_KEY, [], Array.isArray)));
	useEffect(() => keep(LOOK_KEY, look), [look]);
	useEffect(() => keep(SORT_KEY, sort), [sort]);
	useEffect(() => keep(OPEN_KEY, [...open]), [open]);
	const [query, setQuery] = useState(manage.query ?? '');
	const [selected, setSelected] = useState<string[]>(() => (manage.select ? [manage.select] : []));
	const [cursor, setCursor] = useState<string | null>(manage.select ?? null);
	const anchor = useRef<string | null>(manage.select ?? null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [naming, setNaming] = useState(false);
	const [lit, setLit] = useState<string | null>(null);
	const [picker, setPicker] = useState<{ ids: string[]; folders: string[]; at: { x: number; y: number } } | null>(null);
	const [history, setHistory] = useState<{ back: string[]; forward: string[] }>({ back: [], forward: [] });
	const { dragged } = useStore(chatDrag);
	const scroller = useRef<HTMLDivElement>(null);
	const searchBox = useRef<HTMLInputElement>(null);
	const [view, setView] = useState({ top: 0, height: 800, width: 800 });

	const filtering = query.trim().length > 0;
	const rows = useMemo<Row[]>(() => {
		if (filtering) return foundRows(shelf, filterShelf(chats ?? [], library, query));
		return sortRows(placeRows(shelf, here, { statusOf }), sort, statusOf);
		// statusOf reads when each was seen (marks) and the one shown.
	}, [shelf, hereKey, filtering && query, sort, marks, shown]);
	const keys = useMemo(() => rows.map((row) => row.key), [rows]);
	const byKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
	const chosen = useMemo(() => selected.map((key) => byKey.get(key)).filter((row): row is Row => Boolean(row)), [selected, byKey]);
	const tree = useMemo(() => treeRows(shelf, open), [shelf, open]);
	const attention = useMemo(() => needingYouListed(shelf, statusOf).length, [shelf, marks, shown]);
	const archivedCount = useMemo(() => placeRows(shelf, { kind: 'archived' }).length, [shelf]);
	const topCount = useMemo(() => (shelf.inFolder.get(null) ?? []).filter((chat) => !library?.chats[chat.id]?.archived).length, [shelf]);

	// The place gone to (here or from elsewhere): what was chosen let go of; the history as it goes; its folders open in the tree.
	const stepping = useRef<'back' | 'forward' | null>(null);
	const lastPlace = useRef(manage.place);
	useEffect(() => {
		const was = lastPlace.current;
		if (was === manage.place) return;
		lastPlace.current = manage.place;
		const step = stepping.current;
		stepping.current = null;
		setHistory((then) => (step === 'back' ? { back: then.back.slice(0, -1), forward: [was, ...then.forward] } : step === 'forward' ? { back: [...then.back, was], forward: then.forward.slice(1) } : { back: [...then.back, was].slice(-50), forward: [] }));
		setSelected([]);
		setCursor(null);
		setRenaming(null);
		setNaming(false);
		if (scroller.current) scroller.current.scrollTop = 0;
	}, [manage.place]);
	useEffect(() => {
		const above = foldersAbove(shelf, here);
		if (above.some((id) => !open.has(id))) setOpen((was) => new Set([...was, ...above]));
	}, [hereKey, shelf]);
	// Asked for from elsewhere (「全部 N 个结果」, 在对话管理中显示): the words found, the row chosen and brought into sight.
	const reveal = useRef<string | null>(manage.select ?? null);
	const firstAsk = useRef(manage.asked);
	useEffect(() => {
		if (firstAsk.current === manage.asked) return;
		firstAsk.current = manage.asked;
		if (manage.query !== undefined) setQuery(manage.query);
		if (manage.select) {
			setSelected([manage.select]);
			setCursor(manage.select);
			anchor.current = manage.select;
			reveal.current = manage.select;
		}
	}, [manage.asked]);
	// Those chosen that are gone (moved away, deleted) let go of.
	useEffect(() => {
		setSelected((was) => (was.some((key) => !byKey.has(key)) ? was.filter((key) => byKey.has(key)) : was));
	}, [byKey]);
	// The keys here at once (the list, unless the words were asked for).
	useEffect(() => {
		if (manage.query) searchBox.current?.focus();
		else scroller.current?.focus({ preventScroll: true });
	}, []);

	// The scroller's size and place: the window of a long list, the tiles across.
	useLayoutEffect(() => {
		const box = scroller.current;
		if (!box) return;
		const measure = () => setView({ top: box.scrollTop, height: box.clientHeight || 800, width: box.clientWidth || 800 });
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, [look]);
	const scrolling = useRef(0);
	function scrolled(): void {
		if (scrolling.current) return;
		scrolling.current = requestAnimationFrame(() => {
			scrolling.current = 0;
			const box = scroller.current;
			if (box) setView({ top: box.scrollTop, height: box.clientHeight || 800, width: box.clientWidth || 800 });
		});
	}
	const across = Math.max(1, Math.floor((view.width - 16) / TILE_W));
	const offsets = useMemo(() => offsetsOf(rows.map(() => ROW_H)), [rows]);
	const windowed = rows.length > WINDOW_FROM;
	const [first, last] = !windowed ? [0, rows.length] : look === 'list' ? windowOf(offsets, view.top, view.height) : gridWindow(rows.length, across, TILE_H, view.top - 8, view.height);

	/** Row `key` scrolled into sight. */
	function bringIntoSight(key: string): void {
		const box = scroller.current;
		const index = keys.indexOf(key);
		if (!box || index < 0) return;
		const top = look === 'list' ? index * ROW_H : 8 + Math.floor(index / across) * TILE_H;
		const height = look === 'list' ? ROW_H : TILE_H;
		if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 4);
		else if (top + height > box.scrollTop + box.clientHeight) box.scrollTop = top + height - box.clientHeight + 4;
		keepTop.current = box.scrollTop;
		setView({ top: box.scrollTop, height: box.clientHeight || 800, width: box.clientWidth || 800 });
	}
	/**
	 * Where bringIntoSight scrolled to, kept once the window of rows is drawn there: WebKit (the Mac app's) moves it back
	 * as the rows drawn change under it (End in a long list stopped some forty rows short of the last).
	 */
	const keepTop = useRef<number | null>(null);
	useLayoutEffect(() => {
		const want = keepTop.current;
		const box = scroller.current;
		if (want === null || !box) return;
		keepTop.current = null;
		if (Math.abs(box.scrollTop - want) > 1) box.scrollTop = want;
	});
	useLayoutEffect(() => {
		const key = reveal.current;
		if (!key || !byKey.has(key)) return;
		reveal.current = null;
		bringIntoSight(key);
	});

	// ----- Going places.

	function go(to: Place, select?: string): void {
		if (filtering) setQuery('');
		act.manageChats({ place: placeKey(to), ...(select ? { select } : {}) });
	}
	function back(): void {
		const to = history.back.at(-1);
		if (!to) return;
		stepping.current = 'back';
		act.manageChats({ place: to });
	}
	function forward(): void {
		const to = history.forward[0];
		if (!to) return;
		stepping.current = 'forward';
		act.manageChats({ place: to });
	}
	/** Up a level: the folder come out of chosen there. */
	function up(): void {
		const to = parentOf(shelf, here);
		if (to) go(to, here.kind === 'folder' ? folderKey(here.id) : undefined);
	}
	/** A row opened: a folder gone into, a conversation shown (对话管理 closes). */
	function openRow(row: Row): void {
		if (row.kind === 'folder') go({ kind: 'folder', id: row.folder.id });
		else act.openChat(row.chat.id);
	}

	// ----- Choosing.

	function choose(key: string, how: { toggle?: boolean; range?: boolean } = {}): void {
		setCursor(key);
		if (how.range) {
			setSelected(rangeOf(keys, anchor.current ?? key, key));
			return;
		}
		anchor.current = key;
		if (how.toggle) setSelected((was) => (was.includes(key) ? was.filter((each) => each !== key) : [...was, key]));
		else setSelected([key]);
	}
	function clickRow(event: MouseEvent, row: Row): void {
		if (renaming === row.key) return;
		choose(row.key, { toggle: event.metaKey || event.ctrlKey, range: event.shiftKey });
		scroller.current?.focus({ preventScroll: true });
	}

	/** The rows chosen as conversations and folders. */
	const split = (list: Row[]) => ({ chats: list.flatMap((row) => (row.kind === 'chat' ? [row.chat] : [])), folders: list.flatMap((row) => (row.kind === 'folder' ? [row.folder] : [])) });
	const ids = (list: Row[]): Dragged => {
		const { chats: c, folders: f } = split(list);
		return { chats: c.map((chat) => chat.id), folders: f.map((folder) => folder.id) };
	};

	function removeChosen(list: Row[] = chosen): void {
		const { chats: c, folders: f } = split(list);
		if (c.length) act.deleteChats(c);
		if (f.length) void act.removeChatFolder(f);
		setSelected([]);
	}
	function pinChosen(list: Row[] = chosen): void {
		const { chats: c, folders: f } = split(list);
		const all = c.every((chat) => library?.chats[chat.id]?.pinned) && f.every((folder) => folder.pinned);
		if (c.length) void act.placeChats(c.map((chat) => chat.id), { pinned: !all });
		for (const folder of f) void act.changeChatFolder(folder.id, { pinned: !all });
	}
	function archiveChosen(list: Row[] = chosen): void {
		const { chats: c, folders: f } = split(list);
		const all = c.every((chat) => library?.chats[chat.id]?.archived) && f.every((folder) => folder.archived);
		if (c.length) void act.placeChats(c.map((chat) => chat.id), { archived: !all });
		for (const folder of f) void act.changeChatFolder(folder.id, { archived: !all });
		setSelected([]);
	}
	function moveChosen(at: { x: number; y: number }, list: Row[] = chosen): void {
		const { chats: c, folders: f } = ids(list);
		if (c.length || f.length) setPicker({ ids: c, folders: f, at });
	}
	const pointOf = (element: HTMLElement) => {
		const box = element.getBoundingClientRect();
		return { x: box.left, y: box.bottom + 2 };
	};

	function rowMenu(event: MouseEvent, row: Row): void {
		event.preventDefault();
		const list = selected.includes(row.key) ? chosen : [row];
		if (!selected.includes(row.key)) choose(row.key);
		const { chats: c, folders: f } = split(list);
		const at = { x: event.clientX, y: event.clientY };
		const lone = list.length === 1 ? list[0]! : null;
		showContextMenu(
			selectionMenu({
				chats: c,
				folders: f,
				library,
				act,
				open: lone ? () => openRow(lone) : undefined,
				rename: lone ? () => setRenaming(lone.key) : undefined,
				move: () => moveChosen(at, list),
				erases: true,
				newIn: lone?.kind === 'folder' && !archivedFolder(shelf, lone.folder.id) ? () => act.newChatIn(lone.folder.id) : undefined,
				done: () => setSelected([]),
			}),
			at,
		);
	}
	function placeMenu(event: MouseEvent): void {
		if ((event.target as HTMLElement).closest('[data-key]')) return;
		event.preventDefault();
		setSelected([]);
		const items: MenuItem[] = [{ label: t('新建对话'), icon: Plus, action: () => act.newChat() }];
		if (canNameFolder) items.push({ label: t('新建文件夹'), icon: FolderPlus, action: () => setNaming(true) });
		showContextMenu(items, { x: event.clientX, y: event.clientY });
	}

	// ----- Names.

	/** The folder new things go in: the one shown (not an archived one); at the top otherwise. */
	const newIn = here.kind === 'folder' && shelf.byId.has(here.id) && !archivedHere ? here.id : null;
	const canNameFolder = !filtering && (here.kind === 'root' || (newIn !== null && folderDepth(shelf.folders, newIn) < DEPTH_MAX));
	function renamed(row: Row, typed: string | null): void {
		setRenaming(null);
		scroller.current?.focus({ preventScroll: true });
		const name = typed?.trim();
		if (!name) return;
		if (row.kind === 'chat') act.renameChat(row.chat, name);
		else if (name !== row.folder.name) void act.changeChatFolder(row.folder.id, { name });
	}
	function named(typed: string | null): void {
		setNaming(false);
		scroller.current?.focus({ preventScroll: true });
		const name = typed?.trim();
		if (!name) return;
		void act.addChatFolder(name, newIn).then((made) => {
			if (!made) return;
			const key = folderKey(made.id);
			setSelected([key]);
			setCursor(key);
			anchor.current = key;
			reveal.current = key;
		});
	}

	// ----- Dragging.

	const springTimer = useRef(0);
	useEffect(() => {
		if (!dragged) {
			window.clearTimeout(springTimer.current);
			setLit(null);
		}
	}, [dragged]);
	/** The handlers of a place things can be dropped on: lit while over it; `held` done after a while there. */
	function dropOn(key: string, target: Place, held?: () => void) {
		const takes = () => {
			const now = chatDrag.get().dragged;
			return now && dropPlan(library, now, target) ? now : null;
		};
		return {
			onDragOver: (event: DragEvent) => {
				if (!takes()) return;
				event.preventDefault();
				event.stopPropagation();
				if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
				if (lit === key) return;
				setLit(key);
				window.clearTimeout(springTimer.current);
				if (held) springTimer.current = window.setTimeout(held, 800);
			},
			onDragLeave: (event: DragEvent) => {
				if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
				if (lit !== key) return;
				setLit(null);
				window.clearTimeout(springTimer.current);
			},
			onDrop: (event: DragEvent) => {
				const now = takes();
				if (!now) return;
				event.preventDefault();
				event.stopPropagation();
				window.clearTimeout(springTimer.current);
				setLit(null);
				setSelected([]);
				applyDrop(act, library, now, target);
			},
		};
	}
	function dragRow(event: DragEvent, row: Row): void {
		// Pressed where a lasso begins (a row's blank part): drawn, not dragged.
		if (lasso.current) {
			event.preventDefault();
			return;
		}
		const list = selected.includes(row.key) ? chosen : [row];
		const names = list.map((each) => (each.kind === 'folder' ? each.folder.name : each.chat.title || t('新对话')));
		startDrag(event, ids(list), names);
	}
	const isDragged = (row: Row) => Boolean(dragged && (row.kind === 'chat' ? dragged.chats.includes(row.chat.id) : dragged.folders.includes(row.folder.id)));

	// ----- The lasso: pressed on empty space (between the tiles, below the rows, a row's blank part) and dragged, a
	// rectangle; what it touches chosen as it goes, the list scrolling itself near its top and bottom. What it touches is
	// worked out from where the rows and tiles are (chat-shelf.ts listHits, gridHits), not from what is drawn: those
	// scrolled out of sight (a long list draws a window of it) are in too.

	const lasso = useRef<Lasso | null>(null);
	const [band, setBand] = useState<Box | null>(null);
	/** The click a lasso's release makes: not a click on empty space (which lets go of what is chosen). */
	const swallowClick = useRef(false);
	/** The lasso drawn again where the pointer is now (the latest of what is here: also called from the scrolling's frames). */
	const drawLasso = useRef<() => void>(() => {});
	drawLasso.current = () => {
		const now = lasso.current;
		const box = scroller.current;
		if (!now?.on || !box) return;
		const icons = look === 'icons';
		const height = !keys.length ? box.clientHeight : icons ? GRID_TOP * 2 + Math.ceil(keys.length / across) * TILE_H : LIST_TOP * 2 + keys.length * ROW_H;
		const at = inList(now.client.x, now.client.y);
		const to = { x: Math.max(0, Math.min(box.clientWidth, at.x)), y: Math.max(0, Math.min(Math.max(height, box.clientHeight), at.y)) };
		const area = boxBetween(now.from, to);
		setBand((was) => (was && was.left === area.left && was.top === area.top && was.right === area.right && was.bottom === area.bottom ? was : area));
		const hits = icons ? gridHits(keys.length, across, { width: TILE_W, height: TILE_H }, TILE_INSET, { left: GRID_LEFT, top: GRID_TOP }, area).map((index) => keys[index]!) : keys.slice(...listHits(keys.length, ROW_H, LIST_TOP, area));
		const next = lassoChoose(keys, now.before, hits, now.how);
		setSelected((was) => (was.length === next.length && was.every((key, index) => key === next[index]) ? was : next));
		if (hits.length) {
			const upward = to.y < now.from.y;
			setCursor(upward ? hits[0]! : hits.at(-1)!);
			if (now.how === 'replace') anchor.current = upward ? hits.at(-1)! : hits[0]!;
		}
	};
	/** A point on the screen in the list's own coordinates. */
	function inList(x: number, y: number): { x: number; y: number } {
		const box = scroller.current!;
		const rect = box.getBoundingClientRect();
		return { x: x - rect.left - box.clientLeft + box.scrollLeft, y: y - rect.top - box.clientTop + box.scrollTop };
	}
	function lassoPress(event: PointerEvent<HTMLDivElement>): void {
		swallowClick.current = false;
		const box = scroller.current;
		const target = event.target as HTMLElement;
		// The mouse's (and a pen's) left button; a finger scrolls. Not on the scrollbar, a name typed, a row's name or logo
		// or a tile (dragged to move them); ctrl-click on a Mac is a right-click.
		if (!box || event.button !== 0 || event.pointerType === 'touch' || renaming || lasso.current?.on) return;
		if (event.ctrlKey && !event.metaKey && /Mac/u.test(navigator.platform)) return;
		if (target.closest('input, button, textarea')) return;
		const rect = box.getBoundingClientRect();
		if (event.clientX >= rect.left + box.clientLeft + box.clientWidth || event.clientY >= rect.top + box.clientTop + box.clientHeight) return;
		if (target.closest('[data-key]') && (look === 'icons' || target.closest(GRAB))) return;
		// No words chosen, no drag of the row begun; the keys here.
		event.preventDefault();
		box.focus({ preventScroll: true });
		const how = event.metaKey || event.ctrlKey ? 'toggle' : event.shiftKey ? 'add' : 'replace';
		const pressed: Lasso = { pointer: event.pointerId, from: inList(event.clientX, event.clientY), client: { x: event.clientX, y: event.clientY }, how, before: selected, on: false, frame: 0 };
		lasso.current = pressed;
		// Let go before it became a lasso (wherever: no capture yet, so that a click on a row's blank part is the row's): forgotten.
		const forget = (up: globalThis.PointerEvent) => {
			if (up.pointerId !== pressed.pointer) return;
			window.removeEventListener('pointerup', forget, true);
			window.removeEventListener('pointercancel', forget, true);
			if (lasso.current === pressed && !pressed.on) lasso.current = null;
		};
		window.addEventListener('pointerup', forget, true);
		window.addEventListener('pointercancel', forget, true);
	}
	function lassoMove(event: PointerEvent<HTMLDivElement>): void {
		const now = lasso.current;
		if (!now || event.pointerId !== now.pointer) return;
		now.client = { x: event.clientX, y: event.clientY };
		if (!now.on) {
			const at = inList(event.clientX, event.clientY);
			if (Math.hypot(at.x - now.from.x, at.y - now.from.y) < LASSO_FROM) return;
			now.on = true;
			try {
				event.currentTarget.setPointerCapture(event.pointerId);
			} catch {
				// Released already: the lasso ends with it.
			}
			// Near the top or bottom (or past them): the list scrolls itself, the lasso growing with it.
			const frame = () => {
				const box = scroller.current;
				if (lasso.current !== now || !box) return;
				const rect = box.getBoundingClientRect();
				const step = edgeScroll(now.client.y, rect.top + box.clientTop, rect.top + box.clientTop + box.clientHeight);
				if (step) {
					const was = box.scrollTop;
					box.scrollTop = was + step;
					if (box.scrollTop !== was) drawLasso.current();
				}
				now.frame = requestAnimationFrame(frame);
			};
			now.frame = requestAnimationFrame(frame);
		}
		drawLasso.current();
	}
	function lassoEnd(event: PointerEvent<HTMLDivElement>): void {
		const now = lasso.current;
		if (!now || event.pointerId !== now.pointer) return;
		lasso.current = null;
		cancelAnimationFrame(now.frame);
		if (!now.on) return;
		setBand(null);
		if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
		// The click that follows the release (when one does) is the lasso's, not one on empty space.
		if (event.type === 'pointerup') {
			swallowClick.current = true;
			setTimeout(() => {
				swallowClick.current = false;
			}, 0);
		}
	}
	useEffect(() => () => cancelAnimationFrame(lasso.current?.frame ?? 0), []);

	// ----- Keys.

	function keyDown(event: KeyboardEvent<HTMLDivElement>): void {
		if (event.nativeEvent.isComposing || renaming || (event.target as HTMLElement).closest('input')) return;
		const meta = event.metaKey || event.ctrlKey;
		const at = cursor ? keys.indexOf(cursor) : -1;
		const move = (to: number) => {
			if (!keys.length) return;
			const key = keys[Math.max(0, Math.min(keys.length - 1, to))]!;
			choose(key, { range: event.shiftKey });
			if (!event.shiftKey) anchor.current = key;
			bringIntoSight(key);
		};
		const step = (by: number) => move(at < 0 ? (by > 0 ? 0 : keys.length - 1) : at + by);
		const cursorRow = cursor ? byKey.get(cursor) : undefined;
		let done = true;
		if (meta && event.key === 'ArrowUp') up();
		else if (meta && event.key === 'ArrowDown') {
			if (cursorRow) openRow(cursorRow);
		} else if (meta && event.key.toLowerCase() === 'a') {
			setSelected(keys);
		} else if (event.key === 'ArrowDown') step(look === 'icons' ? across : 1);
		else if (event.key === 'ArrowUp') step(look === 'icons' ? -across : -1);
		else if (event.key === 'ArrowRight') {
			if (look === 'icons') step(1);
			else if (cursorRow?.kind === 'folder') openRow(cursorRow);
		} else if (event.key === 'ArrowLeft') {
			if (look === 'icons') step(-1);
			else up();
		} else if (event.key === 'Home') move(0);
		else if (event.key === 'End') move(keys.length - 1);
		else if (event.key === 'Enter') {
			if (cursorRow) openRow(cursorRow);
		} else if (event.key === 'F2') {
			if (cursorRow) setRenaming(cursorRow.key);
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			if (chosen.length) removeChosen();
		} else if (event.key === 'Escape' && selected.length) setSelected([]);
		else if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && cursorRow) {
			const element = scroller.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(cursorRow.key)}"]`);
			const box = element?.getBoundingClientRect();
			if (box) rowMenu({ preventDefault() {}, clientX: box.left + 24, clientY: box.bottom } as unknown as MouseEvent, cursorRow);
		} else done = false;
		if (done) {
			event.preventDefault();
			event.stopPropagation();
		}
	}
	/** The keys of the whole window: ⌘[ ⌘] back and forward, ⌘↑ up, Escape back to the conversation. */
	function windowKeys(event: KeyboardEvent<HTMLDivElement>): void {
		if (event.nativeEvent.isComposing || event.defaultPrevented) return;
		const meta = event.metaKey || event.ctrlKey;
		if (meta && !event.shiftKey && (event.key === '[' || event.key === ']')) {
			event.preventDefault();
			if (event.key === '[') back();
			else forward();
		} else if (meta && event.key === 'ArrowUp' && !(event.target as HTMLElement).closest('input')) {
			event.preventDefault();
			up();
		} else if (event.key === 'Escape' && !(event.target as HTMLElement).closest('input')) {
			event.preventDefault();
			act.manageChats(null);
		}
	}

	// ----- Drawn.

	const crumbs = here.kind === 'root' || here.kind === 'folder' ? crumbsOf(shelf, here).map((crumb) => ({ place: crumb.place, name: crumb.name ?? TOP_NAME() })) : [{ place: here, name: SMART[here.kind as Smart].name() }];
	const placeName = crumbs.at(-1)!.name;

	function crumb(at: { place: Place; name: string }, index: number): ReactNode {
		const key = `crumb:${placeKey(at.place)}`;
		const current = index === crumbs.length - 1;
		const takes = at.place.kind === 'root' || at.place.kind === 'folder' || at.place.kind === 'archived';
		return (
			<button
				key={key}
				type="button"
				data-crumb={placeKey(at.place)}
				aria-current={current ? 'location' : undefined}
				title={at.name}
				{...(takes && !current ? dropOn(key, at.place, () => go(at.place)) : {})}
				onClick={() => !current && go(at.place)}
				className={cn('cm-crumb h-7 min-w-0 truncate rounded-sm px-1.5 text-left text-(length:--retainnote-fs-ui) outline-none hover:bg-(--retainnote-hover)', FOCUS_RING, current ? 'flex-[0_1_auto] font-medium text-foreground' : 'max-w-[140px] flex-[0_100_auto] text-muted-foreground hover:text-foreground', lit === key && LIT)}
			>
				{at.name}
			</button>
		);
	}
	function path(): ReactNode {
		const folded = crumbs.length > 4;
		const shownCrumbs = folded ? [crumbs[0]!, null, ...crumbs.slice(-2)] : crumbs;
		const hidden = folded ? crumbs.slice(1, -2) : [];
		const parts: ReactNode[] = [];
		shownCrumbs.forEach((each, index) => {
			if (index) parts.push(<ChevronRight key={`sep:${index}`} aria-hidden className="size-3.5 flex-none text-muted-foreground/60" />);
			if (each) parts.push(crumb(each, crumbs.indexOf(each)));
			else
				parts.push(
					<button key="more" type="button" className="cm-crumb-more h-7 flex-none rounded-sm px-1.5 text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground" data-tip={hidden.map((each) => each.name).join(' / ')} aria-label={t('上层文件夹')} aria-haspopup="menu" onClick={(event) => showContextMenu(hidden.map((each) => ({ label: each.name, icon: Folder, action: () => go(each.place) })), event.currentTarget)}>
						…
					</button>,
				);
		});
		return parts;
	}

	/** A line of the left pane: one of the lists above the folders, the top, or a folder of the tree. */
	function paneRow({ key, place, icon: Icon, name, count, depth = 0, kids, isOpen, dot, folder }: { key: string; place: Place; icon: typeof Folder; name: string; count?: number; depth?: number; kids?: boolean; isOpen?: boolean; dot?: ReturnType<typeof folderDot>; folder?: ChatFolder }): ReactNode {
		const current = !filtering && placeKey(place) === hereKey;
		const takes = place.kind === 'root' || place.kind === 'folder' || place.kind === 'archived';
		const toggle = () => setOpen((was) => {
			const next = new Set(was);
			if (next.has(folder!.id)) next.delete(folder!.id);
			else next.add(folder!.id);
			return next;
		});
		return (
			<div
				key={key}
				role="treeitem"
				tabIndex={current ? 0 : -1}
				aria-selected={current}
				aria-expanded={kids ? Boolean(isOpen) : undefined}
				aria-level={depth + 1}
				data-pane={placeKey(place)}
				draggable={Boolean(folder)}
				onDragStart={folder ? (event) => startDrag(event, { chats: [], folders: [folder.id] }, [folder.name]) : undefined}
				{...(takes ? dropOn(key, place, folder && kids && !isOpen ? toggle : undefined) : {})}
				onClick={() => go(place)}
				onContextMenu={(event) => {
					if (!folder) return;
					event.preventDefault();
					showContextMenu(
						selectionMenu({
							chats: [],
							folders: [folder],
							library,
							act,
							open: () => go(place),
							newIn: () => act.newChatIn(folder.id),
							move: () => setPicker({ ids: [], folders: [folder.id], at: { x: event.clientX, y: event.clientY } }),
						}),
						{ x: event.clientX, y: event.clientY },
					);
				}}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						go(place);
					} else if (folder && kids && (event.key === 'ArrowRight' || event.key === 'ArrowLeft') && isOpen === (event.key === 'ArrowLeft')) {
						event.preventDefault();
						toggle();
					} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						const all = [...(event.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
						all[all.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
					}
				}}
				style={{ paddingLeft: 6 + depth * 14 }}
				className={cn(TREE_ROW, current && 'bg-accent font-medium hover:bg-accent', lit === key && LIT, folder && dragged?.folders.includes(folder.id) && 'opacity-50')}
			>
				{depth > 0 ? (
					<span
						aria-hidden
						className={cn('grid size-4 flex-none place-items-center rounded-xs text-muted-foreground hover:text-foreground', !kids && 'invisible')}
						onClick={(event) => {
							event.stopPropagation();
							toggle();
						}}
					>
						<ChevronRight className={cn('cm-disclosure size-3.5 transition-transform', isOpen && 'rotate-90')} />
					</span>
				) : null}
				<Icon aria-hidden className="size-4 flex-none text-muted-foreground" strokeWidth={1.75} />
				<span className="min-w-0 flex-1 truncate">{name}</span>
				<Dot dot={dot ?? null} />
				{count !== undefined && count > 0 && <span className={cn('cm-pane-count flex-none text-(length:--retainnote-fs-caption) tabular-nums', place.kind === 'attention' ? 'font-medium text-foreground' : 'text-muted-foreground')}>{count}</span>}
			</div>
		);
	}

	/** The cells of a row of the list. */
	function listRow(row: Row, index: number): ReactNode {
		const key = row.key;
		const isChosen = selected.includes(key);
		const naming = renaming === key;
		const common = {
			key,
			id: `cm-${key}`,
			role: 'option',
			'aria-selected': isChosen,
			'data-key': key,
			'data-index': index,
			draggable: !naming,
			onDragStart: (event: DragEvent) => dragRow(event, row),
			onClick: (event: MouseEvent) => clickRow(event, row),
			onDoubleClick: (event: MouseEvent) => !naming && !event.metaKey && !event.shiftKey && openRow(row),
			onContextMenu: (event: MouseEvent) => rowMenu(event, row),
		};
		const cell = 'flex-none truncate text-(length:--retainnote-fs-caption) text-muted-foreground';
		if (row.kind === 'folder') {
			const { folder } = row;
			return (
				<div
					{...common}
					{...(archivedFolder(shelf, folder.id) && !archivedHere && here.kind !== 'archived' ? {} : dropOn(key, { kind: 'folder', id: folder.id }, () => go({ kind: 'folder', id: folder.id })))}
					data-folder={folder.id}
					data-in={folder.parent ?? undefined}
					className={cn('cm-row cm-folder-row flex h-[30px] cursor-default items-center gap-3 rounded-sm px-2 select-none hover:bg-(--retainnote-hover)', isChosen && 'bg-accent hover:bg-accent', key === cursor && 'cm-cursor', lit === key && LIT, isDragged(row) && 'opacity-50')}
				>
					<span className="flex min-w-0 flex-1 items-center gap-2">
						<Folder aria-hidden className="cm-grab size-4 flex-none text-muted-foreground" strokeWidth={1.75} />
						{naming ? (
							<NameInput initial={folder.name} label={t('文件夹的名字')} className="cm-name" onDone={(name) => renamed(row, name)} />
						) : (
							<span className="cm-title min-w-0 truncate text-(length:--retainnote-fs-ui)">{folder.name}</span>
						)}
						{!naming && row.count > 0 && <span className="cm-count flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{row.count}</span>}
						{!naming && folder.pinned && <Pin aria-label={t('置顶')} className="size-3 flex-none text-muted-foreground" />}
						{!naming && row.path && <span className="cm-path min-w-0 truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{row.path}</span>}
					</span>
					<span className={cn(cell, 'cm-col-agent w-24 @max-[560px]:hidden')} />
					<span className={cn(cell, 'cm-col-time w-28 tabular-nums')}>{whenLong(activeAt(row))}</span>
					<span className="cm-col-status flex w-24 flex-none items-center">
						<Dot dot={folderDot(row.inside.map(statusOf))} />
					</span>
				</div>
			);
		}
		const { chat } = row;
		const status = statusOf(chat);
		const team = shelf.under.get(chat.id) ?? [];
		const pinned = library?.chats[chat.id]?.pinned;
		return (
			<div
				{...common}
				data-chat={chat.id}
				data-in={library?.chats[chat.id]?.folder ?? undefined}
				title={[chat.title || t('新对话'), row.path].filter(Boolean).join(' · ')}
				className={cn('cm-row cm-chat-row flex h-[30px] cursor-default items-center gap-3 rounded-sm px-2 select-none hover:bg-(--retainnote-hover)', isChosen && 'bg-accent hover:bg-accent', key === cursor && 'cm-cursor', chat.id === shown && 'cm-shown', isDragged(row) && 'opacity-50')}
			>
				<span className="flex min-w-0 flex-1 items-center gap-2">
					<AgentLogo id={chat.agent.id} name={chat.agent.name} className="cm-logo" />
					{naming ? (
						<NameInput initial={chat.title || t('新对话')} label={t('对话的新名字')} className="cm-name" onDone={(name) => renamed(row, name)} />
					) : (
						<span className="cm-title min-w-0 truncate text-(length:--retainnote-fs-ui)">{chat.title || t('新对话')}</span>
					)}
					{!naming && pinned && <Pin aria-label={t('置顶')} className="size-3 flex-none text-muted-foreground" />}
					{!naming && team.length > 0 && <TeamLogos chats={team} statusOf={statusOf} />}
					{!naming && row.path && <span className="cm-path min-w-0 truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{row.archived ? t('{path} · 已归档', { path: row.path }) : row.path}</span>}
					{!naming && !row.path && row.archived && here.kind !== 'archived' && <span className="cm-path flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('已归档')}</span>}
				</span>
				<span className={cn(cell, 'cm-col-agent w-24 @max-[560px]:hidden')}>{chat.agent.name}</span>
				<span className={cn(cell, 'cm-col-time w-28 tabular-nums')}>{whenLong(spokenAt(chat))}</span>
				<span className="cm-col-status flex w-24 flex-none items-center">{status && <StatusWords status={status} />}</span>
			</div>
		);
	}

	/** A tile of the icons. */
	function tile(row: Row, index: number): ReactNode {
		const key = row.key;
		const isChosen = selected.includes(key);
		const naming = renaming === key;
		const folder = row.kind === 'folder' ? row.folder : null;
		const chat = row.kind === 'chat' ? row.chat : null;
		const status = chat ? statusOf(chat) : null;
		const dot = row.kind === 'folder' ? folderDot(row.inside.map(statusOf)) : null;
		const time = row.kind === 'folder' ? activeAt(row) : spokenAt(row.chat);
		return (
			<div
				key={key}
				id={`cm-${key}`}
				role="option"
				aria-selected={isChosen}
				data-key={key}
				data-index={index}
				data-folder={folder?.id}
				data-chat={chat?.id}
				draggable={!naming}
				onDragStart={(event) => dragRow(event, row)}
				onClick={(event) => clickRow(event, row)}
				onDoubleClick={(event) => !naming && !event.metaKey && !event.shiftKey && openRow(row)}
				onContextMenu={(event) => rowMenu(event, row)}
				{...(folder && !(archivedFolder(shelf, folder.id) && !archivedHere && here.kind !== 'archived') ? dropOn(key, { kind: 'folder', id: folder.id }, () => go({ kind: 'folder', id: folder.id })) : {})}
				title={chat ? [chat.title || t('新对话'), chat.agent.name, row.path].filter(Boolean).join(' · ') : folder!.name}
				style={{ width: TILE_W - 8, height: TILE_H - 8 }}
				className={cn('cm-tile relative flex cursor-default flex-col items-center gap-1 rounded-md px-1.5 pt-2.5 pb-1.5 text-center select-none hover:bg-(--retainnote-hover)', isChosen && 'bg-accent hover:bg-accent', key === cursor && 'cm-cursor', lit === key && LIT, isDragged(row) && 'opacity-50')}
			>
				<span className="relative grid size-11 flex-none place-items-center">
					{folder ? <Folder aria-hidden className="size-10 text-muted-foreground" strokeWidth={1.25} /> : <span className="grid size-10 place-items-center rounded-lg bg-(--retainnote-hover)"><AgentLogo id={chat!.agent.id} name={chat!.agent.name} className="cm-tile-logo" /></span>}
					{(status && status !== 'working') || dot ? <span className="absolute -top-0.5 -right-0.5">{status ? <span data-status={status} className={cn('block size-2 rounded-full ring-2 ring-background', status === 'failed' ? 'bg-destructive' : status === 'unseen' ? 'bg-foreground/80' : 'bg-(--warning)')} title={undefined} /> : <Dot dot={dot} className="ring-2 ring-background" />}</span> : null}
				</span>
				{naming ? (
					<NameInput initial={folder?.name ?? (chat!.title || t('新对话'))} label={folder ? t('文件夹的名字') : t('对话的新名字')} className="cm-name w-full text-center" onDone={(name) => renamed(row, name)} />
				) : (
					<span className="cm-title line-clamp-2 w-full text-(length:--retainnote-fs-caption) leading-4 break-words text-foreground">{folder?.name ?? (chat!.title || t('新对话'))}</span>
				)}
				<span className="w-full truncate text-(length:--retainnote-fs-caption) leading-4 text-muted-foreground tabular-nums">{row.kind === 'folder' && row.count ? t('{count} 个', { count: row.count }) : whenLong(time)}</span>
			</div>
		);
	}

	function header(by: SortBy, className: string): ReactNode {
		const on = !filtering && sort.by === by;
		return (
			<button
				type="button"
				data-sort={by}
				aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : undefined}
				className={cn('flex h-full items-center gap-1 rounded-xs px-0 text-left hover:text-foreground', on && 'text-foreground', className)}
				disabled={filtering}
				onClick={() => setSort((was) => (was.by === by ? { by, desc: !was.desc } : { by, desc: by === 'time' }))}
			>
				<span className="truncate">{COLUMN_NAMES[by]()}</span>
				{on && (sort.desc ? <ArrowDown aria-hidden className="size-3 flex-none" /> : <ArrowUp aria-hidden className="size-3 flex-none" />)}
			</button>
		);
	}

	const emptyWords = filtering ? t('没有找到') : here.kind === 'recent' ? t('还没有对话') : here.kind === 'attention' ? t('没有要你处理的对话') : here.kind === 'archived' ? t('没有归档的对话') : here.kind === 'folder' ? t('空文件夹：把对话拖进来') : t('还没有对话');
	const counted = filtering ? t('找到 {count} 项', { count: rows.length }) : t('{count} 项', { count: rows.length });
	const tiles = look === 'icons';
	const rowsShown = rows.slice(first, last);
	const gridRowsBefore = tiles ? Math.floor(first / across) : 0;
	const gridRowsAll = tiles ? Math.ceil(rows.length / across) : 0;
	const gridRowsAfter = tiles ? Math.max(0, gridRowsAll - Math.ceil(last / across)) : 0;

	return (
		<div className="chat-manager-window @container flex min-h-0 min-w-0 flex-1" onKeyDown={windowKeys}>
			{/* The left pane: 最近, 要你处理, 已归档; the top and the folders as a tree (narrower in a narrow middle). */}
			<aside className="cm-pane flex w-[220px] flex-none flex-col overflow-y-auto border-r border-border bg-(--retainnote-sidebar) px-2 py-2 @max-[640px]:w-[168px]" aria-label={t('位置')}>
				<div role="tree" aria-label={t('位置')} className="flex flex-col gap-px">
					{paneRow({ key: 'pane:recent', place: { kind: 'recent' }, icon: SMART.recent.icon, name: SMART.recent.name() })}
					{attention > 0 && paneRow({ key: 'pane:attention', place: { kind: 'attention' }, icon: SMART.attention.icon, name: SMART.attention.name(), count: attention })}
					{paneRow({ key: 'pane:archived', place: { kind: 'archived' }, icon: SMART.archived.icon, name: SMART.archived.name(), count: archivedCount })}
					<div aria-hidden className="mx-1.5 my-1.5 h-px flex-none bg-border" />
					{paneRow({ key: 'pane:root', place: ROOT_PLACE, icon: TOP_ICON, name: TOP_NAME(), count: topCount })}
					{tree.map(({ row, depth, kids, open: isOpen }) =>
						paneRow({ key: `pane:${row.key}`, place: { kind: 'folder', id: row.folder.id }, icon: Folder, name: row.folder.name, count: row.count, depth, kids, isOpen, dot: folderDot(row.inside.map(statusOf)), folder: row.folder }),
					)}
				</div>
			</aside>
			<section className="cm-main @container flex min-w-0 flex-1 flex-col" aria-label={placeName}>
				{/* ← →, the path; what is chosen pinned, moved, archived, deleted; the search; 列表 / 图标; 新建文件夹, ＋. */}
				<div className="cm-toolbar flex h-11 flex-none items-center gap-1 border-b border-border px-2">
					<button id="cm-back" type="button" className={ICON_BUTTON} disabled={!history.back.length} data-tip={t('后退')} data-tip-keys={shownKey(APP_KEYS.back)} aria-label={t('后退')} onClick={back}>
						<ChevronLeft aria-hidden className="size-4" />
					</button>
					<button id="cm-forward" type="button" className={ICON_BUTTON} disabled={!history.forward.length} data-tip={t('前进')} data-tip-keys={shownKey(APP_KEYS.forward)} aria-label={t('前进')} onClick={forward}>
						<ChevronRight aria-hidden className="size-4" />
					</button>
					<nav aria-label={t('对话的位置')} className="cm-crumbs ml-1 flex min-w-0 flex-1 items-center overflow-hidden">
						{path()}
					</nav>
					{chosen.length > 0 && (
						<div className="cm-chosen-actions flex flex-none items-center gap-0.5 border-r border-border pr-1.5 mr-0.5">
							<button type="button" className={ICON_BUTTON} data-tip={t('置顶')} aria-label={t('置顶')} onClick={() => pinChosen()}>
								<Pin aria-hidden className="size-4" strokeWidth={1.75} />
							</button>
							<button type="button" className={ICON_BUTTON} data-tip={t('移到…')} aria-label={t('移到…')} onClick={(event) => moveChosen(pointOf(event.currentTarget))}>
								<FolderInput aria-hidden className="size-4" strokeWidth={1.75} />
							</button>
							<button type="button" className={ICON_BUTTON} data-tip={t('归档')} aria-label={t('归档')} onClick={() => archiveChosen()}>
								<Archive aria-hidden className="size-4" strokeWidth={1.75} />
							</button>
							<button type="button" className={cn(ICON_BUTTON, 'hover:text-destructive')} data-tip={t('删除')} aria-label={t('删除')} onClick={() => removeChosen()}>
								<Trash2 aria-hidden className="size-4" strokeWidth={1.75} />
							</button>
						</div>
					)}
					<div className="relative flex h-7 w-44 flex-none items-center rounded-md bg-(--retainnote-hover) px-2 text-muted-foreground focus-within:bg-accent @max-[560px]:w-32">
						<Search aria-hidden className="size-3.5 flex-none" />
						<input
							ref={searchBox}
							id="cm-search"
							type="text"
							value={query}
							placeholder={t('搜索全部对话')}
							aria-label={t('搜索全部对话')}
							className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
							onChange={(event) => {
								setQuery(event.target.value);
								setSelected([]);
								setCursor(null);
								if (scroller.current) scroller.current.scrollTop = 0;
							}}
							onKeyDown={(event) => {
								if (event.nativeEvent.isComposing) return;
								if (event.key === 'Escape') {
									event.preventDefault();
									event.stopPropagation();
									if (query) setQuery('');
									else scroller.current?.focus();
								} else if (event.key === 'ArrowDown' || event.key === 'Enter') {
									event.preventDefault();
									const firstKey = keys[0];
									if (!firstKey) return;
									if (event.key === 'Enter' && byKey.get(firstKey)) openRow(byKey.get(firstKey)!);
									else {
										choose(firstKey);
										scroller.current?.focus();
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
					<div className="ml-0.5 flex flex-none items-center gap-0.5" role="group" aria-label={t('显示方式')}>
						<button id="cm-look-list" type="button" className={ICON_BUTTON} aria-pressed={look === 'list'} data-tip={t('列表')} aria-label={t('列表')} onClick={() => setLook('list')}>
							<List aria-hidden className="size-4" strokeWidth={1.75} />
						</button>
						<button id="cm-look-icons" type="button" className={ICON_BUTTON} aria-pressed={look === 'icons'} data-tip={t('图标')} aria-label={t('图标')} onClick={() => setLook('icons')}>
							<LayoutGrid aria-hidden className="size-4" strokeWidth={1.75} />
						</button>
						{tiles && (
							<button
								id="cm-sort"
								type="button"
								className={ICON_BUTTON}
								data-tip={t('排序')}
								aria-haspopup="menu"
								aria-label={t('排序')}
								onClick={(event) => showContextMenu(SORTS.map((by) => ({ label: COLUMN_NAMES[by](), icon: sort.by === by ? (sort.desc ? ArrowDown : ArrowUp) : undefined, checked: sort.by === by, action: () => setSort((was) => (was.by === by ? { by, desc: !was.desc } : { by, desc: by === 'time' })) })), event.currentTarget)}
							>
								<ArrowUpDown aria-hidden className="size-4" strokeWidth={1.75} />
							</button>
						)}
					</div>
					<button id="cm-new-folder" type="button" className={ICON_BUTTON} disabled={!canNameFolder} data-tip={newIn ? t('在「{name}」里新建文件夹', { name: shelf.byId.get(newIn)?.name ?? '' }) : t('新建文件夹')} aria-label={t('新建文件夹')} onClick={() => setNaming(true)}>
						<FolderPlus aria-hidden className="size-4" strokeWidth={1.75} />
					</button>
					<button id="cm-new-chat" type="button" className={ICON_BUTTON} data-tip={newIn ? t('在「{name}」里新建对话', { name: shelf.byId.get(newIn)?.name ?? '' }) : t('新建对话')} aria-label={t('在这里新建对话')} onClick={() => (newIn ? act.newChatIn(newIn) : act.newChat())}>
						<Plus aria-hidden className="size-4" />
					</button>
				</div>
				{!tiles && (
					<div className="cm-head flex h-7 flex-none items-center gap-3 border-b border-border px-4 text-(length:--retainnote-fs-caption) text-muted-foreground select-none">
						{header('name', 'min-w-0 flex-1')}
						{header('agent', 'w-24 flex-none @max-[560px]:hidden')}
						{header('time', 'w-28 flex-none')}
						{header('status', 'w-24 flex-none')}
					</div>
				)}
				{naming && (
					<div className="cm-naming flex h-9 flex-none items-center gap-2 border-b border-border px-4">
						<Folder aria-hidden className="size-4 flex-none text-muted-foreground" strokeWidth={1.75} />
						<NameInput initial="" label={t('新文件夹的名字')} className="cm-folder-name max-w-80" onDone={named} />
					</div>
				)}
				<div
					ref={scroller}
					id="cm-list"
					role="listbox"
					aria-label={placeName}
					aria-multiselectable
					aria-activedescendant={cursor && byKey.has(cursor) ? `cm-${cursor}` : undefined}
					tabIndex={0}
					data-place={filtering ? 'found' : hereKey}
					data-look={look}
					data-lassoing={band ? '' : undefined}
					className={cn('cm-list relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 outline-none', band && 'select-none')}
					onScroll={scrolled}
					onKeyDown={keyDown}
					onContextMenu={placeMenu}
					onPointerDown={lassoPress}
					onPointerMove={lassoMove}
					onPointerUp={lassoEnd}
					onPointerCancel={lassoEnd}
					onLostPointerCapture={lassoEnd}
					onClickCapture={(event) => {
						if (!swallowClick.current) return;
						swallowClick.current = false;
						event.stopPropagation();
						event.preventDefault();
					}}
					onClick={(event) => {
						// Empty space clicked (not a row, a tile): what was chosen let go of (kept with ⌘ or ⇧, as in Finder).
						if (!(event.target as HTMLElement).closest('[data-key]') && !event.metaKey && !event.ctrlKey && !event.shiftKey) setSelected([]);
					}}
				>
					{rows.length === 0 ? (
						<div className="cm-empty flex h-full min-h-40 flex-col items-center justify-center gap-2 text-(length:--retainnote-fs-ui) text-muted-foreground">
							<FolderOpen aria-hidden className="size-8 opacity-60" strokeWidth={1.25} />
							<span>{emptyWords}</span>
						</div>
					) : tiles ? (
						<div className="cm-grid grid justify-start py-2" style={{ gridTemplateColumns: `repeat(${across}, ${TILE_W}px)`, paddingTop: 8 + gridRowsBefore * TILE_H, paddingBottom: 8 + gridRowsAfter * TILE_H }}>
							{rowsShown.map((row, at) => (
								<div key={row.key} className="grid place-items-center" style={{ height: TILE_H }}>
									{tile(row, first + at)}
								</div>
							))}
						</div>
					) : (
						<div className="cm-rows flex flex-col py-0.5">
							{windowed && <div key="before" aria-hidden className="flex-none" style={{ height: offsets[first] }} />}
							{rowsShown.map((row, at) => listRow(row, first + at))}
							{windowed && <div key="after" aria-hidden className="flex-none" style={{ height: offsets.at(-1)! - offsets[last]! }} />}
						</div>
					)}
					{/* The lasso: where it was pressed to where the pointer is, in the list's own coordinates (it scrolls with it). */}
					{band && <div aria-hidden className="cm-lasso pointer-events-none absolute z-10 rounded-[2px] border border-[rgb(var(--gray-dark)/0.4)] bg-[rgb(var(--gray-dark)/0.08)]" style={{ left: band.left, top: band.top, width: band.right - band.left, height: band.bottom - band.top }} />}
				</div>
				{/* How many; what was just done, undoable a while. */}
				<div className="cm-status flex h-7 flex-none items-center gap-2 border-t border-border px-3 text-(length:--retainnote-fs-caption) text-muted-foreground">
					<span className="cm-count-line flex-1 truncate tabular-nums">{selected.length ? t('已选 {count} 项', { count: selected.length }) + ` · ${counted}` : counted}</span>
					{chatUndo && (
						<span className="chat-undo flex min-w-0 items-center gap-2" role="status">
							<span className="min-w-0 truncate">{chatUndo.text}</span>
							<button type="button" className="chat-undo-button flex-none rounded-xs px-1.5 py-0.5 font-medium text-foreground hover:bg-(--retainnote-pressed)" onClick={chatUndo.undo}>
								{t('撤销')}
							</button>
						</span>
					)}
				</div>
			</section>
			{picker && <ChatFolderPicker ids={picker.ids} folders={picker.folders} at={picker.at} library={library} onClose={() => setPicker(null)} onPicked={() => setSelected([])} />}
		</div>
	);
}
