import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { BusyDots } from './activity/rail-icon';

/** What the author said, as the navigator lists it: its row in the conversation, its id, its words. */
export type RailMark = { index: number; id: string; text: string };

// From OpenChamber: packages/ui/src/components/chat/components/PromptNavigatorRail.tsx (adapted)
/**
 * Where one is in a long conversation, and the way to anywhere in it (OpenChamber's prompt navigator): at the top right,
 * a few ticks (five at most, however long it is), the one standing for where one is darker; the pointer resting on them
 * (a moment: crossing the corner opens nothing) or a click opens the list of what the author said, the one where one is
 * marked and in its middle; a row clicked goes there. ↑ ↓ Home End move in the list, ↩ goes, Esc shuts it. Leaving the
 * list shuts it a moment after (not while it has the keys). RetainNote's ⌘⌥[ ⌘⌥] go on going a thing said back and on.
 */

const PREVIEW_MAX_CHARS = 160;
const INDICATOR_TICKS = 5;
const PANEL_SHOW_DELAY_MS = 120;
const PANEL_HIDE_DELAY_MS = 160;

const resolveIndicatorTick = (index: number, total: number, ticks: number): number => {
	if (total <= 1 || ticks <= 1) return 0;
	return Math.round((index / (total - 1)) * (ticks - 1));
};

/** Its first line, at most so long. */
const previewOf = (text: string): string => {
	const line = text.trim().split('\n').find((each) => each.trim()) ?? '';
	const characters = [...line.trim()];
	return characters.length > PREVIEW_MAX_CHARS ? `${characters.slice(0, PREVIEW_MAX_CHARS).join('')}…` : characters.join('');
};

const rowId = (id: string) => `ai-rail-row-${id}`;

