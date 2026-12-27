import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowDownAZ, CheckCheck, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, Ellipsis, Folder, FolderOpen, FolderPlus, Folders, ListFilter, MessageSquareText, PanelRightOpen, PencilLine, Plus, Search, SquarePen, Trash2, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { arriveNew } from '@retainnote/ui/arrive';
import type { ChatLibraryShown } from '../api/library';
import { acceptSuggestion, dismissSuggestion } from '../api/chat-tidy';
import { APP_KEYS, shownKey as keyShown } from '../common/shortcuts';
import { menuGroups, showContextMenu, type MenuItem } from '../common/context-menu';
import { useStore } from '../common/store';
import { keep, kept } from '../common/kept';
import { hasDraft } from '../common/chat-drafts';
import { assistant, isAssistantChat } from '../common/assistant';
import { AgentLogo } from '../ai/logos/AgentLogo';
import { ChatFolderPicker } from './ChatFolderPicker';
import { DEPTH_MAX, FOLDER_REVEAL, ROOT_PLACE, SIDEBAR_RECENT, attentionOrder, chatKey, countLive, dropPlan, folderDepth, folderKey, foldersAbove, homeOf, placeKey, placeOfKey, rangeOf, rowShowing, shelve, sidebarMatches, sidebarSections, spokenAt, type ActiveOrder, type ChatRow, type FolderRow, type SideReveal } from './chat-shelf';
import { activityOf, type ChatStatus } from './chat-status';
import { markSeen, markUnseen } from './chat-seen';
import { agoCompact, dayBreaks, localDayStart, type ChatDay } from './chat-days';
import { lastTook, noteWork, workingSince } from './chat-timing';
import { ActivityDuration, DayHeading, PinnedMark, QuickArchive, RowAction, SearchInput, ShowMore, StatusMark, ZoneHeader } from './chat-row-parts';
import { NameInput, TeamLogos, applyDrop, chatDrag, selectionMenu, splitChat, startDrag, suggestionOf, useStatusOf, when } from './chat-ui';
import { FOCUS_RING, ICON_BUTTON } from './SidebarButtons';
import { useActions, useShell } from './shell-state';

/** 要你处理 in the column: at most this many (the rest in 对话管理). */
const ATTENTION_MAX = 20;
/** What the filter lists in the column: at most this many folders and conversations (all of them in 对话管理). */
const FOUND_FOLDERS_MAX = 5;
const FOUND_CHATS_MAX = 30;
/** A level of a folder opened in the column: this much further in (OpenChamber's tree indent). */
const INDENT_PX = 12;
/** Where a row's content begins (OpenChamber's SESSION_TREE_BASE_PADDING_PX). */
const ROW_START_PX = 6;

const ZONES = ['attention', 'pinned', 'topics', 'recent'] as const;
type Zone = (typeof ZONES)[number];
const FILTERS: Record<NonNullable<ChatStatus>, () => string> = {
	approval: () => t('等你批准'),
	input: () => t('等你回答'),
	working: () => t('进行中'),
	unseen: () => t('未读'),
	failed: () => t('失败'),
};
const SORT_KEY = 'retainnote.chat-list.sort';
type FolderSort = 'name' | 'time';

/** Which zones are folded and which folders are open, kept in this browser. */
const FOLDS_KEY = 'retainnote.chat-list.folds';
type Folds = { zones: Zone[]; open: string[] };
const readFolds = (): Folds => kept<Folds>(FOLDS_KEY, { zones: [], open: [] }, (value) => Array.isArray((value as Folds).zones) && Array.isArray((value as Folds).open));

/**
 * A line of the column: a zone's header, a day heading of 最近, a folder or a conversation (`depth`: how far in, under
 * an opened folder), 「显示更多」 (`reveal`), a line that leads on (「全部 N 个」 into 对话管理, 「在对话内容里搜」 into
 * 搜索对话).
 */
type Line =
	| { kind: 'head'; key: string; zone: Zone; title: string; count?: number; collapsed: boolean; statuses: ChatStatus[] }
	| { kind: 'day'; key: string; day: ChatDay }
	| { kind: 'more'; key: string; label: string; go(): void }
	| (SideReveal & { go(): void })
	| (FolderRow & { depth: number; open: boolean; kids: boolean; zone: Zone | null })
	| (ChatRow & { depth: number; zone: Zone | null });
type PickRow = Extract<Line, { kind: 'chat' }> | Extract<Line, { kind: 'folder' }>;

/** The place a drag would go: lit. */
const LIT = 'bg-accent shadow-(--retainnote-ring-bold) hover:bg-accent';
/** Into the list from the search field: its first line, once the rows of what was just searched for are drawn. */
const FIRST = '\u0000first';

/** The start of today, again at each midnight (the day headings of 最近 move then). */
function useToday(): number {
	const [today, setToday] = useState(() => localDayStart(Date.now()));
	useEffect(() => {
		const timer = window.setInterval(() => {
			const now = localDayStart(Date.now());
			setToday((was) => (was === now ? was : now));
		}, 60_000);
		return () => window.clearInterval(timer);
	}, []);
	return today;
}

/**
 * The conversations of AI 问答 in the left column, drawn as OpenChamber's session sidebar
 * (packages/ui/src/components/session/SessionSidebar.tsx and session/sidebar/**, MIT; THIRD_PARTY_NOTICES.md): a search
 * field at the top with ＋ and the display menu (全部折叠, 全部展开, 全部标为已读); zones under bare muted labels that
 * fold (要你处理: waiting for the author, at work, failed, done unseen; 置顶: conversations and folders pinned;
 * 课题: the other folders; 最近: the latest of the others under day headings, 「显示更多」 for more); at the
 * foot 「对话管理」, the whole of them as a Finder window (ChatManager.tsx). Each conversation listed once.
 *
 * A row is OpenChamber's one-line row: the AI's logo, the title (strong while it needs the author, a step down at rest),
 * at its end what it is (the activity mark and how long it has run, a shield or a question while it waits), else how
 * long ago it was spoken in; on hover the end gives way to 分屏 and 归档 (⇧: 删除). Its menu (right click) moves, pins, marks
 * read or unread, archives, renames and deletes it; its name typed in place; dragged onto a folder here (or in 对话管理)
 * it goes there, onto the AI panel's input it is given with what is said. The one shown is lit. Several chosen as in
 * Finder (⌘-click turns one over, ⇧-click a run of them as listed; the one shown counts as chosen when the first is
 * added): dragged together, their menu for all of them, ⌫ deletes them (撤销 under the list), Escape lets go of them.
 */
