import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Archive, ArchiveRestore, BellDot, CheckCheck, CircleDot, Clock, FolderInput, FolderOpen, FolderPlus, FolderSearch, Link, MessageSquare, PanelRightOpen, PencilLine, Pin, PinOff, Plus, Trash2, Undo2, type LucideIcon } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import type { ChatFolder, ChatLibraryShown } from '../api/library';
import { createStore } from '../common/store';
import { menuGroups, type MenuItem } from '../common/context-menu';
import { timeAgo } from '../common/time-ago';
import { showToast } from '../common/toast';
import { AgentLogo } from '../ai/logos/AgentLogo';
import { onDrafts } from '../common/chat-drafts';
import { chatStatus, folderDot, type ChatStatus, type FolderDot } from './chat-status';
import { onSeen, seenAt } from './chat-seen';
import { dropPlan, type Smart } from './chat-shelf';
import type { ShellActions } from './shell-state';

/**
 * What the left column's short list (ChatList.tsx) and 对话管理 (ChatManager.tsx) draw alike: a conversation's status
 * in words, its 子 AI's logos, a name typed in place, when it was spoken in, what is dragged between them, the menus.
 */

/** What a conversation's line says of where it is (chat-status.ts), in words. */
export const STATUS_WORDS: Record<Exclude<ChatStatus, null>, () => string> = {
	approval: () => t('等你批准'),
	input: () => t('等你回答'),
	working: () => t('在做'),
	failed: () => t('失败'),
	unseen: () => t('做完了没看'),
};
export const DOT_WORDS: Record<Exclude<FolderDot, null>, () => string> = {
	attention: () => t('里面有对话在等你'),
	failed: () => t('里面有对话失败了'),
	unseen: () => t('里面有对话做完了没看'),
	working: () => t('里面有对话在进行'),
};
/** The lists above the folders (对话管理's left pane), and the top's own name. */
export const SMART: Record<Smart, { name: () => string; icon: LucideIcon }> = {
	recent: { name: () => t('最近'), icon: Clock },
	attention: { name: () => t('要你处理'), icon: BellDot },
	archived: { name: () => t('已归档'), icon: Archive },
};
export const TOP_NAME = () => t('对话');
export const TOP_ICON = MessageSquare;

/** When a conversation was last spoken in: the time today, else the day. */
export function when(iso: string | undefined, now = new Date()): string {
	const date = new Date(iso ?? '');
	if (Number.isNaN(date.getTime())) return '';
	const pad = (value: number) => String(value).padStart(2, '0');
	if (date.toDateString() === now.toDateString()) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()}`;
}

/** When, at more length (对话管理's 修改时间): 今天 14:03, 昨天 09:12, 11-30 09:12, 2025-3-2. `at`: ms. */
export function whenLong(at: number, now = new Date()): string {
	if (!at) return '';
	const date = new Date(at);
	const pad = (value: number) => String(value).padStart(2, '0');
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (date.toDateString() === now.toDateString()) return t('今天 {time}', { time });
	if (date.toDateString() === yesterday.toDateString()) return t('昨天 {time}', { time });
	if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}-${date.getDate()} ${time}`;
	return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * Where each conversation is (chat-status.ts), drawn again as what was seen or drafted changes; the one shown is never
 * 做完了没看 (it is being looked at). `marks` changes with them (for what is worked out from it).
 */
export function useStatusOf(shown: string | null): { statusOf: (chat: Conversation) => ChatStatus; marks: number } {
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
	const statusOf = (chat: Conversation): ChatStatus => {
		const status = chatStatus(chat, seenAt(chat.id));
		return chat.id === shown && status === 'unseen' ? null : status;
	};
	return { statusOf, marks };
}

/** A conversation's status as a dot and words (等你批准, 在做…). */
export function StatusWords({ status, className }: { status: Exclude<ChatStatus, null>; className?: string }) {
	return (
		<span data-status={status} className={cn('chat-row-status flex flex-none items-center gap-1 text-(length:--retainnote-fs-caption)', status === 'working' ? 'text-muted-foreground' : 'font-medium text-foreground', status === 'failed' && 'text-destructive', (status === 'approval' || status === 'input') && 'text-(--warning)', className)}>
			{status !== 'working' && <span aria-hidden className={cn('size-1.5 rounded-full bg-current', (status === 'approval' || status === 'input') && 'size-2')} />}
			{STATUS_WORDS[status]()}
		</span>
	);
}

/** A folder's dot: the most urgent of those in it (t3code's folder dot). */
export function Dot({ dot, className }: { dot: FolderDot; className?: string }) {
	if (!dot) return null;
	return <span role="img" aria-label={DOT_WORDS[dot]()} title={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-folder-dot size-1.5 flex-none rounded-full', dot === 'working' && 'chat-folder-busy bg-foreground/40', dot === 'attention' && 'size-2 bg-(--warning)', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive', className)} />;
}

/**
 * A conversation's 子 AI, at the end of its line: their logos one over another (three at most, then how many more);
 * the most urgent of where they are as a dot. Opened from the 「N 个子 AI」 card in the conversation.
 */