export function PromptNavigatorRail({ marks, at, onGo }: { marks: RailMark[]; at: string; onGo: (mark: RailMark) => void }) {
	const listRef = useRef<HTMLDivElement | null>(null);
	const [hoverOpen, setHoverOpen] = useState(false);
	const [keysOpen, setKeysOpen] = useState(false);
	const [highlighted, setHighlighted] = useState<number | null>(null);
	const open = hoverOpen || keysOpen;
	const activeIndex = marks.findIndex((mark) => mark.id === at);
	const currentIndex = activeIndex >= 0 ? activeIndex : marks.length - 1;

	const currentRef = useRef(currentIndex);
	currentRef.current = currentIndex;
	const showTimer = useRef<number | null>(null);
	const hideTimer = useRef<number | null>(null);
	const suppressHover = useRef(false);
	const clearTimers = useCallback(() => {
		if (showTimer.current !== null) window.clearTimeout(showTimer.current);
		if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
		showTimer.current = null;
		hideTimer.current = null;
	}, []);
	useEffect(() => clearTimers, [clearTimers]);

	const close = useCallback(() => {
		clearTimers();
		setHoverOpen(false);
		setKeysOpen(false);
		setHighlighted(null);
	}, [clearTimers]);

	const indicatorEnter = useCallback(() => {
		if (suppressHover.current) return;
		clearTimers();
		showTimer.current = window.setTimeout(() => {
			showTimer.current = null;
			setHoverOpen(true);
		}, PANEL_SHOW_DELAY_MS);
	}, [clearTimers]);
	const navEnter = useCallback(() => {
		if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
		hideTimer.current = null;
	}, []);
	const navLeave = useCallback(() => {
		suppressHover.current = false;
		clearTimers();
		if (!hoverOpen || keysOpen) return;
		hideTimer.current = window.setTimeout(() => {
			hideTimer.current = null;
			setHoverOpen(false);
			setHighlighted(null);
		}, PANEL_HIDE_DELAY_MS);
	}, [clearTimers, hoverOpen, keysOpen]);

	const select = useCallback(
		(index: number) => {
			const mark = marks[index];
			if (!mark) return;
			onGo(mark);
			// Gone: not opened again by the pointer still resting on the corner, until it leaves.
			suppressHover.current = true;
			close();
		},
		[close, marks, onGo],
	);

	// Opened by a click (or the keys): the keys the list's, where one is under them (OpenChamber's keyboard-opened panel).
	useEffect(() => {
		if (!keysOpen) return;
		listRef.current?.focus({ preventScroll: true });
		setHighlighted((index) => index ?? currentRef.current);
	}, [keysOpen]);

	// Opened: where one is, in the middle of the list (once; not again as where one is changes with the list open).
	useLayoutEffect(() => {
		if (!open) return;
		const list = listRef.current;
		const row = list?.querySelector<HTMLElement>(`[data-prompt-index="${currentRef.current}"]`);
		if (!list || !row) return;
		list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
	}, [open]);

	const moveHighlight = useCallback(
		(index: number) => {
			const next = Math.max(0, Math.min(marks.length - 1, index));
			setHighlighted(next);
			const list = listRef.current;
			const mark = marks[next];
			const row = list && mark ? list.querySelector<HTMLElement>(`#${CSS.escape(rowId(mark.id))}`) : null;
			if (!list || !row) return;
			// The list scrolled, not by scrollIntoView (which would scroll the conversation too).
			if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
			else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
		},
		[marks],
	);

	const keyDown = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			if (!marks.length) return;
			const current = highlighted ?? currentIndex;
			if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
				event.preventDefault();
				moveHighlight(current + (event.key === 'ArrowUp' ? -1 : 1));
			} else if (event.key === 'Home' || event.key === 'End') {
				event.preventDefault();
				moveHighlight(event.key === 'Home' ? 0 : marks.length - 1);
			} else if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				select(current);
			} else if (event.key === 'Escape') {
				event.preventDefault();
				close();
				listRef.current?.blur();
			}
		},
		[close, currentIndex, highlighted, marks.length, moveHighlight, select],
	);

	if (!marks.length) return null;
	const tickCount = Math.min(marks.length, INDICATOR_TICKS);
	const currentTick = resolveIndicatorTick(currentIndex, marks.length, tickCount);
	const highlightedMark = highlighted !== null ? marks[highlighted] : undefined;
	return (
		<nav aria-label={t('跳到说过的话')} className="ai-rail oc-prompt-navigator" onMouseEnter={navEnter} onMouseLeave={navLeave}>
			{open ? (
				<div className="ai-rail-panel">
					<div
						ref={listRef}
						role="listbox"
						tabIndex={-1}
						aria-label={t('跳到说过的话')}
						aria-activedescendant={highlightedMark ? rowId(highlightedMark.id) : undefined}
						className="ai-rail-list"
						onKeyDown={keyDown}
						onBlur={(event) => {
							if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
							if (keysOpen) close();
						}}
					>
						{marks.map((mark, index) => {
							const text = previewOf(mark.text) || t('（没有文字）');
							const here = index === activeIndex;
							return (
								<div
									key={mark.id}
									id={rowId(mark.id)}
									role="option"
									aria-selected={index === highlighted}
									aria-current={here ? 'true' : undefined}
									data-prompt-index={index}
									data-mark={mark.id}
									title={here ? t('当前：{text}', { text }) : text}
									className={cn('ai-rail-mark', here && 'is-here', index === highlighted && 'is-highlighted')}
									onMouseMove={() => {
										if (highlighted !== index) setHighlighted(index);
									}}
									onMouseDown={(event) => event.preventDefault()}
									onClick={() => select(index)}
								>
									{text}
								</div>
							);
						})}
					</div>
				</div>
			) : (
				<button
					type="button"
					aria-label={t('跳到说过的话')}
					aria-haspopup="listbox"
					aria-expanded={false}
					className="ai-rail-ticks"
					onMouseEnter={indicatorEnter}
					onClick={() => {
						clearTimers();
						setKeysOpen(true);
					}}
				>
					{Array.from({ length: tickCount }, (_, tick) => (
						<span key={tick} aria-hidden="true" className={cn('ai-rail-tick', tick === currentTick && 'is-here')} />
					))}
				</button>
			)}
		</nav>
	);
}

// From OpenChamber: packages/ui/src/components/chat/components/ScrollToBottomButton.tsx (adapted)
/**
 * Away from the end: a pill over the conversation's column, at its foot, back to the latest (OpenChamber's scroll-to-bottom
 * pill); while the AI works, what it is doing beside the arrow (as its pill takes the status row's place away from the
 * end); a dot when something came meanwhile (RetainNote's).
 */
export function ScrollToBottomButton({ fresh, working, onClick }: { fresh: boolean; working: string | null; onClick: () => void }) {
	const label = fresh ? t('回到最新（有新内容）') : t('回到最新');
	return (
		<div className="ai-latest-place">
			<div className="ai-latest-pill">
				<button type="button" className={cn('ai-latest', fresh && 'is-fresh')} aria-label={label} title={label} onClick={onClick}>
					<span className="ai-latest-arrow">
						<ArrowDown aria-hidden />
					</span>
					{working ? (
						<span className="ai-latest-status">
							{working}
							<BusyDots />
						</span>
					) : null}
				</button>
			</div>
		</div>
	);
}