export function ChatList({ chats: all, chosen: shown, library, hidden, looking }: { chats: Conversation[] | null; chosen: string | null; library: ChatLibraryShown | null; hidden?: boolean; looking?: { onPointerOver(event: { target: EventTarget | null }): void; onPointerLeave(): void } }) {
	const act = useActions();
	// The 助手's conversation not among them: its own row above (AssistantRow.tsx).
	const { conversation: assistantChat } = useStore(assistant);
	const chats = useMemo(() => all?.filter((chat) => !isAssistantChat(chat.id, library?.chats[chat.id])) ?? null, [all, library, assistantChat]);
	const { chatManage, chatUndo, chatSplit } = useShell();
	const { dragged } = useStore(chatDrag);
	const [query, setQuery] = useState('');
	const [status, setStatus] = useState<ChatStatus>(null);
	const [sort, setSort] = useState(() => kept<FolderSort>(SORT_KEY, 'time', (v) => v === 'name' || v === 'time'));
	const [creating, setCreating] = useState<{ parent: string | null } | null>(null);
	const [foundLimit, setFoundLimit] = useState(FOUND_CHATS_MAX);
	const [focusKey, setFocusKey] = useState<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [lit, setLit] = useState<string | null>(null);
	const [picker, setPicker] = useState<{ ids: string[]; folders: string[]; at: { x: number; y: number } } | null>(null);
	const [folds, setFolds] = useState<Folds>(readFolds);
	/** How many 最近 (`recent`) or an opened folder (its id) shows, once 「显示更多」 is pressed. */
	const [reveal, setReveal] = useState<Map<string, number>>(() => new Map());
	const listBox = useRef<HTMLDivElement>(null);
	const filterBox = useRef<HTMLInputElement>(null);
	/** The search field shown: asked for by its icon (or / in the list), away again once left empty. */
	const [searching, setSearching] = useState(false);
	const searchButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (searching) filterBox.current?.focus();
	}, [searching]);
	const today = useToday();
	const { statusOf, marks } = useStatusOf(shown);
	/** The rows chosen (⌘, ⇧), by key; none: just the one shown, as always. Where a ⇧-click runs from. */
	const [selected, setSelected] = useState<string[]>([]);
	const anchor = useRef<string | null>(null);
	// How long each has been at work (chat-timing.ts): noted as the list changes.
	useMemo(() => chats && noteWork(chats), [chats]);

	const changeFolds = (change: (was: Folds) => Folds) =>
		setFolds((was) => {
			const next = change(was);
			keep(FOLDS_KEY, next);
			return next;
		});
	const toggleZone = (zone: Zone) => changeFolds((was) => ({ ...was, zones: was.zones.includes(zone) ? was.zones.filter((each) => each !== zone) : [...was.zones, zone] }));
	const toggleFolder = (id: string, open?: boolean) =>
		changeFolds((was) => {
			const isOpen = was.open.includes(id);
			if (open === isOpen) return was;
			return { ...was, open: isOpen ? was.open.filter((each) => each !== id) : [...was.open, id] };
		});
	const showMore = (of: string, from: number) => setReveal((was) => new Map(was).set(of, from + FOLDER_REVEAL));

	const shelf = useMemo(() => shelve(chats ?? [], library), [chats, library]);
	// Opening a second conversation, or seeing a turn end there, clears unread without moving the primary selection.
	const splitEnded = chatSplit ? shelf.chats.get(chatSplit)?.lastTurn?.endedAt : null;
	useEffect(() => {
		if (chatSplit) markSeen(chatSplit);
	}, [chatSplit, splitEnded]);
	const lastActive = useRef<ActiveOrder>(new Map());
	const active = useMemo(() => attentionOrder(shelf, statusOf, lastActive.current), [shelf, marks, shown]);
	useLayoutEffect(() => {
		lastActive.current = active;
	}, [active]);
	const find = (text: string) => sidebarMatches(shelf, library, text, status, statusOf);
	const found = useMemo(() => find(query), [shelf, query, status, marks, shown]);
	const filtering = Boolean(found);
	const rows = useMemo<Line[]>(() => {
		if (found) {
			// Searching: one flat list, as OpenChamber's (no zones), each with where it lives.
			const folders = found.folders.slice(0, FOUND_FOLDERS_MAX).map(({ folder, path }): Line => {
				const inside = shelf.inFolder.get(folder.id) ?? [];
				return { kind: 'folder', key: folderKey(folder.id), folder, path: path.split(' / ').slice(0, -1).join(' / '), count: inside.length, inside, depth: 0, open: false, kids: false, zone: null };
			});
			const listed = found.chats.slice(0, foundLimit).map(({ chat, path, archived }): Line => ({ kind: 'chat', key: chatKey(chat.id), chat, path, archived, depth: 0, zone: null }));
			const all = found.chats.length + found.folders.length;
			return [
				...folders,
				...listed,
				...(all > listed.length + folders.length ? [{ kind: 'more', key: 'more:found', label: status ? t('显示更多') : t('全部 {count} 个结果', { count: all }), go: () => status ? setFoundLimit((n) => n + FOUND_CHATS_MAX) : act.manageChats({ place: 'root', query }) } as Line] : []),
				...(query ? [{ kind: 'more', key: 'more:deep', label: t('在对话内容里搜「{query}」', { query }), go: () => act.searchChats(query) } as Line] : []),
			];
		}
		const sections = sidebarSections(shelf, statusOf, SIDEBAR_RECENT, { opened: new Set(folds.open), reveal, active, sort });
		const out: Line[] = [];
		const head = (zone: Zone, title: string, statuses: ChatStatus[], count?: number) => {
			const collapsed = folds.zones.includes(zone);
			out.push({ kind: 'head', key: `head:${zone}`, zone, title, count, collapsed, statuses });
			return collapsed;
		};
		if (sections.attention.length) {
			const listed = sections.attention.slice(0, ATTENTION_MAX);
			if (!head('attention', t('要你处理'), sections.attention.map((row) => statusOf(row.chat)), sections.attention.length)) {
				out.push(...listed.map((row): Line => ({ ...row, depth: 0, zone: 'attention' })));
				if (sections.attention.length > ATTENTION_MAX) out.push({ kind: 'more', key: 'more:attention', label: t('全部 {count} 个', { count: sections.attention.length }), go: () => act.manageChats({ place: 'attention' }) });
			}
		}
		for (const zone of ['pinned', 'topics'] as const) {
			const tree = sections[zone];
			if (!tree.length) continue;
			const statuses = tree.flatMap((row) => (row.kind === 'chat' ? [statusOf(row.chat)] : row.kind === 'folder' && !row.open ? row.inside.map(statusOf) : []));
			if (!head(zone, zone === 'pinned' ? t('置顶') : t('课题'), statuses))
				for (const row of tree) {
					if (row.kind === 'reveal') {
						const of = row.folder ?? 'recent';
						out.push({ ...row, go: () => showMore(of, reveal.get(of) ?? FOLDER_REVEAL) });
					} else out.push({ ...row, zone });
				}
		}
		if (sections.recent.length) {
			if (!head('recent', t('最近'), [...sections.recent.map((row) => row.chat), ...sections.recentHidden].map(statusOf))) {
				// Days, newest first, as OpenChamber's list by time: a heading where each older day begins.
				const breaks = new Map(dayBreaks(sections.recent.map((row) => spokenAt(row.chat)), today).map(({ at, day }) => [at, day]));
				sections.recent.forEach((row, at) => {
					const day = breaks.get(at);
					if (day) out.push({ kind: 'day', key: `day:${day.dayKey}`, day });
					out.push({ ...row, depth: 0, zone: 'recent' });
				});
				if (sections.recentHidden.length) out.push({ kind: 'reveal', key: 'reveal:recent', depth: 0, folder: null, hidden: sections.recentHidden, go: () => showMore('recent', sections.recent.length) });
			}
		}
		return out;
		// statusOf reads when each was seen (marks) and the one shown.
	}, [shelf, found, foundLimit, active, sort, marks, shown, folds, reveal, today]);
	const total = useMemo(() => countLive(shelf), [shelf]);
	const focusable = (row: Line) => row.kind === 'chat' || row.kind === 'folder' || row.kind === 'more';
	const rowFocusKey = focusKey && rows.some((row) => row.key === focusKey) ? focusKey : (rows.find(focusable)?.key ?? null);
	const shownParent = shown ? (shelf.chats.get(shown)?.delegatedFrom?.conversationId ?? null) : null;
	const managing = chatManage ? placeOfKey(chatManage.place) : null;
	const managedFolder = managing?.kind === 'folder' ? shelf.byId.get(managing.id) : undefined;
	/** The rows that can be chosen (conversations and folders) in the order listed; the one showing the conversation shown. */
	const pickable = useMemo(() => rows.filter((row): row is PickRow => row.kind === 'chat' || row.kind === 'folder'), [rows]);
	const pickKeys = useMemo(() => pickable.map((row) => row.key), [pickable]);
	const shownKey = shown ? (rows[rowShowing(shelf, rows, shown)]?.key ?? null) : null;
	const chosenRows = useMemo(() => pickable.filter((row) => selected.includes(row.key)), [pickable, selected]);
	const anyUnseen = useMemo(() => [...shelf.chats.values()].some((chat) => statusOf(chat) === 'unseen'), [shelf, marks, shown]);
	// Those chosen no longer listed (deleted, moved out of sight, the filter changed) let go of.
	useEffect(() => {
		setSelected((was) => (was.some((key) => !pickKeys.includes(key)) ? was.filter((key) => pickKeys.includes(key)) : was));
	}, [pickKeys]);
	// Another conversation shown: a ⇧-click runs from it.
	useEffect(() => {
		anchor.current = null;
	}, [shown]);

	// Bring a newly opened conversation into sight once. A live update must not pull the list away from a folder being explored.
	const located = useRef<string | null>(null);
	useEffect(() => {
		if (!shown || hidden) {
			located.current = null;
			return;
		}
		if (shown === located.current) return;
		const at = rowShowing(shelf, rows, shown);
		if (at < 0) return;
		located.current = shown;
		listBox.current?.querySelector(`[data-key="${CSS.escape(rows[at]!.key)}"]`)?.scrollIntoView({ block: 'nearest' });
	}, [shown, hidden, rows, shelf]);

	/** A row focused once it is drawn (the arrows; FIRST: the first line). */
	const focusNext = useRef<string | null>(null);
	const [focusRound, setFocusRound] = useState(0);
	useLayoutEffect(() => {
		let key = focusNext.current;
		if (!key) return;
		if (key === FIRST) key = rows.find(focusable)?.key ?? null;
		const element = key ? listBox.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) : null;
		if (!element || !key) return;
		focusNext.current = null;
		setFocusKey(key);
		element.focus({ preventScroll: true });
		element.scrollIntoView({ block: 'nearest' });
	});
	function focusRow(key: string): void {
		setFocusKey(key);
		focusNext.current = key;
		setFocusRound((round) => round + 1);
	}
	function moveFocus(from: number, step: number): void {
		for (let at = from + step; at >= 0 && at < rows.length; at += step) if (focusable(rows[at]!)) return focusRow(rows[at]!.key);
	}

	async function createFolder(typed: string | null): Promise<void> {
		setCreating(null);
		const name = typed?.trim();
		if (!creating || !name) return;
		const { parent } = creating;
		const made = await act.addChatFolder(name, parent);
		if (!made) return;
		const path = parent ? [...foldersAbove(shelf, { kind: 'folder', id: parent }), parent] : [];
		const zone = path.some((id) => shelf.byId.get(id)?.pinned) ? 'pinned' : 'topics';
		setStatus(null);
		setQuery('');
		changeFolds((was) => ({ zones: was.zones.filter((each) => each !== zone), open: [...new Set([...was.open, ...path])] }));
		focusRow(folderKey(made.id));
	}

	// A conversation or a folder come since the list was drawn: rising in (ui/arrive.ts).
	const rowsSeen = useRef<Set<string> | null>(null);
	useLayoutEffect(() => arriveNew(listBox.current, '[data-key]', (row) => row.dataset.key, rowsSeen));

	/** A row chosen (Enter, a click): a conversation shown; a folder opened in 对话管理; a line leading on followed. */
	function activate(row: Line): void {
		if (row.kind === 'chat') act.openChat(row.chat.id);
		else if (row.kind === 'folder') act.manageChats({ place: placeKey({ kind: 'folder', id: row.folder.id }) });
		else if (row.kind === 'more' || row.kind === 'reveal') row.go();
		else if (row.kind === 'head') toggleZone(row.zone);
	}
	function renamed(row: Line, typed: string | null): void {
		setRenaming(null);
		const name = typed?.trim();
		if (!name) return;
		if (row.kind === 'chat') act.renameChat(row.chat, name);
		else if (row.kind === 'folder' && name !== row.folder.name) void act.changeChatFolder(row.folder.id, { name });
	}
	/** 对话管理 opened where `id` lives, its row chosen there (a 子 AI's: the one it was delegated from). */
	function showWhere(id: string): void {
		let chat = shelf.chats.get(id);
		for (let hops = 0; chat?.delegatedFrom?.conversationId && hops < 4; hops += 1) chat = shelf.chats.get(chat.delegatedFrom.conversationId) ?? chat;
		act.manageChats({ place: placeKey(homeOf(shelf, id) ?? ROOT_PLACE), select: chatKey(chat?.id ?? id) });
	}
	/** 标为已读 / 标为未读 (OpenChamber's SessionReadMenuItem): done unseen, or seen again. Not for the one shown (it is looked at). */
	function readToggle(chat: Conversation): { unseen: boolean; toggle(): void } | undefined {
		const ended = chat.lastTurn?.endedAt;
		if (chat.id === shown || chat.id === chatSplit || !ended || chat.lastTurn?.ended !== 'done' || chat.lastTurn?.quiet) return undefined;
		const unseen = statusOf(chat) === 'unseen';
		return { unseen, toggle: () => (unseen ? markSeen(chat.id) : markUnseen(chat.id, ended)) };
	}
	/** 全部标为已读 (OpenChamber's display menu): every conversation done unseen seen. */
	function markAllSeen(): void {
		for (const chat of shelf.chats.values()) if (statusOf(chat) === 'unseen') markSeen(chat.id);
	}

	/**
	 * A click on a row: ⌘ (Ctrl) turns it over in those chosen (the one shown joining them when it is the first), ⇧
	 * chooses those from the last clicked (or the one shown) to it as listed; true then. A plain click lets go of them
	 * (false: the row is opened as always).
	 */
	function choose(event: MouseEvent<HTMLElement>, row: PickRow): boolean {
		const toggle = event.metaKey || event.ctrlKey;
		if (!toggle && !event.shiftKey) {
			setSelected([]);
			anchor.current = row.key;
			return false;
		}
		event.preventDefault();
		setFocusKey(row.key);
		event.currentTarget.focus({ preventScroll: true });
		if (event.shiftKey) {
			const from = anchor.current && pickKeys.includes(anchor.current) ? anchor.current : shownKey;
			setSelected(rangeOf(pickKeys, from, row.key));
			return true;
		}
		anchor.current = row.key;
		setSelected((was) => {
			const base = was.length ? was : shownKey && shownKey !== row.key && pickKeys.includes(shownKey) ? [shownKey] : [];
			return base.includes(row.key) ? base.filter((key) => key !== row.key) : [...base, row.key];
		});
		return true;
	}
	/** Those chosen, deleted (撤销 under the list): the conversations, the folders (theirs moved up a level). */
	function removeChosen(): void {
		const chatsChosen = chosenRows.flatMap((row) => (row.kind === 'chat' ? [row.chat] : []));
		const foldersChosen = chosenRows.flatMap((row) => (row.kind === 'folder' ? [row.folder] : []));
		if (chatsChosen.length) act.deleteChats(chatsChosen);
		if (foldersChosen.length) void act.removeChatFolder(foldersChosen);
		setSelected([]);
	}
	/** A row dragged: those chosen with it when it is one of them, else itself. */
	function dragFrom(event: DragEvent, row: PickRow): void {
		const list = selected.length > 1 && selected.includes(row.key) ? chosenRows : [row];
		startDrag(
			event,
			{ chats: list.flatMap((each) => (each.kind === 'chat' ? [each.chat.id] : [])), folders: list.flatMap((each) => (each.kind === 'folder' ? [each.folder.id] : [])) },
			list.map((each) => (each.kind === 'folder' ? each.folder.name : each.chat.title || t('新对话'))),
		);
	}

	function menuOf(row: PickRow, at: { x: number; y: number } | HTMLElement): void {
		const point = at instanceof HTMLElement ? (() => {
			const box = at.getBoundingClientRect();
			return { x: box.left + 24, y: box.bottom };
		})() : at;
		// One of several chosen: the menu for all of them (置顶, 移到…, 归档, 删除).
		if (selected.length > 1 && selected.includes(row.key)) {
			const chatsChosen = chosenRows.flatMap((each) => (each.kind === 'chat' ? [each.chat] : []));
			const foldersChosen = chosenRows.flatMap((each) => (each.kind === 'folder' ? [each.folder] : []));
			showContextMenu(
				selectionMenu({
					chats: chatsChosen,
					folders: foldersChosen,
					library,
					act,
					move: () => setPicker({ ids: chatsChosen.map((chat) => chat.id), folders: foldersChosen.map((folder) => folder.id), at: point }),
					erases: true,
					done: () => setSelected([]),
				}),
				at,
			);
			return;
		}
		if (selected.length) setSelected([]);
		if (row.kind === 'chat') {
			const { chat } = row;
			showContextMenu(selectionMenu({ chats: [chat], folders: [], library, act, rename: () => setRenaming(row.key), read: readToggle(chat), move: () => setPicker({ ids: [chat.id], folders: [], at: point }), reveal: () => showWhere(chat.id) }), at);
			return;
		}
		const { folder } = row;
		showContextMenu(
			selectionMenu({
				chats: [],
				folders: [folder],
				library,
				act,
				open: () => activate(row),
				newIn: () => act.newChatIn(folder.id),
				newFolderIn: folderDepth(shelf.folders, folder.id) < DEPTH_MAX ? () => setCreating({ parent: folder.id }) : undefined,
				rename: () => setRenaming(row.key),
				move: () => setPicker({ ids: [], folders: [folder.id], at: point }),
			}),
			at,
		);
	}

	function keyDown(event: KeyboardEvent<HTMLElement>): void {
		if (event.nativeEvent.isComposing) return;
		const index = rows.findIndex((row) => row.key === (event.target as HTMLElement).dataset?.key);
		const row = rows[index];
		if (!row) return;
		if (selected.length && (event.key === 'Escape' || event.key === 'Delete' || event.key === 'Backspace')) {
			// Those chosen let go of, or deleted.
			event.preventDefault();
			event.stopPropagation();
			if (event.key === 'Escape') setSelected([]);
			else removeChosen();
		} else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !event.shiftKey && !event.altKey) {
			event.preventDefault();
			setSelected(pickKeys);
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			moveFocus(index, event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			moveFocus(event.key === 'Home' ? -1 : rows.length, event.key === 'Home' ? 1 : -1);
		} else if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			activate(row);
		} else if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
			event.preventDefault();
			openSearch();
		} else if (event.key === 'ArrowRight' && row.kind === 'folder' && row.kids) {
			event.preventDefault();
			if (row.open) moveFocus(index, 1);
			else toggleFolder(row.folder.id, true);
		} else if (event.key === 'ArrowLeft' && (row.kind === 'folder' || row.kind === 'chat')) {
			event.preventDefault();
			if (row.kind === 'folder' && row.open) toggleFolder(row.folder.id, false);
			else if (row.depth) {
				const parent = row.kind === 'folder' ? row.folder.parent : shelf.placed(row.chat.id).folder;
				if (parent) focusRow(folderKey(parent));
			}
		} else if (event.key === 'F2' && (row.kind === 'chat' || row.kind === 'folder')) {
			event.preventDefault();
			setRenaming(row.key);
		} else if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && (row.kind === 'chat' || row.kind === 'folder')) {
			event.preventDefault();
			menuOf(row, event.target as HTMLElement);
		}
	}

	/** Whether what is dragged can be dropped on a folder's row. */
	const takes = (id: string) => Boolean(dragged && dropPlan(library, dragged, { kind: 'folder', id }));
	/** The most urgent mark of conversations out of sight (a zone folded, a folder shut, those 「显示更多」 would show). */
	const hiddenMark = (statuses: ChatStatus[]) => {
		const status = activityOf(statuses);
		return status ? <StatusMark status={status} /> : null;
	};

	function line(row: Line): ReactNode {
		const key = row.key;
		if (row.kind === 'head') return <ZoneHeader key={key} zone={row.zone} title={row.title} count={row.count} collapsed={row.collapsed} onToggle={() => toggleZone(row.zone)} onMenu={(at) => zoneMenu(row, at)} hidden={hiddenMark(row.statuses)} />;
		if (row.kind === 'day') return <DayHeading key={key} day={row.day} />;
		if (row.kind === 'reveal') return <ShowMore key={key} rowKey={key} depth={row.depth} onClick={row.go} hidden={hiddenMark(row.hidden.map(statusOf))} />;
		const isChosen = selected.includes(key);
		const common = {
			'data-key': key,
			'data-selected': isChosen || undefined,
			tabIndex: key === rowFocusKey ? 0 : -1,
			onFocus: (event: { target: EventTarget; currentTarget: EventTarget }) => {
				if (event.target === event.currentTarget) setFocusKey(key);
			},
		};
		if (row.kind === 'more') {
			return (
				<button type="button" key={key} {...common} data-more={key.slice('more:'.length)} onClick={() => (setSelected([]), row.go())} className={cn('chat-more mt-0.5 flex h-7 w-full flex-none items-center gap-1.5 rounded-md ps-[26px] pe-2 text-left text-(length:--retainnote-fs-caption) text-muted-foreground outline-none select-none hover:text-foreground hover:underline', FOCUS_RING)}>
					{key === 'more:deep' ? <MessageSquareText aria-hidden className="size-3.5 flex-none" /> : <Folders aria-hidden className="size-3.5 flex-none" />}
					<span className="min-w-0 flex-1 truncate">{row.label}</span>
				</button>
			);
		}
		const start = ROW_START_PX + row.depth * INDENT_PX;
		const indent = { paddingInlineStart: `${start}px`, '--tree-branch': `${start - 6}px` };
		const touchMenu = (
			<button type="button" className="chat-touch-menu" aria-haspopup="menu" aria-label={t('更多操作')} onClick={(event) => menuOf(row, event.currentTarget)}>
				<Ellipsis aria-hidden size={16} />
			</button>
		);
		if (row.kind === 'folder') {
			// From OpenChamber: packages/ui/src/components/session/SessionFolderItem.tsx (adapted: a click opens it in 对话管理, the chevron opens it in place)
			const { folder } = row;
			const naming = renaming === key;
			const on = selected.length ? isChosen : managedFolder?.id === folder.id;
			const iconTone = lit === key ? 'text-foreground' : 'text-muted-foreground';
			return (
				<div
					key={key}
					draggable={!naming}
					onDragStart={(event) => dragFrom(event, row)}
					onDragOver={(event) => {
						if (!takes(folder.id)) return;
						event.preventDefault();
						if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
						setLit(key);
					}}
					onDragLeave={() => lit === key && setLit(null)}
					onDrop={(event) => {
						if (!dragged || !takes(folder.id)) return;
						event.preventDefault();
						setLit(null);
						applyDrop(act, library, dragged, { kind: 'folder', id: folder.id });
					}}
					onContextMenu={(event) => {
						event.preventDefault();
						menuOf(row, { x: event.clientX, y: event.clientY });
					}}
					data-folder={folder.id}
					data-depth={row.depth}
					data-section={row.zone}
					data-in={folder.parent ?? undefined}
					data-pinned={folder.pinned || undefined}
					data-open={row.open || undefined}
					style={indent}
					className={cn('chat-folder-row group/folder relative my-px flex min-h-[34px] flex-none cursor-pointer items-center gap-1.5 rounded-md py-1 pe-1 select-none', on ? 'bg-accent' : 'hover:bg-(--retainnote-hover)', isChosen && 'ring-1 ring-border ring-inset', naming && 'bg-(--retainnote-hover)', lit === key && dragged && LIT, dragged?.folders.includes(folder.id) && 'opacity-50')}
				>
					{/* The chevron opens it in place (OpenChamber's folders); a folder with nothing to show has none. The row
					    itself is the button beside it (Kettu's row): the chevron and the hover tools stand beside it, never inside. */}
						{row.kids && !naming ? (
							<button
								type="button"
								tabIndex={-1}
								className="chat-folder-toggle grid size-3.5 flex-none place-items-center rounded-xs text-muted-foreground hover:text-foreground"
								aria-label={row.open ? t('收起「{name}」', { name: folder.name }) : t('展开「{name}」', { name: folder.name })}
								onMouseDown={(event) => event.stopPropagation()}
								onClick={(event) => {
									event.stopPropagation();
									toggleFolder(folder.id);
								}}
							>
								<ChevronRight aria-hidden className={cn('size-3.5 transition-transform', row.open && 'rotate-90')} />
							</button>
						) : (
							<span aria-hidden className="size-3.5 flex-none" />
						)}
						{naming ? (
							<NameInput initial={folder.name} label={t('文件夹的名字')} className="chat-folder-name ms-1" onDone={(name) => renamed(row, name)} />
						) : (
							<button
								type="button"
								{...common}
								onMouseDown={(event) => event.shiftKey && event.preventDefault()}
								onClick={(event) => !choose(event, row) && activate(row)}
								aria-expanded={row.kids ? row.open : undefined}
								aria-label={row.count ? t('{name}（{count} 个对话）', { name: folder.name, count: row.count }) : folder.name}
								title={row.path ? `${row.path} / ${folder.name}` : folder.name}
								className={cn('chat-folder-main flex min-w-0 flex-1 items-center gap-0.5 rounded-md text-left outline-none group-hover/folder:pe-20 group-focus-visible/folder:pe-20', FOCUS_RING)}
							>
								{row.open ? <FolderOpen aria-hidden className={cn('mx-px size-3 flex-none', iconTone)} strokeWidth={2} /> : <Folder aria-hidden className={cn('mx-px size-3 flex-none', iconTone)} strokeWidth={2} />}
								<span className="ms-1 flex min-w-0 flex-1 items-center gap-1.5">
									<span className="chat-folder-title oc-group-label min-w-0 truncate text-(length:--retainnote-fs-ui) font-medium">
										{row.path && <span className="chat-folder-path font-normal text-muted-foreground">{`${row.path} / `}</span>}
										{folder.name}
									</span>
									<span className="chat-folder-count flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">• {row.count}</span>
									{!row.open && hiddenMark(row.inside.map(statusOf))}
								</span>
							</button>
						)}
					{!naming && (
						<div className="chat-hover-actions pointer-events-none absolute top-1/2 right-0.5 z-10 flex -translate-y-1/2 items-center gap-0.5 opacity-0 group-hover/folder:pointer-events-auto group-hover/folder:opacity-100 group-focus-visible/folder:pointer-events-auto group-focus-visible/folder:opacity-100">
							{!folder.archived && (
								<RowAction label={t('在「{name}」里新建对话', { name: folder.name })} onClick={() => act.newChatIn(folder.id)}>
									<Plus aria-hidden className="size-3.5" />
								</RowAction>
							)}
							<RowAction label={t('重命名「{name}」', { name: folder.name })} onClick={() => setRenaming(key)}>
								<PencilLine aria-hidden className="size-3" />
							</RowAction>
							<RowAction label={t('删除文件夹「{name}」', { name: folder.name })} danger onClick={() => void act.removeChatFolder([folder])}>
								<Trash2 aria-hidden className="size-3" />
							</RowAction>
						</div>
					)}
					{!naming && touchMenu}
				</div>
			);
		}

		// From OpenChamber: packages/ui/src/components/session/sidebar/sessions/SessionNodeItem.tsx, SessionTimelineRowBody.tsx (compact), SessionRowActions.tsx, sessionRowLayout.ts (adapted)
		const { chat } = row;
		const placed = library?.chats[chat.id];
		const byAi = placed?.by === 'ai' && Boolean(placed.was);
		const suggest = suggestionOf(library, chat);
		const path = row.archived && filtering ? (row.path ? t('{path} · 已归档', { path: row.path }) : t('已归档')) : row.path;
		const naming = renaming === key;
		const status = statusOf(chat);
		const waiting = status === 'approval' || status === 'input';
		const team = shelf.under.get(chat.id) ?? [];
		const holdsShown = shownParent === chat.id;
		const on = selected.length ? isChosen : chat.id === shown || holdsShown;
		const archived = Boolean(placed?.archived);
		// 先问我: where the AI would put it, under it, quietly: 放进, or 不用 (not asked again).
		const answer = (event: MouseEvent, accept: boolean) => {
			event.stopPropagation();
			void (accept ? acceptSuggestion(chat.id) : dismissSuggestion(chat.id)).catch((error: unknown) => window.alert(error instanceof Error ? error.message : t('没能办到')));
		};
		const since = status === 'working' ? workingSince(chat.id) : undefined;
		const took = status === 'unseen' ? lastTook(chat.id) : undefined;
		return (
			<div
				key={key}
				draggable={!naming}
				onDragStart={(event) => dragFrom(event, row)}
				onDoubleClick={(event) => !event.metaKey && !event.ctrlKey && !event.shiftKey && setRenaming(key)}
				onContextMenu={(event) => {
					event.preventDefault();
					menuOf(row, { x: event.clientX, y: event.clientY });
				}}
				data-chat={chat.id}
				data-split={chatSplit === chat.id || undefined}
				data-depth={row.depth}
				data-section={row.zone}
				data-in={placed?.folder ?? undefined}
				data-pinned={placed?.pinned || undefined}
				data-activity={waiting ? 'waiting' : status === 'working' ? 'busy' : status === 'failed' ? 'failed' : 'idle'}
				className={cn('chat-row group flex flex-none flex-col rounded-md select-none', chat.id === shown && 'active', holdsShown && 'holds-shown', dragged?.chats.includes(chat.id) && 'opacity-50')}
			>
				{/* Lit: those chosen (ringed, as OpenChamber's); none chosen, the one shown (or the one it was delegated from). */}
				{/* The row itself is the button (Kettu's row): the hover archive stands beside it, never inside it. */}
				<div className="relative">
					{naming ? (
						<div style={indent} className={cn('chat-row-box relative my-px flex items-center gap-1.5 rounded-md py-[6px] pe-2.5', on ? 'bg-accent' : 'hover:bg-(--retainnote-hover)', isChosen && 'ring-1 ring-border ring-inset', naming && 'bg-(--retainnote-hover)')}>
						{/* Which AI it is with (as Vibex's list shows it), in the row's lead slot: small, in its own colours, its name on hover. */}
						<span className="grid size-3.5 flex-none place-items-center">
							<AgentLogo id={chat.agent.id} name={chat.agent.name} named className="chat-row-agent" />
						</span>
							<NameInput initial={chat.title || t('新对话')} label={t('对话的新名字')} className="chat-row-rename" onDone={(name) => renamed(row, name)} />
					</div>
					) : (
						<button
							type="button"
							{...common}
							onMouseDown={(event) => event.shiftKey && event.preventDefault()}
							onClick={(event) => !choose(event, row) && activate(row)}
							aria-current={chat.id === shown ? 'true' : undefined}
							title={[chat.title || t('新对话'), chat.agent.name, row.path, when(chat.updated)].filter(Boolean).join(' · ')}
							style={indent}
							className={cn('chat-row-box relative my-px flex w-full items-center gap-1.5 rounded-md py-[6px] pe-2.5 text-left outline-none', on ? 'bg-accent' : 'hover:bg-(--retainnote-hover)', isChosen && 'ring-1 ring-border ring-inset', FOCUS_RING)}
							>
							<span className="grid size-3.5 flex-none place-items-center">
								<AgentLogo id={chat.agent.id} name={chat.agent.name} named className="chat-row-agent" />
							</span>
						<div className={cn('@container relative flex w-full min-w-0 items-center gap-1', waiting ? '[--oc-actions-reserve:4.5rem]' : '[--oc-actions-reserve:3rem]')}>
							{/* The title: the ink at rest (as Kettu's rows), 600 while it needs the author (news, a question); faded under the hover actions. */}
							<div className={cn('chat-row-title min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) leading-5 text-foreground', waiting || status === 'unseen' ? 'font-semibold' : '', 'group-hover:oc-actions-mask group-focus-visible:oc-actions-mask')}>
								{chat.title || t('新对话')}
							</div>
							{/* What it is, at the end; covered by the hover actions (gone under them in one step, no fade). */}
							<span className="chat-row-meta ms-auto flex flex-none items-center gap-1 group-hover:opacity-0 group-focus-visible:opacity-0">
								{chatSplit === chat.id && (
									<span role="img" aria-label={t('在右侧分屏中')} title={t('在右侧分屏中')} className="text-muted-foreground">
										<PanelRightOpen aria-hidden className="size-3.5" />
									</span>
								)}
								{byAi && (
									<span className="chat-row-ai flex-none text-(length:--retainnote-fs-caption) leading-4 text-muted-foreground" title={t('AI 放到这里的。右键可以撤销')}>
										{t('AI 放的')}
									</span>
								)}
								{/* Words written to it, not sent (common/chat-drafts.ts). */}
								{chat.id !== shown && hasDraft(chat.id) && (
									<span className="chat-row-draft flex-none text-(length:--retainnote-fs-caption) text-muted-foreground" title={t('写了还没发的话')}>
										{t('草稿')}
									</span>
								)}
								{/* Its 子 AI (conversations delegated from it): their logos, one over another; opened from its 「N 个子 AI」 card. */}
								{team.length > 0 && <TeamLogos chats={team} statusOf={statusOf} />}
								{placed?.pinned && row.zone !== 'pinned' && <PinnedMark />}
								{status && !waiting && <StatusMark status={status} />}
								{since !== undefined || took !== undefined ? (
									<ActivityDuration since={since} took={took} />
								) : status ? null : filtering && path ? (
									<span className="chat-row-folder max-w-[45%] flex-none truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{path}</span>
								) : (
									<span className="chat-row-when flex-none text-(length:--retainnote-fs-caption) leading-none text-muted-foreground tabular-nums" title={when(chat.updated)}>
										{agoCompact(spokenAt(chat))}
									</span>
								)}
							</span>
							{/* Waiting for the author: beside the hover actions, never under them (OpenChamber's end badges). */}
							{waiting && <StatusMark status={status} />}
						</div>
					</button>
					)}
					{/* On hover: split, archive (⇧: delete). Leave room for a waiting mark. */}
					{!naming && (
						<div className={cn('chat-hover-actions pointer-events-none absolute top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-visible:pointer-events-auto group-focus-visible:opacity-100', waiting ? 'right-[1.625rem]' : 'right-1')}>
							<RowAction label={t('在右侧分屏打开')} onClick={() => splitChat(chat.id)}>
								<PanelRightOpen aria-hidden className="size-3.5" />
							</RowAction>
							<QuickArchive archived={archived} onArchive={() => void act.placeChats([chat.id], { archived: !archived })} onDelete={() => act.deleteChats([chat])} />
						</div>
					)}
					{!naming && touchMenu}
				</div>
				{suggest && (
					<div className="chat-row-suggest flex h-[22px] flex-none items-center gap-1.5 pr-2 pb-1 pl-[26px] text-(length:--retainnote-fs-caption) text-muted-foreground" title={suggest.why}>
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

	function openSearch(): void {
		setSearching(true);
		filterBox.current?.focus();
	}
	function closeSearch(): void {
		setSearching(false);
		searchButton.current?.focus();
	}
	/** Left empty, the field goes; left by a press on the list, once it is let go (the rows moving up under it, the click missed). */
	function leftSearch(): void {
		const away = () => {
			const field = filterBox.current;
			if (field && document.activeElement !== field && !field.value.trim()) setSearching(false);
		};
		if (!document.querySelector(':active')) return void window.setTimeout(away);
		const over = new AbortController();
		for (const end of ['pointerup', 'pointercancel', 'dragend'])
			window.addEventListener(end, () => {
				over.abort();
				window.setTimeout(away);
			}, { capture: true, signal: over.signal });
	}
	function search(next: string): void {
		setQuery(next);
		setFoundLimit(FOUND_CHATS_MAX);
		rowsSeen.current = null;
	}
	function chooseStatus(next: ChatStatus): void {
		setStatus(next);
		setFoundLimit(FOUND_CHATS_MAX);
		rowsSeen.current = null;
	}
	function statusMenu(at: HTMLElement): void {
		const counts = new Map<ChatStatus, number>();
		for (const chat of shelf.chats.values()) {
			const value = statusOf(chat);
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		const choices = Object.keys(FILTERS) as NonNullable<ChatStatus>[];
		showContextMenu(menuGroups(
			[{ label: t('全部状态'), checked: !status, action: () => chooseStatus(null) }],
			choices.map((key) => ({ label: FILTERS[key](), checked: status === key, hint: String(counts.get(key) ?? 0), action: () => chooseStatus(key) })),
		), at);
	}
	function orderBy(next: FolderSort): void {
		setSort(next);
		keep(SORT_KEY, next);
	}
	/** Sort the folders and their contents. 最近 always keeps its day headings in chronological order. */
	const sorting = (): MenuItem[] => [
		{ label: t('课题按更新时间排序'), icon: Clock, checked: sort === 'time', action: () => orderBy('time') },
		{ label: t('课题按名称排序'), icon: ArrowDownAZ, checked: sort === 'name', action: () => orderBy('name') },
	];
	const folding = (): MenuItem[] => [
		{ label: t('全部折叠'), icon: ChevronsDownUp, action: () => changeFolds(() => ({ zones: [...ZONES], open: [] })) },
		{ label: t('全部展开'), icon: ChevronsUpDown, action: () => changeFolds(() => ({ zones: [], open: shelf.folders.map((folder) => folder.id) })) },
	];
	const reading = anyUnseen && { label: t('全部标为已读'), icon: CheckCheck, action: markAllSeen };
	function displayMenu(at: HTMLElement): void {
		showContextMenu(menuGroups(sorting(), folding(), [reading]), at);
	}
	/** A zone's name right-clicked (or ⇧F10): what is made in it, how it is sorted, folded. */
	function zoneMenu(row: Extract<Line, { kind: 'head' }>, at: { x: number; y: number } | HTMLElement): void {
		const topics = row.zone === 'topics';
		showContextMenu(
			menuGroups(
				[topics ? { label: t('新建课题文件夹'), icon: FolderPlus, action: () => setCreating({ parent: null }) } : row.zone === 'recent' && { label: t('新建对话'), icon: SquarePen, action: () => act.newChat() }],
				topics ? sorting() : [reading],
				[{ label: row.collapsed ? t('展开这一组') : t('收起这一组'), icon: row.collapsed ? ChevronDown : ChevronRight, action: () => toggleZone(row.zone) }, ...folding()],
			),
			at,
		);
	}

	if (!chats) return null;
	const empty = !filtering && !chats.length && !library?.folders.length;
	const nothingFound = filtering && !found?.folders.length && !found?.chats.length;
	return (
		<>
			{/* 新建对话: a row as Kettu's New session, the list's own tools at its end. */}
			<div className="chat-tree-tools flex flex-none items-center gap-0.5 px-2 pt-2 pb-1" hidden={hidden}>
				<button
					id="new-chat"
					type="button"
					data-tip={managedFolder && !managedFolder.archived ? t('在「{name}」里新建对话', { name: managedFolder.name }) : t('新建对话')}
					aria-label={managedFolder && !managedFolder.archived ? t('在「{name}」里新建对话', { name: managedFolder.name }) : t('新建对话')}
					className={cn('flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-(length:--retainnote-fs-ui) text-foreground outline-none select-none hover:bg-(--retainnote-hover)', FOCUS_RING)}
					onClick={() => act.newChat()}
				>
					<Plus aria-hidden className="size-4 flex-none text-muted-foreground" />
					<span className="min-w-0 flex-1 truncate">{t('新建对话')}</span>
				</button>
				<button
					id="chat-search-toggle"
					ref={searchButton}
					type="button"
					className={cn(ICON_BUTTON, 'aria-expanded:text-foreground')}
					aria-expanded={searching || Boolean(query)}
					data-tip={t('搜索对话')}
					aria-label={t('搜索对话')}
					// The field keeps the focus till the click: left empty by the press, it would go away and be asked for again.
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => {
						if (!searching && !query) return openSearch();
						search('');
						closeSearch();
					}}
				>
					<Search aria-hidden className="size-4" />
				</button>
				<button id="chat-status-filter" type="button" aria-pressed={Boolean(status)} aria-haspopup="menu" className={cn(ICON_BUTTON, 'aria-pressed:text-foreground')} data-tip={t('按状态筛选')} aria-label={t('按状态筛选')} onClick={(event) => statusMenu(event.currentTarget)}>
					<ListFilter aria-hidden className="size-4" />
				</button>
				<button id="chat-new-topic" type="button" className={ICON_BUTTON} data-tip={t('新建课题文件夹')} aria-label={t('新建课题文件夹')} onClick={() => setCreating({ parent: null })}>
					<FolderPlus aria-hidden className="size-4" />
				</button>
				<button id="chat-list-display" type="button" className={ICON_BUTTON} aria-haspopup="menu" data-tip={t('对话列表的显示方式')} aria-label={t('对话列表的显示方式')} onClick={(event) => displayMenu(event.currentTarget)}>
					<Ellipsis aria-hidden className="size-4" />
				</button>
			</div>
			{(searching || query) && (
				<div
					className="chat-search flex flex-none items-center px-2 pb-1"
					hidden={hidden}
					onBlur={(event) => {
						if (!event.currentTarget.contains(event.relatedTarget)) leftSearch();
					}}
				>
					<SearchInput
						id="chat-filter"
						inputRef={filterBox}
						value={query}
						placeholder={t('搜索对话…')}
						label={t('找对话或文件夹')}
						onSearch={search}
						onClose={() => (status ? chooseStatus(null) : closeSearch())}
						onEnter={(typed) => {
							// The first found opened (a conversation before a folder).
							const result = find(typed);
							if (result?.chats[0]) act.openChat(result.chats[0].chat.id);
							else if (result?.folders[0]) act.manageChats({ place: placeKey({ kind: 'folder', id: result.folders[0].folder.id }) });
						}}
						onDown={() => {
							focusNext.current = FIRST;
							setFocusRound((round) => round + 1);
						}}
					/>
				</div>
			)}
			{creating && !hidden && (
				<div className="mx-2 mb-1 flex items-center gap-1 px-1 py-1 text-muted-foreground">
					<FolderPlus aria-hidden className="size-3.5 flex-none" />
					<NameInput initial="" className="chat-new-folder-name" label={creating.parent ? t('在「{name}」里新建子文件夹', { name: shelf.byId.get(creating.parent)?.name ?? '' }) : t('课题名称')} onDone={(name) => void createFolder(name)} />
				</div>
			)}
			{status && !hidden && (
				<div className="mx-2 mb-1 flex items-center">
					<button type="button" id="chat-clear-status" className="inline-flex h-6 items-center gap-1.5 rounded-md bg-accent px-2 text-(length:--retainnote-fs-caption) hover:bg-(--retainnote-pressed)" aria-label={t('清除状态筛选')} onClick={() => chooseStatus(null)}>
						<StatusMark status={status} />
						{FILTERS[status]()} · {found?.chats.length ?? 0}
						<X aria-hidden className="size-3" />
					</button>
				</div>
			)}
			<nav
				id="chat-list"
				aria-label={t('对话列表')}
				className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2"
				hidden={hidden}
				onPointerOver={looking?.onPointerOver}
				onPointerLeave={looking?.onPointerLeave}
				onClick={(event) => {
					// Empty space clicked: those chosen let go of.
					if (selected.length && !(event.target as HTMLElement).closest('[data-key]')) setSelected([]);
				}}
			>
				<div ref={listBox} role="list" data-place={filtering ? 'found' : 'short'} data-focus-round={focusRound} className={cn('chat-short flex flex-col', filtering && 'chat-found')} onKeyDown={keyDown}>
					{rows.map((row, at) =>
						// Separate consecutive zones without pushing the list down before the first one.
						row.kind === 'head' && at > 0 ? (
							<div key={row.key} className="pt-2">
								{line(row)}
							</div>
						) : (
							line(row)
						),
					)}
				</div>
				{/* OpenChamber's empty states: nothing found, nothing yet. */}
				{nothingFound && (
					<div className="chat-list-none py-6 text-center text-muted-foreground">
						<p className="text-(length:--retainnote-fs-ui) font-semibold">{t('没有找到')}</p>
						<p className="mt-1 text-(length:--retainnote-fs-caption)">{status ? t('试试其他状态，或清除筛选') : t('换个标题、拼音或文件夹的名字试试')}</p>
					</div>
				)}
				{empty && (
					<div className="chat-list-empty px-2 py-6 text-center text-muted-foreground">
						<p className="text-(length:--retainnote-fs-ui) font-semibold">{t('还没有对话')}</p>
						<p className="mt-1 text-(length:--retainnote-fs-caption) leading-normal">{t('＋ 开一个，或在右边的 AI 面板里说话')}</p>
					</div>
				)}
			</nav>
			{/* What was just done to a conversation (deleted, archived), undoable a while: under the list (in 对话管理, at its foot). */}
			{!hidden && chatUndo && !chatManage && (
				<div className="chat-undo mx-2 mt-1 flex h-8 flex-none items-center gap-2 rounded-md border border-border bg-background pr-1 pl-2.5 text-(length:--retainnote-fs-caption) text-muted-foreground" role="status">
					<span className="min-w-0 flex-1 truncate">{chatUndo.text}</span>
					<button type="button" className="chat-undo-button flex-none rounded-xs px-1.5 py-0.5 font-medium text-foreground hover:bg-(--retainnote-hover)" onClick={chatUndo.undo}>
						{t('撤销')}
					</button>
				</div>
			)}
			{/* 对话管理: all the conversations and their folders, a Finder window in the middle (⌘⇧O). */}
			<div className="px-2 pt-1" hidden={hidden}>
				<button
					id="open-chat-manager"
					type="button"
					aria-pressed={Boolean(chatManage)}
					data-tip={t('对话管理')}
					data-tip-keys={keyShown(APP_KEYS.manageChats)}
					className={cn('relative flex h-7 w-full flex-none items-center gap-2 rounded-md px-2 text-left text-(length:--retainnote-fs-caption) text-muted-foreground outline-none select-none hover:bg-(--retainnote-hover) hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground', FOCUS_RING)}
					onClick={() => act.manageChats({})}
				>
					<Folders aria-hidden className="size-3.5 flex-none" />
					<span className="min-w-0 flex-1 truncate">{t('对话管理')}</span>
					{total > 0 && <span className="chat-manager-count text-(length:--retainnote-fs-caption) tabular-nums">{total}</span>}
					<ChevronRight aria-hidden className="size-3.5 flex-none opacity-70" />
				</button>
			</div>
			{picker && <ChatFolderPicker ids={picker.ids} folders={picker.folders} at={picker.at} library={library} onClose={() => setPicker(null)} onPicked={() => setSelected([])} />}
		</>
	);
}
