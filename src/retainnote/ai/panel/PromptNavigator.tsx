import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, Copy, Search } from '../../icons/index.ts';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { BusyDots } from './activity/rail-icon';
import { filterDialogue, markedParts, queryWords } from './answer-filter';
import { timeWords } from './message-time';

/** What the author said, as the navigator lists it: its row in the conversation, its id, its words. */
export type RailMark = { index: number; id: string; text: string; started?: number | null };

// From OpenChamber: packages/ui/src/components/chat/components/PromptNavigatorRail.tsx (adapted)
/**
 * Where one is in a long conversation, and the way to anywhere in it (OpenChamber's prompt navigator): at the top right,
 * a few ticks (five at most, however long it is), the one standing for where one is darker; the pointer resting on them
 * (a moment: crossing the corner opens nothing) or a click opens the list of what the author said, the one where one is
 * marked and in its middle; a row clicked goes there. ↑ ↓ Home End move in the list, ↩ goes, Esc shuts it. Leaving the
 * list shuts it a moment after (not while it has the keys). RetainNote's ⌘⌥[ ⌘⌥] go on going a thing said back and on.
 */

const INDICATOR_TICKS = 5;
const PANEL_SHOW_DELAY_MS = 120;
const PANEL_HIDE_DELAY_MS = 160;

const resolveIndicatorTick = (index: number, total: number, ticks: number): number => {
	if (total <= 1 || ticks <= 1) return 0;
	return Math.round((index / (total - 1)) * (ticks - 1));
};

function matches(text: string, words: string[]) {
	return markedParts(text, words).map((part, i) => part.hit ? <mark key={i}>{part.text}</mark> : part.text);
}

