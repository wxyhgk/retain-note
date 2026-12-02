import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronRight, Folder, Folders, MessageSquareText, Plus, Search, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { arriveNew } from '@retainnote/ui/arrive';
import type { ChatLibraryShown } from '../api/library';
import { acceptSuggestion, dismissSuggestion } from '../api/chat-tidy';
import { showContextMenu } from '../common/context-menu';
import { useStore } from '../common/store';
import { hasDraft } from '../common/chat-drafts';
import { AgentLogo } from '../ai/logos/AgentLogo';
import { ChatFolderPicker } from './ChatFolderPicker';
import { ROOT_PLACE, chatKey, countLive, dropPlan, filterShelf, folderKey, homeOf, placeKey, placeOfKey, rangeOf, rowShowing, shelve, sidebarSections, type ChatRow, type FolderRow } from './chat-shelf';
import { folderDot } from './chat-status';
import { Dot, NameInput, StatusWords, TeamLogos, applyDrop, chatDrag, selectionMenu, startDrag, suggestionOf, useStatusOf, when } from './chat-ui';
import { useActions, useShell } from './shell-state';

/** 要你处理 in the column: at most this many (the rest in 对话管理). */
const ATTENTION_MAX = 20;
/** What the filter lists in the column: at most this many folders and conversations (all of them in 对话管理). */
const FOUND_FOLDERS_MAX = 5;
const FOUND_CHATS_MAX = 30;

/**
 * A row of the column: a heading over a group, a folder or a conversation, a line that leads on (「全部 N 个」 into
 * 对话管理, 「在对话内容里搜」 into 搜索对话).
 */
type SideRow = { kind: 'head'; key: string; title: string; count?: number } | { kind: 'more'; key: string; label: string; go(): void } | FolderRow | ChatRow;

/** A line, as the left column's other rows (SidebarButtons.tsx ROW): 32px, 6px round, hovered and chosen alike. */
const ROW = 'group/row relative flex h-8 w-full flex-none cursor-default items-center gap-2 rounded-sm pr-2 pl-2 text-left text-(length:--retainnote-fs-body) text-foreground outline-none select-none hover:bg-(--retainnote-hover) focus-visible:bg-(--retainnote-hover) focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]';
/** The place a drag would go: lit. */
const LIT = 'bg-accent shadow-[inset_0_0_0_1.5px_rgb(var(--gray-dark))] hover:bg-accent';
const ICON_BUTTON = 'grid size-7 flex-none place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--retainnote-hover) hover:text-foreground focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)] disabled:pointer-events-none disabled:opacity-35';

/**
 * The conversations of AI 问答 in the left column, short and the same every time (the author's call, 2026-12-02: a file
 * manager squeezed into the column was no overview): the filter (finds any conversation, or folder, with where it is);
 * 要你处理 (waiting for the author, at work, failed, done unseen); 置顶 (conversations and folders pinned: a folder opens
 * 对话管理 there); 最近 (the latest ten of the others); at the foot 「对话管理」, the whole of them as a Finder window
 * (ChatManager.tsx). Each conversation listed once. A conversation's menu moves, pins, archives, renames and deletes it;
 * its name typed in place; dragged onto a folder here (or in 对话管理) it goes there, onto the AI panel's input it is
 * given with what is said. The one shown is lit. Several chosen as in Finder (⌘-click turns one over, ⇧-click a run of
 * them as listed; the one shown counts as chosen when the first is added): dragged together, their menu for all of them,
 * ⌫ deletes them (撤销 under the list), Escape lets go of them. A plain click still opens the one clicked.
 */