export function TeamLogos({ chats, statusOf }: { chats: Conversation[]; statusOf: (chat: Conversation) => ChatStatus }) {
	const dot = folderDot(chats.map(statusOf));
	const label = t('{count} 个子 AI', { count: chats.length });
	return (
		<span className="chat-row-team relative flex flex-none items-center" role="group" aria-label={label} data-count={chats.length} title={t('{count} 个子 AI：{names}', { count: chats.length, names: chats.map((chat) => chat.agent.name).join(', ') })}>
			<span aria-hidden className="flex flex-none items-center">
				{chats.slice(0, 3).map((chat, at) => (
					<span key={chat.id} className={cn('chat-team-logo grid place-items-center rounded-[4px] bg-background p-px', at > 0 && '-ml-1.5')}>
						<AgentLogo id={chat.agent.id} name={chat.agent.name} className="chat-row-agent" />
					</span>
				))}
				{chats.length > 3 && <span className="ml-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">+{chats.length - 3}</span>}
			</span>
			{dot && dot !== 'working' && <span role="img" aria-label={DOT_WORDS[dot]()} data-dot={dot} className={cn('chat-team-dot absolute -top-0.5 -right-0.5 size-1.5 rounded-full', dot === 'attention' && 'bg-(--warning)', dot === 'unseen' && 'bg-foreground/80', dot === 'failed' && 'bg-destructive')} />}
		</span>
	);
}

/** A name typed in place: Enter or leaving keeps it, Escape gives it up (null). */
export function NameInput({ initial, label, className, onDone }: { initial: string; label: string; className?: string; onDone(name: string | null): void }) {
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

/** Where the AI would put a conversation (先问我), when it asks: the question, and the folder in words. */
export function suggestionOf(library: ChatLibraryShown | null, chat: Conversation): { why?: string; where: string } | null {
	const placed = library?.chats[chat.id];
	const suggest = placed?.suggest && !placed.archived ? placed.suggest : null;
	if (!suggest) return null;
	const where = suggest.folder ? (library?.folders.find((folder) => folder.id === suggest.folder)?.name ?? null) : suggest.newFolder ? t('新文件夹「{name}」', { name: suggest.newFolder.name }) : null;
	return where ? { why: suggest.why, where } : null;
}

/** MIME type of conversations dragged out of a list (into the AI panel's input: given with what is said). */
export const CHATS_DRAGGED = 'application/x-retainnote-chats';

/** Single-chat drops also open the workspace's right pane. Keep the multi-chat payload for mentions. */
export function splitChat(id: string): void {
	document.dispatchEvent(new CustomEvent('retainnote:split-chat', { detail: { id } }));
}

/** What is dragged from the lists (the left column's, 对话管理's): conversations and folders, by id. */
export type Dragged = { chats: string[]; folders: string[] };
/** What is being dragged now (one list's drag dropped on the other's places). */
export const chatDrag = createStore<{ dragged: Dragged | null }>({ dragged: null });

let dragEnds = false;
/** A drag begun: what it carries (the names; conversations also as the AI panel's input takes them), and kept. */
export function startDrag(event: DragEvent, dragged: Dragged, names: string[]): void {
	const transfer = event.dataTransfer;
	if (transfer) {
		transfer.effectAllowed = 'copyMove';
		transfer.setData('text/plain', names.join('\n'));
		if (dragged.chats.length === 1 && !dragged.folders.length) transfer.setData('application/x-retainnote-chat', dragged.chats[0]!);
		// Conversations dragged: also what the AI panel's input takes (given with what is said, @ as if named).
		if (dragged.chats.length && !dragged.folders.length) transfer.setData(CHATS_DRAGGED, JSON.stringify(dragged.chats.map((id, at) => ({ id, title: names[at] }))));
		const count = dragged.chats.length + dragged.folders.length;
		transfer.setDragImage?.(dragLabel(count > 1 ? t('{count} 项', { count }) : (names[0] ?? '')), -10, -8);
	}
	chatDrag.set({ dragged });
	// A drag over or given up (dropped anywhere, Escape): nothing dragged. The row dragged may be gone meanwhile (a
	// folder gone into on the way): then no dragend comes to it, and the next move of the pointer says it is over.
	if (dragEnds) return;
	dragEnds = true;
	let seen = Date.now();
	const over = () => chatDrag.get().dragged && chatDrag.set({ dragged: null });
	window.addEventListener('dragend', over);
	window.addEventListener('drop', () => setTimeout(over, 0));
	window.addEventListener('dragover', () => {
		seen = Date.now();
	});
	window.addEventListener('dragstart', () => {
		seen = Date.now();
	});
	window.addEventListener('pointermove', () => {
		if (Date.now() - seen > 400) over();
	});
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
		borderRadius: 'var(--retainnote-radius-sm)',
		font: 'var(--retainnote-fs-ui)/20px var(--font-text)',
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		color: 'rgb(var(--gray-dark))',
		background: 'var(--surface)',
		boxShadow: 'var(--retainnote-shadow-pop)',
	});
	document.body.append(label);
	setTimeout(() => label.remove(), 0);
	return label;
}

