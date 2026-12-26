import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Archive, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleHelp, LoaderCircle, Pin, Search, ShieldAlert, Trash2, X } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import type { ChatStatus } from './chat-status';
import { durationCompact, dayLabel, type ChatDay } from './chat-days';

/**
 * The pieces of OpenChamber's session sidebar the left column's conversation list (ChatList.tsx) is drawn with: a row's
 * activity mark and how long it has run, the marks of what waits for the author, the pin, the quick archive (⇧: delete),
 * a zone's header, a day heading, 「显示更多」 and the search field. Its colours are RetainNote's (design.css): the info
 * blue is the first chart series', success, warning and danger the status colours.
 */

/** A row's live state as OpenChamber's activity indicator names it: what it shows for each of ours. */
type Activity = Exclude<ChatStatus, 'approval' | 'input' | null>;

// From OpenChamber: packages/ui/src/components/session/SessionActivityIndicator.tsx (adapted: lucide icons, our states)
const ACTIVITY: Record<Activity, { label: () => string; className: string }> = {
	working: { label: () => t('在做'), className: 'text-(--retainnote-fox)' },
	failed: { label: () => t('失败'), className: 'text-destructive' },
	unseen: { label: () => t('做完了没看'), className: 'text-(--success)' },
};

/** At work (turning), failed, or done unseen: a 12px mark in its colour, named by its label (and its tooltip). */
export function ActivityMark({ status, className }: { status: Activity; className?: string }) {
	const { label, className: colour } = ACTIVITY[status];
	const Icon = status === 'working' ? LoaderCircle : status === 'failed' ? CircleAlert : CircleCheck;
	return (
		<span role="img" data-status={status} aria-label={label()} title={label()} className={cn('chat-row-status inline-flex size-3 flex-none items-center justify-center', colour, className)}>
			<Icon aria-hidden className={cn('size-3', status === 'working' && 'animate-spin')} strokeWidth={2.25} />
		</span>
	);
}

// From OpenChamber: packages/ui/src/components/session/sidebar/sessions/sessionRowMarks.tsx (PendingRequestBadges, PinnedMark; adapted)

/** Waiting for the author: a permission (a shield) or an answer (a question mark), in the warning colour. */
export function WaitingMark({ status }: { status: 'approval' | 'input' }) {
	const label = status === 'approval' ? t('等你批准') : t('等你回答');
	const Icon = status === 'approval' ? ShieldAlert : CircleHelp;
	return (
		<span role="img" data-status={status} aria-label={label} title={label} className="chat-row-status inline-flex size-3 flex-none items-center text-(--retainnote-fox)">
			<Icon aria-hidden className="size-3" strokeWidth={2.25} />
		</span>
	);
}

export function PinnedMark() {
	return (
		<span role="img" className="chat-row-pinned inline-flex flex-none items-center text-muted-foreground" aria-label={t('已置顶')} title={t('已置顶')}>
			<Pin aria-hidden className="size-3" strokeWidth={2} />
		</span>
	);
}

/** Any status as its mark: the waiting ones as theirs, the others as the activity mark. */
export function StatusMark({ status }: { status: Exclude<ChatStatus, null> }) {
	return status === 'approval' || status === 'input' ? <WaitingMark status={status} /> : <ActivityMark status={status} />;
}

// From OpenChamber: packages/ui/src/components/session/SessionActivityDuration.tsx and hooks/useDurationTicker.ts (adapted)

/** Now, again each second while `active`. */
function useTickerNow(active: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!active) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [active]);
	return now;
}