export function PromptNavigatorRail({ marks, items, at, onGo, onCopy }: {
	marks: RailMark[]; items: readonly ConversationItem[]; at: string; onGo(id: string): void; onCopy(text: string): Promise<boolean>;
}) {
	const listId = useId();
	const rowId = useCallback((id: string) => `${listId}-${id}`, [listId]);
	const trigger = useRef<HTMLButtonElement>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const [hoverOpen, setHoverOpen] = useState(false);
	const [keysOpen, setKeysOpen] = useState(false);
	const [highlighted, setHighlighted] = useState<number | null>(null);
	const open = hoverOpen || keysOpen;
	const [query, setQuery] = useState('');
	const filter = useRef<HTMLInputElement>(null);
	const words = useMemo(() => queryWords(query), [query]);
	const results = useMemo(() => open ? filterDialogue(marks, items, words) : [], [open, marks, items, words]);
	const activeIndex = marks.findIndex((mark) => mark.id === at);
	const currentIndex = activeIndex >= 0 ? activeIndex : marks.length - 1;
	const selected = Math.min(highlighted ?? (words.length ? 0 : currentIndex), results.length - 1);
	useEffect(() => { if (!open) setQuery(''); }, [open]);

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
			const result = results[index];
			if (!result) return;
			onGo(result.target);
			// Gone: not opened again by the pointer still resting on the corner, until it leaves.
			suppressHover.current = true;
			close();
		},
		[close, results, onGo],
	);

	// Opened by a click (or the keys): the keys the list's, where one is under them (OpenChamber's keyboard-opened panel).
	useEffect(() => {
		if (!keysOpen) return;
		filter.current?.focus({ preventScroll: true });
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
			const next = Math.max(0, Math.min(results.length - 1, index));
			setHighlighted(next);
			const list = listRef.current;
			const mark = results[next]?.mark;
			const row = list && mark ? list.querySelector<HTMLElement>(`#${CSS.escape(rowId(mark.id))}`) : null;
			if (!list || !row) return;
			// The list scrolled, not by scrollIntoView (which would scroll the conversation too).
			if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
			else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
		},
		[results, rowId],
	);

	const keyDown = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			if (event.nativeEvent.isComposing || event.target instanceof HTMLButtonElement && event.key !== 'Escape') return;
			const current = selected;
			if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
				event.preventDefault();
				moveHighlight(current + (event.key === 'ArrowUp' ? -1 : 1));
			} else if (!query && (event.key === 'Home' || event.key === 'End')) {
				event.preventDefault();
				moveHighlight(event.key === 'Home' ? 0 : results.length - 1);
			} else if (event.key === 'Enter' || (event.key === ' ' && event.target !== filter.current)) {
				event.preventDefault();
				select(current);
			} else if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				close();
				requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
			}
		},
		[close, selected, query, results.length, moveHighlight, select],
	);

	if (!marks.length) return null;
	const tickCount = Math.min(marks.length, INDICATOR_TICKS);
	const currentTick = resolveIndicatorTick(currentIndex, marks.length, tickCount);
	const highlightedMark = highlighted !== null ? results[selected]?.mark : undefined;
	return (
		<nav aria-label={t('跳到说过的话')} className="ai-rail oc-prompt-navigator" onMouseEnter={navEnter} onMouseLeave={navLeave}>
			{open ? (
				<div className="ai-rail-panel" onKeyDown={keyDown} onBlur={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null) && keysOpen) close();
				}}>
					<div className="ai-outline-search">
					<Search aria-hidden />
					<input type="search" ref={filter} className="ai-rail-filter" value={query}
						aria-controls={listId} aria-activedescendant={highlightedMark ? rowId(highlightedMark.id) : undefined}
						aria-label={t('筛选我的提问')} placeholder={t('搜索提问和回答')}
						onFocus={() => { clearTimers(); setKeysOpen(true); }}
						onChange={(event) => {
							setQuery(event.currentTarget.value);
							setHighlighted(0);
							if (listRef.current) listRef.current.scrollTop = 0;
						}} />
					<span role="status">{words.length ? results.length : currentIndex + 1} / {marks.length}</span>
					</div>
					{!results.length && <span className="ai-rail-empty" role="status">{t('没有匹配的提问')}</span>}
					<div
						id={listId}
						ref={listRef}
						role="listbox"
						tabIndex={-1}
						aria-label={t('跳到说过的话')}
						aria-activedescendant={highlightedMark ? rowId(highlightedMark.id) : undefined}
						className="ai-rail-list"
					>
						{results.map(({ mark, target, index: original, title, snippet }, index) => {
							const text = title || t('（没有文字）');
							const here = original === activeIndex;
							return (
								<div
									key={mark.id}
									id={rowId(mark.id)}
									role="option"
									aria-selected={mark === highlightedMark}
									aria-current={here ? 'true' : undefined}
									data-prompt-index={original}
									data-mark={mark.id}
									data-when={mark.started ? timeWords(mark.started) : undefined}
									data-reply={target !== mark.id || undefined}
									title={here ? t('当前：{text}', { text }) : text}
									className={cn('ai-rail-mark', here && 'is-here', mark === highlightedMark && 'is-highlighted')}
									onMouseMove={() => {
										if (highlighted !== index) setHighlighted(index);
									}}
									onMouseDown={(event) => event.preventDefault()}
									onClick={() => select(index)}
								>
									<span className="ai-outline-lines">
										<span>{matches(text, words)}</span>
										{snippet && <span className="ai-rail-snippet">{matches(snippet, words)}</span>}
									</span>
								</div>
							);
						})}
					</div>
					{results[selected] && (
						<div className="ai-outline-foot">
							<span>{results[selected].target !== results[selected].mark.id ? t('↵ 跳到回答') : t('↵ 跳到提问')}</span>
							<button type="button" disabled={!results[selected].mark.text} onClick={() => void onCopy(results[selected].mark.text)}>
								<Copy aria-hidden />{t('复制提问')}
							</button>
						</div>
					)}
				</div>
			) : (
				<button
					type="button"
					aria-label={t('跳到说过的话')}
					aria-haspopup="listbox"
					aria-expanded={false}
					className="ai-rail-ticks"
					ref={trigger}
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