/** What dropping what is dragged onto a place does, done: conversations placed, folders moved (dropPlan). */
export function applyDrop(act: ShellActions, library: ChatLibraryShown | null, dragged: Dragged, target: Parameters<typeof dropPlan>[2]): boolean {
	const plan = dropPlan(library, dragged, target);
	if (!plan) return false;
	if (plan.chats) void act.placeChats(plan.chats.ids, plan.chats.change);
	for (const { id, change } of plan.folders) void act.changeChatFolder(id, change);
	return true;
}

/** A conversation's address here copied: opened, it is this conversation (wiring/ai-chat.ts). */
function copyChatLink(id: string): void {
	const link = new URL(`/retainnote?chat=${encodeURIComponent(id)}`, window.location.origin).href;
	navigator.clipboard.writeText(link).then(() => showToast(t('已复制链接')), () => showToast(t('浏览器不允许写入剪贴板'), true));
}

/**
 * The menu of conversations and folders chosen (one, or several), in the order of a page's (pages/page-menu.ts): 置顶;
 * themselves (the link, the name, the place, 归档, 删除); what is made in a folder; where it opens; at the foot, when it
 * was last spoken in. `open`: what 打开 does (none: not offered); `rename`, `move`, `reveal`, `newIn`, `newFolderIn`:
 * offered when given; `read`: 标为已读 or 标为未读 by whether it is unseen (OpenChamber's SessionReadMenuItem);
 * `erases`: ⌫ is bound to 删除 there, said at its end.
 */
export function selectionMenu({ chats, folders, library, act, open, rename, read, move, reveal, newIn, newFolderIn, erases, done }: { chats: Conversation[]; folders: ChatFolder[]; library: ChatLibraryShown | null; act: ShellActions; open?(): void; rename?(): void; read?: { unseen: boolean; toggle(): void }; move(): void; reveal?(): void; newIn?(): void; newFolderIn?(): void; erases?: boolean; done?(): void }): MenuItem[] {
	const count = chats.length + folders.length;
	const several = count > 1;
	const placed = (id: string) => library?.chats[id];
	const allPinned = chats.every((chat) => placed(chat.id)?.pinned) && folders.every((folder) => folder.pinned);
	const allArchived = chats.every((chat) => placed(chat.id)?.archived) && folders.every((folder) => folder.archived);
	const pin = () => {
		if (chats.length) void act.placeChats(chats.map((chat) => chat.id), { pinned: !allPinned });
		for (const folder of folders) void act.changeChatFolder(folder.id, { pinned: !allPinned });
	};
	const archive = () => {
		if (chats.length) void act.placeChats(chats.map((chat) => chat.id), { archived: !allArchived });
		for (const folder of folders) void act.changeChatFolder(folder.id, { archived: !allArchived });
		done?.();
	};
	const remove = () => {
		if (chats.length) act.deleteChats(chats);
		if (folders.length) void act.removeChatFolder(folders);
		done?.();
	};
	const lone = !several && chats.length === 1 ? chats[0]! : null;
	const loneFolder = !several && folders.length === 1 ? folders[0]! : null;
	const n = (words: string) => (several ? `${words}${t('（{count} 个）', { count })}` : words);
	return menuGroups(
		[{ label: n(allPinned ? t('取消置顶') : t('置顶')), icon: allPinned ? PinOff : Pin, action: pin }],
		[
			lone && { label: t('复制链接'), icon: Link, action: () => copyChatLink(lone.id) },
			rename && !several && { label: t('重命名'), icon: PencilLine, hint: 'F2', action: rename },
			{ label: n(t('移到…')), icon: FolderInput, action: move },
			lone && placed(lone.id)?.by === 'ai' && Boolean(placed(lone.id)?.was) && { label: t('撤销 AI 的归类'), icon: Undo2, action: () => void act.undoChatPlace(lone.id) },
			read && !several && { label: read.unseen ? t('标为已读') : t('标为未读'), icon: read.unseen ? CheckCheck : CircleDot, action: read.toggle },
			{ label: n(allArchived ? t('取消归档') : t('归档')), icon: allArchived ? ArchiveRestore : Archive, action: archive },
			{ label: several ? n(t('删除')) : loneFolder ? t('删除文件夹') : t('删除这个对话'), danger: true, icon: Trash2, hint: erases ? '⌫' : undefined, action: remove },
		],
		[
			loneFolder && newIn && { label: t('在这里新建对话'), icon: Plus, action: newIn },
			loneFolder && newFolderIn && { label: t('新建子文件夹'), icon: FolderPlus, action: newFolderIn },
		],
		[
			open && !several && { label: t('打开'), icon: loneFolder ? FolderOpen : MessageSquare, action: open },
			lone && { label: t('在右侧分屏打开'), icon: PanelRightOpen, action: () => splitChat(lone.id) },
			reveal && lone && { label: t('在对话管理中显示'), icon: FolderSearch, action: reveal },
		],
		[lone && Boolean(lone.updated) && { note: t('上次说话：{time}', { time: timeAgo(Date.parse(lone.updated)) }) }],
	);
}