/** How long a turn has run (blue, ticking) or took (green, the turn done unseen). Nothing when it is not known. */
export function ActivityDuration({ since, took, className }: { since?: number; took?: number; className?: string }) {
	const running = since !== undefined;
	const now = useTickerNow(running);
	const duration = running ? Math.max(0, now - since) : took;
	if (duration === undefined) return null;
	const label = durationCompact(duration);
	const description = running ? t('已做了 {duration}', { duration: label }) : t('上一轮用了 {duration}', { duration: label });
	return (
		<span role="img" className={cn('chat-row-duration flex-none text-(length:--retainnote-fs-caption) leading-none tabular-nums', running ? 'text-(--retainnote-fox)' : 'text-(--success)', className)} aria-label={description} title={description}>
			<span aria-hidden>{label}</span>
		</span>
	);
}

// From OpenChamber: packages/ui/src/hooks/useShiftKeyHeld.ts

let shiftHeld = false;
const shiftListeners = new Set<() => void>();
let shiftWatched = false;
function setShift(next: boolean): void {
	if (shiftHeld === next) return;
	shiftHeld = next;
	for (const listener of shiftListeners) listener();
}
function watchShift(): void {
	if (shiftWatched || typeof window === 'undefined') return;
	shiftWatched = true;
	const capture = { capture: true, passive: true };
	const modifier = (event: globalThis.KeyboardEvent | PointerEvent) => setShift(event.shiftKey);
	window.addEventListener('keydown', modifier, capture);
	window.addEventListener('keyup', modifier, capture);
	window.addEventListener('pointermove', modifier, capture);
	window.addEventListener('pointerdown', modifier, capture);
	window.addEventListener('blur', () => setShift(false));
}
function useShiftKeyHeld(): boolean {
	return useSyncExternalStore(
		(listener) => {
			watchShift();
			shiftListeners.add(listener);
			return () => shiftListeners.delete(listener);
		},
		() => shiftHeld,
		() => false,
	);
}

/** A row's hover action: pressing it neither takes the row's focus nor begins a drag or a choice of the row. */
const stopRow = {
	onPointerDown: (event: { stopPropagation(): void }) => event.stopPropagation(),
	onMouseDown: (event: MouseEvent) => {
		event.stopPropagation();
		event.preventDefault();
	},
	onDoubleClick: (event: MouseEvent) => event.stopPropagation(),
	onKeyDown: (event: KeyboardEvent) => event.stopPropagation(),
};

// From OpenChamber: packages/ui/src/components/session/sidebar/sessions/QuickSessionAction.tsx (adapted)

/** 归档 on a row's hover; with ⇧ held it turns into 删除 (red), as OpenChamber's. Both can be undone at the list's foot. */
export function QuickArchive({ onArchive, onDelete, archived }: { onArchive(): void; onDelete(): void; archived?: boolean }) {
	const shift = useShiftKeyHeld();
	const label = shift ? t('删除') : archived ? t('取消归档') : t('归档');
	return (
		<button
			type="button"
			tabIndex={-1}
			data-action={shift ? 'delete' : 'archive'}
			className={cn('chat-row-archive inline-flex size-4 items-center justify-center rounded-xs outline-none active:bg-(--retainnote-pressed)', shift ? 'text-destructive hover:text-destructive' : 'text-muted-foreground hover:text-foreground')}
			aria-label={label}
			title=""
			data-tip={shift ? label : t('{label}（⇧ 点删除）', { label })}
			{...stopRow}
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				if (shift || event.shiftKey) onDelete();
				else onArchive();
			}}
		>
			{shift ? <Trash2 aria-hidden className="size-3" /> : <Archive aria-hidden className="size-3" />}
		</button>
	);
}

/** A row's other hover action (a folder's ＋, its rename, its delete): 24px, the icon 12px. */
export function RowAction({ label, onClick, danger, children }: { label: string; onClick(): void; danger?: boolean; children: ReactNode }) {
	return (
		<button
			type="button"
			tabIndex={-1}
			className={cn('inline-flex size-6 items-center justify-center rounded-xs text-muted-foreground outline-none hover:bg-(--retainnote-selected) active:bg-(--retainnote-pressed)', danger ? 'hover:text-destructive' : 'hover:text-foreground')}
			aria-label={label}
			title=""
			data-tip={label}
			{...stopRow}
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				onClick();
			}}
		>
			{children}
		</button>
	);
}