export function ChatList({ chats, chosen: shown, library, hidden, looking }: { chats: Conversation[] | null; chosen: string | null; library: ChatLibraryShown | null; hidden?: boolean; looking?: { onPointerOver(event: { target: EventTarget | null }): void; onPointerLeave(): void } }) {
	const act = useActions();
	const { chatManage, chatUndo } = useShell();
	const { dragged } = useStore(chatDrag);
	const [query, setQuery] = useState('');
	const [focusKey, setFocusKey] = useState<string | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [lit, setLit] = useState<string | null>(null);
	const [picker, setPicker] = useState<{ ids: string[]; folders: string[]; at: { x: number; y: number } } | null>(null);
	const listBox = useRef<HTMLDivElement>(null);
	const { statusOf, marks } = useStatusOf(shown);
	/** The rows chosen (⌘, ⇧), by key; none: just the one shown, as always. Where a ⇧-click runs from. */
	const [selected, setSelected] = useState<string[]>([]);
	const anchor = useRef<string | null>(null);

	const shelf = useMemo(() => shelve(chats ?? [], library), [chats, library]);
	const filtering = query.trim().length > 0;
	const found = useMemo(() => (filtering ? filterShelf(chats ?? [], library, query) : null), [chats, library, query, filtering]);
	const rows = useMemo<SideRow[]>(() => {
		if (found) {
			const folders = found.folders.slice(0, FOUND_FOLDERS_MAX).map(({ folder, path }): FolderRow => {
				const inside = shelf.inFolder.get(folder.id) ?? [];
				return { kind: 'folder', key: folderKey(folder.id), folder, path: path.split(' / ').slice(0, -1).join(' / '), count: inside.length, inside };
			});
			const listed = found.chats.slice(0, FOUND_CHATS_MAX).map(({ chat, path, archived }): ChatRow => ({ kind: 'chat', key: chatKey(chat.id), chat, path, archived }));
			const all = found.chats.length + found.folders.length;
			return [
				...folders,
				...listed,
				...(all > listed.length + folders.length ? [{ kind: 'more', key: 'more:found', label: t('全部 {count} 个结果', { count: all }), go: () => act.manageChats({ place: 'root', query }) } as SideRow] : []),
				{ kind: 'more', key: 'more:deep', label: t('在对话内容里搜「{query}」', { query: query.trim() }), go: () => act.searchChats(query.trim()) },
			];
		}
		const sections = sidebarSections(shelf, statusOf);
		const out: SideRow[] = [];
		if (sections.attention.length) {
			out.push({ kind: 'head', key: 'head:attention', title: t('要你处理'), count: sections.attention.length }, ...sections.attention.slice(0, ATTENTION_MAX));
			if (sections.attention.length > ATTENTION_MAX) out.push({ kind: 'more', key: 'more:attention', label: t('全部 {count} 个', { count: sections.attention.length }), go: () => act.manageChats({ place: 'attention' }) });
		}
		if (sections.pinned.length) out.push({ kind: 'head', key: 'head:pinned', title: t('置顶') }, ...sections.pinned);
		if (sections.recent.length) out.push({ kind: 'head', key: 'head:recent', title: t('最近') }, ...sections.recent);
		return out;
		// statusOf reads when each was seen (marks) and the one shown.
	}, [shelf, found, marks, shown]);
	const total = useMemo(() => countLive(shelf), [shelf]);
	const focusable = (row: SideRow) => row.kind !== 'head';
	const rowFocusKey = focusKey && rows.some((row) => row.key === focusKey) ? focusKey : (rows.find(focusable)?.key ?? null);
	const shownParent = shown ? (shelf.chats.get(shown)?.delegatedFrom?.conversationId ?? null) : null;
	const managing = chatManage ? placeOfKey(chatManage.place) : null;
	const managedFolder = managing?.kind === 'folder' ? shelf.byId.get(managing.id) : undefined;
	/** The rows that can be chosen (conversations and folders) in the order listed; the one showing the conversation shown. */
	const pickable = useMemo(() => rows.filter((row): row is ChatRow | FolderRow => row.kind === 'chat' || row.kind === 'folder'), [rows]);
	const pickKeys = useMemo(() => pickable.map((row) => row.key), [pickable]);
	const shownKey = shown ? (rows[rowShowing(shelf, rows, shown)]?.key ?? null) : null;
	const chosenRows = useMemo(() => pickable.filter((row) => selected.includes(row.key)), [pickable, selected]);
	// Those chosen no longer listed (deleted, moved out of sight, the filter changed) let go of.
	useEffect(() => {
		setSelected((was) => (was.some((key) => !pickKeys.includes(key)) ? was.filter((key) => pickKeys.includes(key)) : was));
	}, [pickKeys]);
	// Another conversation shown: a ⇧-click runs from it.
	useEffect(() => {
		anchor.current = null;
	}, [shown]);

	// The conversation shown (opened here, from ⌘K, a link, 对话管理, a new one): its row brought into sight when listed.
	useEffect(() => {
		if (!shown) return;
		const at = rowShowing(shelf, rows, shown);
		if (at >= 0) listBox.current?.querySelector(`[data-key="${CSS.escape(rows[at]!.key)}"]`)?.scrollIntoView({ block: 'nearest' });
	}, [shown, rows]);

	/** A row focused once it is drawn (the arrows). */
	const focusNext = useRef<string | null>(null);
	useLayoutEffect(() => {
		const key = focusNext.current;
		if (!key) return;
		const element = listBox.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
		if (!element) return;
		focusNext.current = null;
		element.focus({ preventScroll: true });
		element.scrollIntoView({ block: 'nearest' });
	});
	function focusRow(key: string): void {
		setFocusKey(key);
		focusNext.current = key;
	}
	function moveFocus(from: number, step: number): void {
		for (let at = from + step; at >= 0 && at < rows.length; at += step) if (focusable(rows[at]!)) return focusRow(rows[at]!.key);
	}

	// A conversation or a folder come since the list was drawn: rising in (ui/arrive.ts).
	const rowsSeen = useRef<Set<string> | null>(null);
	useLayoutEffect(() => arriveNew(listBox.current, '[data-key]', (row) => row.dataset.key, rowsSeen));

	/** A row chosen (Enter, a click): a conversation shown; a folder opened in 对话管理; a line leading on followed. */
	function activate(row: SideRow): void {
		if (row.kind === 'chat') act.openChat(row.chat.id);
		else if (row.kind === 'folder') act.manageChats({ place: placeKey({ kind: 'folder', id: row.folder.id }) });
		else if (row.kind === 'more') row.go();
	}
	function renamed(row: SideRow, typed: string | null): void {
		setRenaming(null);
		const name = typed?.trim();
		if (!name) return;
		if (row.kind === 'chat') act.renameChat(row.chat, name);
		else if (row.kind === 'folder' && name !== row.folder.name) void act.changeChatFolder(row.folder.id, { name });
	}
	/** 对话管理 opened where `id` lives, its row chosen there (a 子 AI's: the one it was delegated from). */
	function reveal(id: string): void {
		let chat = shelf.chats.get(id);
		for (let hops = 0; chat?.delegatedFrom?.conversationId && hops < 4; hops += 1) chat = shelf.chats.get(chat.delegatedFrom.conversationId) ?? chat;
		act.manageChats({ place: placeKey(homeOf(shelf, id) ?? ROOT_PLACE), select: chatKey(chat?.id ?? id) });
	}

	/**
	 * A click on a row: ⌘ (Ctrl) turns it over in those chosen (the one shown joining them when it is the first), ⇧
	 * chooses those from the last clicked (or the one shown) to it as listed; true then. A plain click lets go of them
	 * (false: the row is opened as always).
	 */
	function choose(event: MouseEvent<HTMLElement>, row: ChatRow | FolderRow): boolean {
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
	function dragFrom(event: DragEvent, row: ChatRow | FolderRow): void {
		const list = selected.length > 1 && selected.includes(row.key) ? chosenRows : [row];
		startDrag(
			event,
			{ chats: list.flatMap((each) => (each.kind === 'chat' ? [each.chat.id] : [])), folders: list.flatMap((each) => (each.kind === 'folder' ? [each.folder.id] : [])) },
			list.map((each) => (each.kind === 'folder' ? each.folder.name : each.chat.title || t('新对话'))),
		);
	}

	function menuOf(row: ChatRow | FolderRow, at: { x: number; y: number } | HTMLElement): void {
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
					done: () => setSelected([]),
				}),
				at,
			);
			return;
		}
		if (selected.length) setSelected([]);
		if (row.kind === 'chat') {
			const { chat } = row;
			showContextMenu(selectionMenu({ chats: [chat], folders: [], library, act, rename: () => setRenaming(row.key), move: () => setPicker({ ids: [chat.id], folders: [], at: point }), reveal: () => reveal(chat.id) }), at);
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
		} else if (event.key === 'Enter') {
			event.preventDefault();
			activate(row);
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

	function line(row: SideRow): ReactNode {
		const key = row.key;
		if (row.kind === 'head') {
			return (
				<div key={key} data-head={key.slice('head:'.length)} className="chat-head flex h-7 flex-none items-end gap-1.5 px-2 pb-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground select-none">
					<span>{row.title}</span>
					{row.count !== undefined && <span className="chat-head-count text-foreground tabular-nums">{row.count}</span>}
				</div>
			);
		}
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
				<div key={key} {...common} role="button" data-more={key.slice('more:'.length)} onClick={() => (setSelected([]), row.go())} className={cn('chat-more', ROW, 'text-(length:--retainnote-fs-ui) text-muted-foreground')}>
					{key === 'more:deep' ? <MessageSquareText aria-hidden className="size-3.5 flex-none" strokeWidth={1.75} /> : <Folders aria-hidden className="size-3.5 flex-none" strokeWidth={1.75} />}
					<span className="min-w-0 flex-1 truncate">{row.label}</span>
					<ChevronRight aria-hidden className="size-3.5 flex-none opacity-70" />
				</div>
			);
		}
		if (row.kind === 'folder') {
			const { folder } = row;
			const naming = renaming === key;
			return (
				<div
					key={key}
					{...common}
					role="button"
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
					onMouseDown={(event) => event.shiftKey && event.preventDefault()}
					onClick={(event) => !naming && !choose(event, row) && activate(row)}
					onContextMenu={(event) => {
						event.preventDefault();
						menuOf(row, { x: event.clientX, y: event.clientY });
					}}
					data-folder={folder.id}
					data-in={folder.parent ?? undefined}
					data-pinned={folder.pinned || undefined}
					aria-label={row.count ? t('{name}（{count} 个对话）', { name: folder.name, count: row.count }) : folder.name}
					title={row.path ? `${row.path} / ${folder.name}` : folder.name}
					className={cn('chat-folder-row', ROW, naming && 'bg-(--retainnote-hover)', lit === key && dragged && LIT, (selected.length ? isChosen : managedFolder?.id === folder.id) && 'bg-accent hover:bg-accent', dragged?.folders.includes(folder.id) && 'opacity-50')}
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
							<Dot dot={folderDot(row.inside.map(statusOf))} />
							{row.count > 0 && <span className="chat-folder-count text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{row.count}</span>}
						</>
					)}
				</div>
			);
		}

		const { chat } = row;
		const placed = library?.chats[chat.id];
		const byAi = placed?.by === 'ai' && Boolean(placed.was);
		const suggest = suggestionOf(library, chat);
		const path = row.archived && filtering ? (row.path ? t('{path} · 已归档', { path: row.path }) : t('已归档')) : row.path;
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
				role="button"
				draggable={!naming}
				onDragStart={(event) => dragFrom(event, row)}
				onMouseDown={(event) => event.shiftKey && event.preventDefault()}
				onClick={(event) => !naming && !choose(event, row) && activate(row)}
				onDoubleClick={(event) => !event.metaKey && !event.ctrlKey && !event.shiftKey && setRenaming(key)}
				onContextMenu={(event) => {
					event.preventDefault();
					menuOf(row, { x: event.clientX, y: event.clientY });
				}}
				aria-current={chat.id === shown ? 'true' : undefined}
				data-chat={chat.id}
				data-in={placed?.folder ?? undefined}
				data-pinned={placed?.pinned || undefined}
				title={[chat.title || t('新对话'), chat.agent.name, row.path, when(chat.updated)].filter(Boolean).join(' · ')}
				className={cn('chat-row flex flex-none flex-col rounded-sm outline-none select-none focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]', chat.id === shown && 'active', holdsShown && 'holds-shown', dragged?.chats.includes(chat.id) && 'opacity-50')}
			>
				{/* Lit: those chosen; none chosen, the one shown (or the one it was delegated from). */}
				<div className={cn(ROW, 'focus-visible:shadow-none', (selected.length ? isChosen : chat.id === shown || holdsShown) && 'bg-accent hover:bg-accent')}>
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
					{/* Where it is (waiting for the author, at work, failed, done unseen); found: where it is kept; else when. */}
					{naming ? null : status ? (
						<StatusWords status={status} />
					) : filtering && path ? (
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

	if (!chats) return null;
	const empty = !filtering && !chats.length && !library?.folders.length;
	return (
		<>
			{/* The filter (any conversation or folder, with where it is) and ＋ (a new conversation). */}
			<div className="chat-search flex items-center gap-1 px-2 pt-2 pb-1" hidden={hidden}>
				<div className="relative flex h-7 min-w-0 flex-1 items-center rounded-md bg-(--retainnote-hover) px-2 text-muted-foreground focus-within:bg-accent">
					<Search aria-hidden className="size-3.5 flex-none" />
					<input
						id="chat-filter"
						type="text"
						value={query}
						placeholder={t('找对话…')}
						aria-label={t('找对话或文件夹')}
						className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
						onChange={(event) => {
							setQuery(event.target.value);
							rowsSeen.current = null;
						}}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing) return;
							if (event.key === 'Escape') setQuery('');
							else if (event.key === 'ArrowDown') {
								// Into the list: its first line.
								event.preventDefault();
								const first = rows.find(focusable);
								if (first) focusRow(first.key);
							} else if (event.key === 'Enter') {
								const first = rows.find((row) => row.kind === 'chat') ?? rows.find((row) => row.kind === 'folder');
								if (first) activate(first);
							}
						}}
					/>
					{filtering && (
						<button type="button" className="grid size-5 place-items-center rounded-xs hover:bg-(--retainnote-pressed) hover:text-foreground" aria-label={t('清除')} onClick={() => setQuery('')}>
							<X aria-hidden className="size-3.5" />
						</button>
					)}
				</div>
				<button id="new-chat" type="button" className={ICON_BUTTON} title={managedFolder && !managedFolder.archived ? t('在「{name}」里新建对话', { name: managedFolder.name }) : t('新建对话')} aria-label={t('新建对话')} onClick={() => act.newChat()}>
					<Plus aria-hidden className="size-4" />
				</button>
			</div>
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
				<div ref={listBox} role="list" data-place={filtering ? 'found' : 'short'} className={cn('chat-short flex flex-col', filtering && 'chat-found')} onKeyDown={keyDown}>
					{rows.map(line)}
				</div>
				{filtering && !found?.folders.length && !found?.chats.length && <p className="mx-2 mt-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到')}</p>}
				{empty && <p className="chat-list-empty mx-2 mt-0.5 mb-1.5 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('还没有对话。＋ 开一个，或在右边的 AI 面板里说话')}</p>}
			</nav>
			{/* What was just done to a conversation (deleted, archived), undoable a while: under the list (in 对话管理, at its foot). */}
			{!hidden && chatUndo && !chatManage && (
				<div className="chat-undo mx-2 mt-1 flex h-8 flex-none items-center gap-2 rounded-sm bg-(--retainnote-hover) pr-1 pl-2.5 text-(length:--retainnote-fs-caption) text-muted-foreground" role="status">
					<span className="min-w-0 flex-1 truncate">{chatUndo.text}</span>
					<button type="button" className="chat-undo-button flex-none rounded-xs px-1.5 py-0.5 font-medium text-foreground hover:bg-(--retainnote-pressed)" onClick={chatUndo.undo}>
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
					title={t('对话管理（⌘⇧O）')}
					className={cn(ROW, 'text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground')}
					onClick={() => act.manageChats({})}
				>
					<Folders aria-hidden className="size-4 flex-none" strokeWidth={1.75} />
					<span className="min-w-0 flex-1 truncate">{t('对话管理')}</span>
					{total > 0 && <span className="chat-manager-count text-(length:--retainnote-fs-caption) tabular-nums">{total}</span>}
					<ChevronRight aria-hidden className="size-3.5 flex-none opacity-70" />
				</button>
			</div>
			{picker && <ChatFolderPicker ids={picker.ids} folders={picker.folders} at={picker.at} library={library} onClose={() => setPicker(null)} onPicked={() => setSelected([])} />}
		</>
	);
}
