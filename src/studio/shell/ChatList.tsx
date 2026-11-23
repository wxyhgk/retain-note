import { createContext, useContext, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Archive, ArchiveRestore, ChevronRight, Ellipsis, Folder, FolderInput, FolderOpen, FolderPlus, PencilLine, Pin, PinOff, Plus, Search, Trash2, Undo2, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@studio/lib/utils';
import type { ChatFolder, ChatLibraryShown } from '../api/library';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { keep, kept } from '../common/kept';
import { ChatFolderPicker } from './ChatFolderPicker';
import { RECENT_DAYS, filterShelf, foldersAbove, isBusy, shelve, splitEarlier, type FolderNode } from './chat-shelf';
import { useActions } from './shell-state';
import { acceptSuggestion, dismissSuggestion } from '../api/chat-tidy';

/** When a conversation was last spoken in: the time today, else the day. */
export function when(iso: string | undefined, now = new Date()): string {
	const date = new Date(iso ?? '');
	if (Number.isNaN(date.getTime())) return '';
	const pad = (value: number) => String(value).padStart(2, '0');
	if (date.toDateString() === now.toDateString()) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()}`;
}

/** The folders unfolded, and the parts of the list folded (置顶, 最近…; 已归档 and 其他文件夹 folded till unfolded): kept. */
const OPEN_KEY = 'studio.chats.open';
const SECTIONS_KEY = 'studio.chats.sections';
const isFlags = (value: unknown) => typeof value === 'object' && !Array.isArray(value);
/** How far in each level is (a folder's icon and the space after it: what is in it starts under its name). */
const STEP = 22;
const DEPTH_MAX = 4;

/** What is being dragged: conversations (one, or those chosen), or a folder. */
type Drag = { kind: 'chats'; ids: string[] } | { kind: 'folder'; id: string };
/** Where it would go: into a folder, or a part of the list (out of any folder, the top, pinned, archived). */
type DropOn = { folder: string } | { part: 'folders' | 'loose' | 'pinned' | 'archived' };
const sameDrop = (a: DropOn | null, b: DropOn | null) => JSON.stringify(a) === JSON.stringify(b);

type ListContext = {
	library: ChatLibraryShown | null;
	shown: string | null;
	chosen: Set<string>;
	open: Record<string, boolean>;
	setOpen(id: string, open: boolean): void;
	drag: Drag | null;
	setDrag(drag: Drag | null): void;
	dropOn: DropOn | null;
	setDropOn(drop: DropOn | null): void;
	/** Let go of over `on`: moved there. */
	dropped(on: DropOn): void;
	click(chat: Conversation, event: MouseEvent): void;
	chatMenu(chat: Conversation, at: { x: number; y: number } | HTMLElement): void;
	folderMenu(node: FolderNode, at: { x: number; y: number } | HTMLElement): void;
	/** A new folder's name being typed, under `parent` (null: at the top). */
	naming: { parent: string | null } | null;
	setNaming(naming: { parent: string | null } | null): void;
	renaming: string | null;
	setRenaming(id: string | null): void;
};
const Context = createContext<ListContext | null>(null);
const useList = () => useContext(Context)!;

/** A part of the list may take what is dragged: where it would go, or null. */
function takes(drag: Drag | null, on: DropOn, library: ChatLibraryShown | null): boolean {
	if (!drag) return false;
	if ('folder' in on) {
		if (drag.kind === 'chats') return true;
		// A folder not into itself, nor into one inside it, nor where it is.
		const folders = library?.folders ?? [];
		if (drag.id === on.folder || foldersAbove(folders, on.folder).includes(drag.id)) return false;
		return folders.find((folder) => folder.id === drag.id)?.parent !== on.folder;
	}
	if (on.part === 'loose') return drag.kind === 'chats';
	if (on.part === 'folders') return drag.kind === 'folder' && Boolean(library?.folders.find((folder) => folder.id === drag.id)?.parent);
	return true;
}

/** Where a row may be dropped on: its handlers, and whether it is lit as the place. */
function useDropTarget(on: DropOn): { lit: boolean; handlers: { onDragOver(event: DragEvent): void; onDragLeave(event: DragEvent): void; onDrop(event: DragEvent): void } } {
	const list = useList();
	const ok = takes(list.drag, on, list.library);
	return {
		lit: ok && sameDrop(list.dropOn, on),
		handlers: {
			onDragOver(event) {
				if (!ok) return;
				event.preventDefault();
				event.stopPropagation();
				event.dataTransfer.dropEffect = 'move';
				if (!sameDrop(list.dropOn, on)) list.setDropOn(on);
			},
			onDragLeave(event) {
				if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
				if (sameDrop(list.dropOn, on)) list.setDropOn(null);
			},
			onDrop(event) {
				if (!ok) return;
				event.preventDefault();
				event.stopPropagation();
				list.dropped(on);
			},
		},
	};
}

const LIT = 'bg-[var(--studio-fill-2)] shadow-[inset_0_0_0_1.5px_rgb(var(--gray-dark))]';
const ROW = 'group/row relative flex h-[29px] w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] text-foreground outline-none hover:bg-[var(--studio-fill)] focus-visible:bg-[var(--studio-fill)]';

/** A part of the list: its name (a click folds it), what may be done (＋), and what is dragged onto it. */
function Part({ id, title, count, folded, onFold, add, drop, children }: { id: string; title: string; count?: number; folded: boolean; onFold(): void; add?: { label: string; run(): void }; drop?: DropOn; children: ReactNode }) {
	const target = useDropTarget(drop ?? { part: 'loose' });
	const handlers = drop ? target.handlers : {};
	return (
		<section className="chat-part mt-1.5 first:mt-0" data-part={id}>
			<div className={cn('group/part flex h-7 items-center rounded-md pr-1 pl-2', drop && target.lit && LIT)} {...handlers}>
				<button type="button" className="chat-part-title flex h-full min-w-0 flex-1 items-center gap-1 text-left text-[12px] font-medium text-muted-foreground hover:text-foreground" aria-expanded={!folded} onClick={onFold}>
					<span className="truncate">{count === undefined ? title : t('{title}（{count}）', { title, count })}</span>
					{/* Folded: the chevron always there, so a folded part never looks empty. */}
					<ChevronRight aria-hidden className={cn('size-3 flex-none opacity-0 transition-transform group-hover/part:opacity-100', !folded && 'rotate-90', folded && 'opacity-100')} />
				</button>
				{add && (
					<button type="button" className="grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 group-hover/part:opacity-100 hover:bg-[var(--studio-fill-2)] hover:text-foreground focus-visible:opacity-100" title={add.label} aria-label={add.label} onClick={add.run}>
						<Plus aria-hidden className="size-3.5" />
					</button>
				)}
			</div>
			{!folded && <div className="flex flex-col gap-px">{children}</div>}
		</section>
	);
}

/** A folder's name typed in place (a new folder, or one renamed): Enter or leaving keeps it, Escape gives it up. */
function NameInput({ depth, initial = '', label, onDone }: { depth: number; initial?: string; label: string; onDone(name: string | null): void }) {
	const done = useRef(false);
	const finish = (name: string | null) => {
		if (done.current) return;
		done.current = true;
		onDone(name?.trim() || null);
	};
	return (
		<div className="flex h-[29px] items-center gap-1.5 rounded-md bg-[var(--studio-fill)] pr-1.5" style={{ paddingLeft: 8 + depth * STEP }}>
			<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
			<input
				autoFocus
				defaultValue={initial}
				aria-label={label}
				placeholder={label}
				className="chat-folder-name h-6 min-w-0 flex-1 rounded-[5px] bg-[var(--surface)] px-1.5 text-[13px] shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.25)] outline-none placeholder:text-muted-foreground"
				onFocus={(event) => event.currentTarget.select()}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === 'Enter') finish(event.currentTarget.value);
					else if (event.key === 'Escape') finish(null);
				}}
				onBlur={(event) => finish(event.currentTarget.value)}
			/>
		</div>
	);
}

/** A conversation's line: its title, where it is (`path`, small and gray), placed by the AI, when; at work, so. */
function ChatRow({ chat, depth = 0, path }: { chat: Conversation; depth?: number; path?: string }) {
	const list = useList();
	const act = useActions();
	const placed = list.library?.chats[chat.id];
	const chosen = list.chosen.has(chat.id);
	const byAi = placed?.by === 'ai' && Boolean(placed.was);
	const suggest = placed?.suggest && !placed.archived ? placed.suggest : null;
	const suggested = suggest ? (suggest.folder ? (list.library?.folders.find((folder) => folder.id === suggest.folder)?.name ?? null) : suggest.newFolder ? t('新文件夹「{name}」', { name: suggest.newFolder.name }) : null) : null;
	const row = (
		<button
			type="button"
			data-chat={chat.id}
			draggable
			title={[chat.title || t('新对话'), chat.agent.name, path && when(chat.updated)].filter(Boolean).join(' · ')}
			className={cn('chat-row', ROW, chat.id === list.shown && 'active bg-[var(--studio-fill-2)] hover:bg-[var(--studio-fill-2)]', chosen && 'is-chosen bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] hover:bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))]', list.drag?.kind === 'chats' && list.drag.ids.includes(chat.id) && 'opacity-50')}
			style={{ paddingLeft: 8 + depth * STEP }}
			onClick={(event) => list.click(chat, event)}
			onDoubleClick={(event) => !event.metaKey && !event.shiftKey && !event.ctrlKey && act.renameChat(chat)}
			onContextMenu={(event) => {
				event.preventDefault();
				list.chatMenu(chat, { x: event.clientX, y: event.clientY });
			}}
			onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
				if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
					event.preventDefault();
					list.chatMenu(chat, event.currentTarget);
				}
			}}
			onDragStart={(event) => {
				const ids = chosen && list.chosen.size > 1 ? [...list.chosen] : [chat.id];
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData('text/plain', ids.length > 1 ? t('{count} 个对话', { count: ids.length }) : chat.title || chat.id);
				list.setDrag({ kind: 'chats', ids });
			}}
			onDragEnd={() => {
				list.setDrag(null);
				list.setDropOn(null);
			}}
		>
			<span className="chat-row-title min-w-0 flex-1 truncate">{chat.title || t('新对话')}</span>
			{byAi && (
				<span className="chat-row-ai flex-none rounded-[4px] bg-[var(--studio-fill-2)] px-1 text-xs leading-4 text-muted-foreground" title={t('AI 放到这里的。右键可以撤销')}>
					{t('AI 放的')}
				</span>
			)}
			{/* Where it is, in place of when (in the title's tooltip then): the line has room for one of them. */}
			{path && !isBusy(chat) ? (
				<span className="chat-row-folder max-w-[45%] flex-none truncate text-xs text-muted-foreground">{path}</span>
			) : (
				<span className="chat-row-when flex-none text-xs text-muted-foreground tabular-nums">{isBusy(chat) ? t('进行中') : when(chat.updated)}</span>
			)}
		</button>
	);
	if (!suggest || !suggested) return row;
	// 先问我: where the AI would put it, under it, quietly: 放进, or 不用 (not asked again).
	const answer = (accept: boolean) =>
		void (accept ? acceptSuggestion(chat.id) : dismissSuggestion(chat.id)).catch((error: unknown) => window.alert(error instanceof Error ? error.message : t('没能办到')));
	return (
		<>
			{row}
			<div className="chat-row-suggest flex items-center gap-1.5 pr-2 pb-1 text-xs text-muted-foreground" style={{ paddingLeft: 8 + depth * STEP + 4 }} title={suggest.why}>
				<span className="min-w-0 flex-1 truncate">{t('放进 {folder}？', { folder: suggested })}</span>
				<button type="button" className="chat-suggest-accept flex-none rounded px-1 text-foreground hover:bg-[var(--studio-fill-2)]" onClick={() => answer(true)}>
					{t('放进')}
				</button>
				<button type="button" className="chat-suggest-dismiss flex-none rounded px-1 hover:bg-[var(--studio-fill-2)]" onClick={() => answer(false)}>
					{t('不用')}
				</button>
			</div>
		</>
	);
}

/** A line that unfolds those folded away (更早, 其他文件夹). */
function MoreRow({ depth, label, open, onToggle, className }: { depth: number; label: string; open: boolean; onToggle(): void; className?: string }) {
	return (
		<button type="button" aria-expanded={open} className={cn(ROW, 'gap-1 text-[12.5px] text-muted-foreground hover:text-foreground', className)} style={{ paddingLeft: 8 + depth * STEP }} onClick={onToggle}>
			<ChevronRight aria-hidden className={cn('size-3.5 flex-none transition-transform', open && 'rotate-90')} />
			<span className="truncate">{label}</span>
		</button>
	);
}

/** A folder, and (unfolded) what is in it: its folders, then its conversations, newest first; older ones in 更早. */
function FolderBranch({ node, depth = 0 }: { node: FolderNode; depth?: number }) {
	const list = useList();
	const act = useActions();
	const { folder } = node;
	const open = Boolean(list.open[folder.id]);
	const [earlierOpen, setEarlierOpen] = useState(false);
	const target = useDropTarget({ folder: folder.id });
	const { recent, earlier } = useMemo(() => splitEarlier(node.chats), [node.chats]);
	const empty = !node.folders.length && !node.chats.length;
	if (list.renaming === folder.id)
		return (
			<NameInput
				depth={depth}
				initial={folder.name}
				label={t('文件夹的名字')}
				onDone={(name) => {
					list.setRenaming(null);
					if (name && name !== folder.name) void act.changeChatFolder(folder.id, { name });
				}}
			/>
		);
	return (
		<div className="chat-folder" data-folder={folder.id}>
			<div
				role="button"
				tabIndex={0}
				draggable
				aria-expanded={open}
				aria-label={node.count ? t('{name}（{count} 个对话）', { name: folder.name, count: node.count }) : folder.name}
				title={node.path}
				className={cn('chat-folder-row cursor-pointer', ROW, target.lit && LIT, list.drag?.kind === 'folder' && list.drag.id === folder.id && 'opacity-50')}
				style={{ paddingLeft: 8 + depth * STEP }}
				onClick={() => list.setOpen(folder.id, !open)}
				onKeyDown={(event) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						list.setOpen(folder.id, !open);
					} else if (event.key === 'ArrowRight' && !open) list.setOpen(folder.id, true);
					else if (event.key === 'ArrowLeft' && open) list.setOpen(folder.id, false);
					else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
						event.preventDefault();
						list.folderMenu(node, event.currentTarget);
					}
				}}
				onContextMenu={(event) => {
					event.preventDefault();
					list.folderMenu(node, { x: event.clientX, y: event.clientY });
				}}
				onDragStart={(event) => {
					event.dataTransfer.effectAllowed = 'move';
					event.dataTransfer.setData('text/plain', folder.name);
					list.setDrag({ kind: 'folder', id: folder.id });
				}}
				onDragEnd={() => {
					list.setDrag(null);
					list.setDropOn(null);
				}}
				{...target.handlers}
			>
				{/* As in Notion: the folder's icon, its chevron in its place on hover. */}
				<span className="relative grid size-4 flex-none place-items-center text-muted-foreground">
					{open ? <FolderOpen aria-hidden className="size-4 group-hover/row:invisible" /> : <Folder aria-hidden className="size-4 group-hover/row:invisible" />}
					<ChevronRight aria-hidden className={cn('invisible absolute size-3.5 transition-transform group-hover/row:visible', open && 'rotate-90')} />
				</span>
				<span className="chat-folder-title ml-0.5 min-w-0 flex-1 truncate">{folder.name}</span>
				<span className="flex flex-none items-center gap-1.5 group-hover/row:hidden group-focus-visible/row:hidden group-has-focus-visible/row:hidden">
					{node.busy && <span aria-label={t('里面有对话在进行')} title={t('里面有对话在进行')} className="chat-folder-busy size-1.5 rounded-full bg-foreground/70" />}
					{node.count > 0 && <span className="chat-folder-count text-xs text-muted-foreground tabular-nums">{node.count}</span>}
				</span>
				<span className="hidden flex-none items-center group-hover/row:flex group-focus-visible/row:flex group-has-focus-visible/row:flex">
					<button
						type="button"
						className="grid size-5 place-items-center rounded-[5px] text-muted-foreground hover:bg-[var(--studio-fill-3)] hover:text-foreground"
						title={t('在这里新建对话')}
						aria-label={t('在「{name}」里新建对话', { name: folder.name })}
						onClick={(event) => {
							event.stopPropagation();
							list.setOpen(folder.id, true);
							act.newChatIn(folder.id);
						}}
					>
						<Plus aria-hidden className="size-3.5" />
					</button>
					<button
						type="button"
						className="grid size-5 place-items-center rounded-[5px] text-muted-foreground hover:bg-[var(--studio-fill-3)] hover:text-foreground"
						title={t('更多操作')}
						aria-label={t('{name} 的更多操作', { name: folder.name })}
						onClick={(event) => {
							event.stopPropagation();
							list.folderMenu(node, event.currentTarget);
						}}
					>
						<Ellipsis aria-hidden className="size-3.5" />
					</button>
				</span>
			</div>
			{open && (
				<div className="flex flex-col gap-px pt-px">
					{list.naming?.parent === folder.id && <NewFolderInput depth={depth + 1} parent={folder.id} />}
					{node.folders.map((child) => (
						<FolderBranch key={child.folder.id} node={child} depth={depth + 1} />
					))}
					{recent.map((chat) => (
						<ChatRow key={chat.id} chat={chat} depth={depth + 1} />
					))}
					{earlier.length > 0 && <MoreRow depth={depth + 1} label={t('更早（{count}）', { count: earlier.length })} open={earlierOpen} onToggle={() => setEarlierOpen(!earlierOpen)} className="chat-earlier" />}
					{earlierOpen && earlier.map((chat) => <ChatRow key={chat.id} chat={chat} depth={depth + 1} />)}
					{empty && list.naming?.parent !== folder.id && (
						<p className="flex h-[26px] items-center text-xs text-muted-foreground/80" style={{ paddingLeft: 8 + (depth + 1) * STEP }}>
							{t('空的：把对话拖进来')}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

/** A new folder's name, typed where it will be: made once it is given. */
function NewFolderInput({ depth, parent }: { depth: number; parent: string | null }) {
	const list = useList();
	const act = useActions();
	return (
		<NameInput
			depth={depth}
			label={t('新文件夹的名字')}
			onDone={(name) => {
				list.setNaming(null);
				if (!name) return;
				void act.addChatFolder(name, parent).then((made) => made && parent && list.setOpen(parent, true));
			}}
		/>
	);
}

/**
 * The conversations of AI 问答 (chat-list.ts reads them and their folders), as chat-shelf.ts arranges them: found by
 * the words typed at the top; pinned; the folders (nested, the busiest first; those left alone a while folded into 其他
 * 文件夹); those of the last days wherever they are; those in no folder; archived ones, folded. One clicked is shown in
 * the middle; ⌘-click and ⇧-click choose several. Dragged onto a folder they go in it, a folder too; their menus move,
 * pin, archive, rename and delete them.
 */
export function ChatList({ chats, chosen: shown, library }: { chats: Conversation[] | null; chosen: string | null; library: ChatLibraryShown | null }) {
	const act = useActions();
	const [query, setQuery] = useState('');
	const [open, setOpenState] = useState<Record<string, boolean>>(() => kept(OPEN_KEY, {}, isFlags));
	const [folded, setFolded] = useState<Record<string, boolean>>(() => ({ archived: true, quiet: true, ...kept(SECTIONS_KEY, {}, isFlags) }));
	const [chosen, setChosen] = useState<Set<string>>(() => new Set());
	const anchor = useRef<string | null>(null);
	const [drag, setDrag] = useState<Drag | null>(null);
	const [dropOn, setDropOn] = useState<DropOn | null>(null);
	const [naming, setNaming] = useState<{ parent: string | null } | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [picker, setPicker] = useState<{ ids: string[]; at: { x: number; y: number } } | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const now = useMemo(() => Date.now(), [chats, library]);
	const shelf = useMemo(() => shelve(chats ?? [], library, now), [chats, library, now]);
	const found = useMemo(() => filterShelf(chats ?? [], library, query), [chats, library, query]);

	function setOpen(id: string, value: boolean): void {
		setOpenState((was) => {
			const next = { ...was };
			if (value) next[id] = true;
			else delete next[id];
			keep(OPEN_KEY, next);
			return next;
		});
	}
	function fold(part: string): void {
		setFolded((was) => {
			const next = { ...was, [part]: !was[part] };
			keep(SECTIONS_KEY, next);
			return next;
		});
	}

	// The conversation shown, in a folder: the folders it is in unfolded (one begun in a folder, opened from the search).
	const shownFolder = shown ? (library?.chats[shown]?.folder ?? null) : null;
	useEffect(() => {
		if (!shownFolder || !library?.folders.some((folder) => folder.id === shownFolder)) return;
		for (const id of [...foldersAbove(library.folders, shownFolder), shownFolder]) if (!open[id]) setOpen(id, true);
	}, [shown, shownFolder]);

	// Those chosen let go of with Escape, or once they are gone from the list.
	useEffect(() => {
		if (!chosen.size) return;
		const known = new Set((chats ?? []).map((chat) => chat.id));
		if ([...chosen].some((id) => !known.has(id))) setChosen(new Set([...chosen].filter((id) => known.has(id))));
	}, [chats]);

	function click(chat: Conversation, event: MouseEvent): void {
		if (event.metaKey || event.ctrlKey) {
			const next = new Set(chosen);
			if (next.has(chat.id)) next.delete(chat.id);
			else next.add(chat.id);
			setChosen(next);
			anchor.current = chat.id;
			return;
		}
		if (event.shiftKey) {
			// From the one chosen first (or the one shown) to this one, as they are listed in its part of the list.
			const within = (event.currentTarget as HTMLElement).closest('[data-part], .chat-found') ?? root.current;
			const order = [...new Set([...(within?.querySelectorAll<HTMLElement>('[data-chat]') ?? [])].map((row) => row.dataset.chat!))];
			const from = order.indexOf(anchor.current ?? shown ?? chat.id);
			const to = order.indexOf(chat.id);
			if (from >= 0 && to >= 0) setChosen(new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)));
			return;
		}
		setChosen(new Set());
		anchor.current = chat.id;
		act.openChat(chat.id);
	}

	const placedOf = (id: string) => library?.chats[id];

	function chatMenu(chat: Conversation, at: { x: number; y: number } | HTMLElement): void {
		const point = at instanceof HTMLElement ? (() => {
			const box = at.getBoundingClientRect();
			return { x: box.left + 24, y: box.bottom };
		})() : at;
		const several = chosen.has(chat.id) && chosen.size > 1;
		if (several) {
			const ids = [...chosen];
			const count = ids.length;
			const allPinned = ids.every((id) => placedOf(id)?.pinned);
			const allArchived = ids.every((id) => placedOf(id)?.archived);
			showContextMenu([
				{ label: t('移到…（{count} 个）', { count }), icon: FolderInput, action: () => setPicker({ ids, at: point }) },
				{ label: allPinned ? t('取消置顶（{count} 个）', { count }) : t('置顶（{count} 个）', { count }), icon: allPinned ? PinOff : Pin, action: () => void act.placeChats(ids, { pinned: !allPinned }) },
				{ label: allArchived ? t('取消归档（{count} 个）', { count }) : t('归档（{count} 个）', { count }), icon: allArchived ? ArchiveRestore : Archive, action: () => void act.placeChats(ids, { archived: !allArchived }).then(() => setChosen(new Set())) },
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
			{ label: t('重命名'), icon: PencilLine, action: () => act.renameChat(chat) },
			'separator',
			{ label: t('删除这个对话'), danger: true, icon: Trash2, action: () => act.deleteChat(chat) },
		];
		showContextMenu(items, at);
	}

	function folderMenu(node: FolderNode, at: { x: number; y: number } | HTMLElement): void {
		const { folder } = node;
		const depth = node.path.split(' / ').length;
		showContextMenu([
			{ label: t('新建对话'), icon: Plus, action: () => act.newChatIn(folder.id) },
			...(depth < DEPTH_MAX
				? [{ label: t('新建子文件夹'), icon: FolderPlus, action: () => {
					setOpen(folder.id, true);
					setNaming({ parent: folder.id });
				} }]
				: []),
			{ label: t('重命名'), icon: PencilLine, action: () => setRenaming(folder.id) },
			'separator',
			{ label: folder.pinned ? t('取消置顶') : t('置顶'), icon: folder.pinned ? PinOff : Pin, action: () => void act.changeChatFolder(folder.id, { pinned: !folder.pinned }) },
			{ label: folder.archived ? t('取消归档') : t('归档'), icon: folder.archived ? ArchiveRestore : Archive, action: () => void act.changeChatFolder(folder.id, { archived: !folder.archived }) },
			...(folder.parent ? [{ label: t('移到最上层'), icon: FolderInput, action: () => void act.changeChatFolder(folder.id, { parent: null }) }] : []),
			'separator',
			{ label: t('删除文件夹'), danger: true, icon: Trash2, action: () => void act.removeChatFolder(folder) },
		], at);
	}

	function dropped(on: DropOn): void {
		const what = drag;
		setDrag(null);
		setDropOn(null);
		if (!what) return;
		if (what.kind === 'chats') {
			setChosen(new Set());
			if ('folder' in on) {
				setOpen(on.folder, true);
				void act.placeChats(what.ids, { folder: on.folder });
			} else if (on.part === 'loose') void act.placeChats(what.ids, { folder: null });
			else if (on.part === 'pinned') void act.placeChats(what.ids, { pinned: true });
			else if (on.part === 'archived') void act.placeChats(what.ids, { archived: true });
			return;
		}
		if ('folder' in on) {
			setOpen(on.folder, true);
			void act.changeChatFolder(what.id, { parent: on.folder });
		} else if (on.part === 'folders') void act.changeChatFolder(what.id, { parent: null });
		else if (on.part === 'pinned') void act.changeChatFolder(what.id, { pinned: true });
		else if (on.part === 'archived') void act.changeChatFolder(what.id, { archived: true });
	}

	const context: ListContext = { library, shown, chosen, open, setOpen, drag, setDrag, dropOn, setDropOn, dropped, click, chatMenu, folderMenu, naming, setNaming, renaming, setRenaming };
	if (!chats) return null;

	const pathOf = (chat: Conversation) => {
		const folder = placedOf(chat.id)?.folder;
		return folder ? (shelf.nodes.get(folder)?.folder.name ?? '') : '';
	};
	const filtering = query.trim().length > 0;
	const archivedCount = shelf.archivedFolders.length + shelf.archivedChats.length;
	const newFolder = () => {
		if (folded.folders) fold('folders');
		setNaming({ parent: null });
	};

	return (
		<Context.Provider value={context}>
			<div ref={root} className="chat-library" onKeyDown={(event) => event.key === 'Escape' && chosen.size > 0 && setChosen(new Set())}>
				{/* The filter: titles, folders' names and paths; at the top as the list scrolls. */}
				<div className="sticky top-0 z-10 -mx-[7px] mb-1 bg-[var(--studio-sidebar)] px-[7px] pb-1">
					<div className="relative flex h-7 items-center rounded-md bg-[var(--studio-fill)] px-2 text-muted-foreground focus-within:bg-[var(--studio-fill-2)]">
						<Search aria-hidden className="size-3.5 flex-none" />
						<input
							id="chat-filter"
							type="text"
							value={query}
							placeholder={t('搜对话或文件夹…')}
							aria-label={t('搜对话或文件夹')}
							className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
							onChange={(event) => setQuery(event.target.value)}
							onKeyDown={(event) => {
								if (event.nativeEvent.isComposing) return;
								if (event.key === 'Escape') setQuery('');
								else if (event.key === 'Enter') {
									const first = found.chats[0]?.chat;
									if (first) act.openChat(first.id);
									else if (found.folders[0]) {
										const id = found.folders[0].folder.id;
										for (const above of [...foldersAbove(library?.folders ?? [], id), id]) setOpen(above, true);
										setQuery('');
									}
								}
							}}
						/>
						{filtering && (
							<button type="button" className="grid size-5 place-items-center rounded-[5px] hover:bg-[var(--studio-fill-3)] hover:text-foreground" aria-label={t('清除')} onClick={() => setQuery('')}>
								<X aria-hidden className="size-3.5" />
							</button>
						)}
					</div>
				</div>

				{filtering ? (
					<div className="chat-found flex flex-col gap-px">
						{found.folders.map(({ folder, path }) => (
							<FoundFolder key={folder.id} folder={folder} path={path} reveal={() => {
								for (const above of [...foldersAbove(library?.folders ?? [], folder.id), folder.id]) setOpen(above, true);
								setQuery('');
							}} />
						))}
						{found.chats.map(({ chat, path, archived }) => (
							<ChatRow key={chat.id} chat={chat} path={archived ? (path ? t('{path} · 已归档', { path }) : t('已归档')) : path} />
						))}
						{!found.folders.length && !found.chats.length && <p className="mx-2 mt-1 text-xs text-muted-foreground">{t('没有找到')}</p>}
					</div>
				) : !chats.length && !library?.folders.length ? (
					<p className="chat-list-empty mx-2 mt-0.5 mb-1.5 text-xs leading-normal text-muted-foreground">{t('还没有对话。＋ 开一个，或在右边的 AI 面板里说话')}</p>
				) : (
					<>
						{(shelf.pinnedFolders.length > 0 || shelf.pinnedChats.length > 0) && (
							<Part id="pinned" title={t('置顶')} count={folded.pinned ? shelf.pinnedFolders.length + shelf.pinnedChats.length : undefined} folded={Boolean(folded.pinned)} onFold={() => fold('pinned')} drop={{ part: 'pinned' }}>
								{shelf.pinnedFolders.map((node) => (
									<FolderBranch key={node.folder.id} node={node} />
								))}
								{shelf.pinnedChats.map((chat) => (
									<ChatRow key={chat.id} chat={chat} path={pathOf(chat)} />
								))}
							</Part>
						)}
						<Part id="folders" title={t('文件夹')} count={folded.folders ? shelf.folders.length + shelf.quiet.length : undefined} folded={Boolean(folded.folders)} onFold={() => fold('folders')} add={{ label: t('新建文件夹'), run: newFolder }} drop={{ part: 'folders' }}>
							{naming?.parent === null && <NewFolderInput depth={0} parent={null} />}
							{shelf.folders.map((node) => (
								<FolderBranch key={node.folder.id} node={node} />
							))}
							{shelf.quiet.length > 0 && (
								<>
									<MoreRow depth={0} label={t('其他文件夹（{count}）', { count: shelf.quiet.length })} open={!folded.quiet} onToggle={() => fold('quiet')} className="chat-quiet" />
									{!folded.quiet && shelf.quiet.map((node) => <FolderBranch key={node.folder.id} node={node} depth={0} />)}
								</>
							)}
							{!shelf.folders.length && !shelf.quiet.length && naming?.parent !== null && (
								<button type="button" className={cn(ROW, 'gap-2 pl-2 text-[12.5px] text-muted-foreground hover:text-foreground')} onClick={newFolder}>
									<FolderPlus aria-hidden className="size-4" />
									{t('新建文件夹，把对话分组')}
								</button>
							)}
						</Part>
						{shelf.loose.length > 0 && (
							<Part id="loose" title={t('未归类')} count={shelf.loose.length} folded={Boolean(folded.loose)} onFold={() => fold('loose')} drop={{ part: 'loose' }}>
								<LooseChats chats={shelf.loose} />
							</Part>
						)}
						{(archivedCount > 0 || drag) && (
							<Part id="archived" title={t('已归档')} count={archivedCount} folded={Boolean(folded.archived)} onFold={() => fold('archived')} drop={{ part: 'archived' }}>
								{shelf.archivedFolders.map((node) => (
									<FolderBranch key={node.folder.id} node={node} />
								))}
								{shelf.archivedChats.map((chat) => (
									<ChatRow key={chat.id} chat={chat} path={pathOf(chat)} />
								))}
							</Part>
						)}
					</>
				)}
				{picker && <ChatFolderPicker ids={picker.ids} at={picker.at} library={library} onClose={() => setPicker(null)} />}
			</div>
		</Context.Provider>
	);
}

/** Those in no folder: the last month's, then the older ones folded into 更早. */
function LooseChats({ chats }: { chats: Conversation[] }) {
	const [open, setOpen] = useState(false);
	// The last week's shown; older ones folded into 更早.
	const { recent, earlier } = useMemo(() => splitEarlier(chats, Date.now(), RECENT_DAYS), [chats]);
	return (
		<>
			{recent.map((chat) => (
				<ChatRow key={chat.id} chat={chat} />
			))}
			{earlier.length > 0 && <MoreRow depth={0} label={t('更早（{count}）', { count: earlier.length })} open={open} onToggle={() => setOpen(!open)} className="chat-earlier" />}
			{open && earlier.map((chat) => <ChatRow key={chat.id} chat={chat} />)}
		</>
	);
}

/** A folder found by the filter: its path; a click shows it in the list, unfolded. */
function FoundFolder({ folder, path, reveal }: { folder: ChatFolder; path: string; reveal(): void }) {
	const parts = path.split(' / ');
	return (
		<button type="button" data-found-folder={folder.id} className={cn(ROW, 'gap-2 pl-2')} title={path} onClick={reveal}>
			<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
			<span className="min-w-0 flex-1 truncate">
				{parts.length > 1 && <span className="text-muted-foreground">{`${parts.slice(0, -1).join(' / ')} / `}</span>}
				{parts.at(-1)}
			</span>
		</button>
	);
}