// From OpenChamber: packages/ui/src/components/session/sidebar/sessionSidebarHeaderPresentation.tsx (SessionSidebarActivityHeader; adapted)

/**
 * A zone's header (要你处理, 置顶, 最近): a bare muted word at the row's size, how many where it counts them, and its
 * chevron after the word, always while the zone is folded and on hover while it is open; folded, the most urgent mark of
 * what it hides. A click folds or opens it.
 */
export function ZoneHeader({ zone, title, count, collapsed, onToggle, onMenu, hidden }: { zone: string; title: string; count?: number; collapsed: boolean; onToggle(): void; onMenu(at: { x: number; y: number } | HTMLElement): void; hidden?: ReactNode }) {
	return (
		<div className="chat-head relative flex-none" data-zone={zone}>
			<button
				type="button"
				data-head={zone}
				onClick={onToggle}
				onContextMenu={(event) => {
					event.preventDefault();
					onMenu({ x: event.clientX, y: event.clientY });
				}}
				onKeyDown={(event) => {
					if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
					event.preventDefault();
					event.stopPropagation();
					onMenu(event.currentTarget);
				}}
				aria-expanded={!collapsed}
				className="group/zone flex w-full items-center gap-1 rounded-md py-1.5 ps-2 pe-3.5 text-start outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/40">
				<span className="min-w-0 truncate text-(length:--retainnote-fs-caption) font-semibold text-muted-foreground">{title}</span>
				{count !== undefined && <span className="chat-head-count text-(length:--retainnote-fs-caption) text-foreground tabular-nums">{count}</span>}
				{collapsed ? <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" /> : <ChevronDown aria-hidden className="size-3.5 text-muted-foreground opacity-0 group-hover/zone:opacity-100 group-focus-visible/zone:opacity-100" />}
				{collapsed && hidden ? <span className="ms-0.5 inline-flex flex-none items-center">{hidden}</span> : null}
			</button>
		</div>
	);
}

/** A day heading of 最近 (今天, 昨天, 12月3日): muted, small, lined up with the rows' titles; not a row (no focus, no drop). */
export function DayHeading({ day }: { day: ChatDay }) {
	return (
		<div className="chat-day flex-none truncate pt-2.5 pe-2 pb-1 ps-[28px] text-(length:--retainnote-fs-caption) font-medium text-muted-foreground select-none" data-day={day.dayKey}>
			{dayLabel(day)}
		</div>
	);
}

/** 「显示更多」 (OpenChamber's group Show more): muted, underlined on hover; the most urgent mark of those it would show. */
export function ShowMore({ depth = 0, onClick, hidden, rowKey }: { depth?: number; onClick(): void; hidden?: ReactNode; rowKey: string }) {
	return (
		<button type="button" data-reveal={rowKey} onClick={onClick} style={{ paddingInlineStart: `${28 + depth * 12}px` }} className="chat-reveal mt-0.5 flex flex-none items-center justify-start gap-1.5 rounded-md py-0.5 pe-1.5 text-start text-(length:--retainnote-fs-caption) leading-tight text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">
			{t('显示更多')}
			{hidden}
		</button>
	);
}

// From OpenChamber: packages/ui/src/components/session/SessionSearchInput.tsx (adapted: Enter opens the first found, ↓ goes into the list)

const FIELD_CLASS = 'rounded-lg border border-border bg-background';
const QUIET_REST_CLASS = 'rounded-lg border border-border bg-background hover:bg-(--retainnote-hover)';

/**
 * The search field over the list: at rest no field chrome (a search icon and its placeholder), focused or filled the
 * field's look and its clear button. It holds what is typed and gives it on a short pause (`debounceMs`), so typing
 * draws only the field; Enter gives it at once (and `onEnter`), clearing gives it at once, an IME's composition never;
 * Escape clears it, and when it is empty gives the keys back (`onClose`). ↓ goes into the list (`onDown`).
 */
export function SearchInput({ id, value, onSearch, placeholder, label, inputRef, onClose, onEnter, onDown, debounceMs = 100 }: { id?: string; value: string; onSearch(query: string): void; placeholder: string; label: string; inputRef?: RefObject<HTMLInputElement | null>; onClose?(): void; onEnter?(query: string): void; onDown?(): void; debounceMs?: number }) {
	const [draft, setDraft] = useState(value);
	const [focused, setFocused] = useState(false);
	const composing = useRef(false);
	const ownRef = useRef<HTMLInputElement | null>(null);
	const ref = inputRef ?? ownRef;
	const timer = useRef<number | null>(null);
	const cancel = () => {
		if (timer.current !== null) window.clearTimeout(timer.current);
		timer.current = null;
	};
	// The query changed from outside (cleared elsewhere): the field follows.
	useLayoutEffect(() => {
		setDraft((current) => (current.trim() === value ? current : value));
		composing.current = false;
		cancel();
	}, [value]);
	useEffect(() => () => cancel(), []);
	const commit = (text: string) => {
		cancel();
		const query = text.trim();
		if (query !== value) onSearch(query);
	};
	const clear = () => {
		setDraft('');
		cancel();
		if (value !== '') onSearch('');
	};
	const schedule = (next: string) => {
		cancel();
		if (composing.current) return;
		const query = next.trim();
		if (!query) {
			if (value !== '') onSearch('');
			return;
		}
		timer.current = window.setTimeout(() => {
			timer.current = null;
			onSearch(query);
		}, debounceMs);
	};
	const filled = draft.length > 0 || value.length > 0;
	const atRest = !focused && !filled;
	return (
		<div
			data-session-search-input
			onMouseDown={(event) => {
				// A press anywhere on the field (its icon too) puts the caret in it.
				if (event.target instanceof Element && event.target.closest('input, button')) return;
				event.preventDefault();
				ref.current?.focus();
			}}
			className={cn('chat-search-field relative flex h-9 min-w-0 flex-1 cursor-text items-center gap-0.5 ps-8 pe-1 text-muted-foreground', atRest ? QUIET_REST_CLASS : FIELD_CLASS)}
		>
			<Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" strokeWidth={1.75} />
			<input
				id={id}
				ref={ref}
				type="text"
				value={draft}
				aria-label={label}
				enterKeyHint="search"
				placeholder={placeholder}
				className="h-6 min-w-0 flex-1 bg-transparent p-0 text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				onChange={(event) => {
					setDraft(event.target.value);
					schedule(event.target.value);
				}}
				onCompositionStart={() => {
					composing.current = true;
					cancel();
				}}
				onCompositionEnd={(event) => {
					composing.current = false;
					setDraft(event.currentTarget.value);
					schedule(event.currentTarget.value);
				}}
				onKeyDown={(event) => {
					if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
					if (event.key === 'Enter') {
						event.preventDefault();
						if (event.repeat) return;
						commit(event.currentTarget.value);
						onEnter?.(event.currentTarget.value.trim());
					} else if (event.key === 'Escape' && (filled || onClose)) {
						event.preventDefault();
						event.stopPropagation();
						if (filled) clear();
						else onClose?.();
					} else if (event.key === 'ArrowDown' && onDown) {
						event.preventDefault();
						commit(event.currentTarget.value);
						onDown();
					}
				}}
			/>
			{filled ? (
				<button
					type="button"
					aria-label={t('清除')}
					className="grid size-6 flex-none place-items-center rounded-md text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground"
					onClick={() => {
						clear();
						ref.current?.focus();
					}}
				>
					<X aria-hidden className="size-3.5" />
				</button>
			) : null}
		</div>
	);
}
