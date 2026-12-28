import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';
import { ChevronDown, ChevronUp, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Tip } from '../../ui/tooltip';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { canMark, chatMatches, foldedPartOf, itemSelector, mark, rangesIn, type ChatMatch } from './chat-find';
import { openForFind } from './answer-fold-state';
import { keepMatch, QUERY_REST, scheduleChatFind } from './find-refresh';
import { rowOfItem, turnOf, type Row } from './turn-layout';

/** What the find bar needs of the conversation's list (Transcript.tsx). */
export type FindHost = {
	/** What holds the conversation (its rows come and go; this stays). */
	root: RefObject<HTMLDivElement | null>;
	virtuoso: RefObject<VirtuosoHandle | null>;
	items: ConversationItem[];
	rows: Row[];
	/** The first row on the screen: what is found first from where one is. */
	topRow(): number;
	/** Opens the finished turn begun by `id` (folded whole). */
	openTurn(id: string): void;
	/** The reader taken elsewhere in it: no longer kept at its end (stick-to-end.ts). */
	leaveEnd(): void;
	/** The bar shut: at its end once scrolled there by anything, as ever. */
	back(): void;
};

/** The row an item is drawn in (or its reply's timeline); -1: in a turn folded. */
function rowOf(rows: Row[], id: string): number {
	const { index, folded } = rowOfItem(rows, id);
	return folded ? -1 : index;
}

/** Collect eligible ids in one pass, including replies outside the mounted window. */
function firstAtOrAfter(matches: ChatMatch[], rows: Row[], from: number): number {
	if (!matches.length) return 0;
	const ids = new Set<string>();
	for (let i = Math.max(0, from); i < rows.length; i++) {
		const row = rows[i]!;
		if ('item' in row) ids.add(row.item.id);
		else if ('reply' in row && (!row.reply.head || row.reply.head.open)) {
			for (const item of row.reply.items) ids.add(item.id);
		}
	}
	return Math.max(0, matches.findIndex((hit) => ids.has(hit.id)));
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * ⌘F in the conversation (after t3code's thread find, MIT, THIRD_PARTY_NOTICES.md), with focus in the AI panel: a bar
 * over its top right, the words looked for, how many places and which one this is, ↑↓ (or ↩ ⇧↩) from place to place,
 * Esc to shut it. Found in what the author said, what the AI answered and thought, drawn or not (the list draws the rows
 * near the screen): gone to, a stretch of work or a turn folded opened, a long message or a thought opened; the places
 * on the screen marked, the current one darker.
 */
export function FindBar({ host, onClose }: { host: FindHost; onClose(): void }) {
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<{ matches: ChatMatch[]; at: number } | null>(null);
	const input = useRef<HTMLInputElement>(null);
	const schedule = useRef<ReturnType<typeof scheduleChatFind> | null>(null);
	const matches = results?.matches;
	const at = results?.at ?? 0;
	const current = matches?.[at];
	// The latest of what is asked of the host, for what goes on after a frame or two.
	const latest = useRef(host);
	latest.current = host;
	/** Which going-to is the latest: one begun before is dropped. */
	const going = useRef(0);

	useEffect(() => {
		input.current?.focus();
		input.current?.select();
		// ⌘F again, while it is open: its words selected, to type others.
		const again = () => {
			input.current?.focus();
			input.current?.select();
		};
		const panel = host.root.current?.parentElement;
		panel?.addEventListener('ai-find-again', again);
		return () => {
			panel?.removeEventListener('ai-find-again', again);
			mark([], null);
			latest.current.back();
		};
	}, []);

	useLayoutEffect(() => {
		if (!query.trim()) return;
		const work = scheduleChatFind(() => {
			const now = latest.current;
			const matches = chatMatches(now.items, query);
			const from = now.topRow();
			setResults((previous) => {
				const chosen = previous?.matches[previous.at];
				const at = previous && chosen
					? keepMatch(matches, chosen, previous.at)
					: firstAtOrAfter(matches, now.rows, from);
				return { matches, at };
			});
		});
		schedule.current = work;
		return () => {
			work.stop();
			schedule.current = null;
		};
	}, [query]);
	useEffect(() => schedule.current?.changed(), [host.items]);

	// The places on the screen marked (again as rows are drawn, words come, a fold opens); the current one darker.
	useEffect(() => {
		const root = host.root.current;
		if (!root || !matches?.length) {
			mark([], null);
			return;
		}
		const ids = new Map<string, ChatMatch>();
		for (const match of matches) ids.set(match.id, match);
		let pending = 0;
		const paint = () => {
			pending = 0;
			const ranges: Range[] = [];
			let currentRange: Range | null = null;
			// Query only the rows mounted by the virtualizer, even with thousands of matches.
			for (const holder of root.querySelectorAll<HTMLElement>('.ai-user[data-said], .ai-answer[data-item], .ai-thought[data-thought]')) {
				const match = ids.get(holder.dataset.said ?? holder.dataset.item ?? holder.dataset.thought ?? '');
				if (!match) continue;
				const element = holder.querySelector(itemSelector(match));
				if (!element) continue;
				const found = rangesIn(element, query);
				ranges.push(...found);
				if (current && match.id === current.id) currentRange = found[Math.min(current.occurrence, found.length - 1)] ?? null;
			}
			mark(ranges, currentRange);
		};
		paint();
		const later = () => {
			// Repainting scans visible DOM text. Streaming can change that text every frame.
			pending ||= window.setTimeout(paint, QUERY_REST);
		};
		const observer = new MutationObserver(later);
		observer.observe(root, { childList: true, subtree: true, characterData: true });
		return () => {
			observer.disconnect();
			clearTimeout(pending);
		};
	}, [matches, current?.id, current?.occurrence, query]);

	// The current place gone to.
	useEffect(() => {
		if (current) void goTo(current, query);
		else openForFind(null, null);
		return () => { going.current++; };
	}, [current?.id, current?.occurrence, query]);

	async function goTo(match: ChatMatch, words: string): Promise<void> {
		const turn = ++going.current;
		const stale = () => turn !== going.current;
		// In a turn folded: the turn opened first.
		if (rowOf(latest.current.rows, match.id) < 0) {
			const begun = turnOf(latest.current.items, match.id);
			if (begun) latest.current.openTurn(begun);
			for (let tries = 0; tries < 20 && !stale() && rowOf(latest.current.rows, match.id) < 0; tries += 1) await frame();
		}
		const index = rowOf(latest.current.rows, match.id);
		if (index < 0 || stale()) return;
		const root = latest.current.root.current;
		const scroller = root?.querySelector<HTMLElement>('.ai-transcript');
		if (!root || !scroller) return;
		const findElement = () => root.querySelector(itemSelector(match));
		latest.current.leaveEnd();
		if (!findElement()) latest.current.virtuoso.current?.scrollToIndex({ index, align: 'center' });
		let element: Element | null = null;
		for (let tries = 0; tries < 60 && !stale(); tries += 1) {
			await frame();
			if (stale()) return;
			// A thought folded: opened, to show its words.
			const thought = match.kind === 'thought' ? root.querySelector<HTMLElement>(`.ai-thought[data-thought="${CSS.escape(match.id)}"]:not(.is-open) > .activity-row-toggle`) : null;
			if (thought) {
				thought.click();
				continue;
			}
			element = findElement();
			if (element) break;
		}
		if (!element || stale()) return;
		let found = rangesIn(element, words);
		let range: Range | null = found[match.occurrence] ?? found.at(-1) ?? null;
		// In an answer read folded (回答折叠): the part that holds it opened in place (one at a time), as TextFold's reader
		// does for words its level leaves out; the place looked for in that part.
		const said = match.kind === 'message' ? latest.current.items.find((item) => item.id === match.id) : undefined;
		const folds = element.closest('.ai-answer')?.querySelector('.ai-fold-body[data-fold]');
		const part = said?.kind === 'message' && folds ? foldedPartOf(said.text, words, match.occurrence) : null;
		openForFind(part ? match.id : null, part?.key ?? null);
		if (part) {
			const partOf = () => findElement()?.querySelector<HTMLElement>(`[data-fold-key="${CSS.escape(part.key)}"]`) ?? null;
			for (let tries = 0; tries < 20 && !stale() && !partOf()?.hasAttribute('data-fold-open'); tries += 1) await frame();
			if (stale()) return;
			const shown = partOf();
			found = shown ? rangesIn(shown, words) : [];
			range = found[part.inner] ?? found.at(-1) ?? range;
		}
		// In a long message folded: opened.
		const folded = range?.startContainer.parentElement?.closest('.ai-fold[data-folded]');
		const toggle = folded?.parentElement?.querySelector<HTMLButtonElement>(':scope > .ai-fold-toggle');
		if (folded && toggle) {
			toggle.click();
			await frame();
			await frame();
			if (stale()) return;
			const again = findElement();
			range = again ? (rangesIn(again, words)[match.occurrence] ?? null) : null;
		}
		if (!range) return;
		// In a box of its own height (a thought, a run of steps): scrolled in it first, then the conversation.
		const box = range.startContainer.parentElement?.closest<HTMLElement>('.ai-thought-text, .activity-box-body');
		const place = (holder: HTMLElement) => {
			const shown = range!.getBoundingClientRect();
			const frameBox = holder.getBoundingClientRect();
			if (shown.top < frameBox.top + 24 || shown.bottom > frameBox.bottom - 24) holder.scrollTop += shown.top - frameBox.top - holder.clientHeight / 2;
		};
		if (box) place(box);
		place(scroller);
		// Rows just opened are measured again for a moment (and the list, at its end before, keeps to it): kept in sight.
		for (let tries = 0; tries < 30 && !stale() && range.startContainer.isConnected; tries += 1) {
			await frame();
			if (stale()) return;
			if (box) place(box);
			place(scroller);
		}
		// No marks in this browser: the item shown a moment.
		if (!stale() && !canMark()) {
			const holder = element.closest<HTMLElement>('.ai-answer, .ai-user, .ai-thought');
			holder?.classList.remove('is-flashed');
			void holder?.offsetWidth;
			holder?.classList.add('is-flashed');
		}
	}

	const step = (by: 1 | -1) => {
		setResults((now) => now?.matches.length
			? { ...now, at: (now.at + by + now.matches.length) % now.matches.length }
			: now);
	};

	return (
		<div className="ai-find-bar" role="search" aria-label={t('在这段对话里查找')}>
			<input
				ref={input}
				className={cn('ai-find-input', matches?.length === 0 && 'is-none')}
				type="text"
				spellCheck={false}
				value={query}
				placeholder={t('在这段对话里查找')}
				aria-label={t('在这段对话里查找')}
				onChange={(event) => {
					setQuery(event.target.value);
					setResults(null);
				}}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing || event.keyCode === 229) return;
					if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						step(event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1);
					} else if (event.key === 'Escape') {
						// Esc shuts the bar, not what else it does in the panel (stopping the AI).
						event.preventDefault();
						onClose();
					}
				}}
			/>
			<span className="ai-find-count" aria-live="polite">
				{matches ? (matches.length ? `${at + 1}/${matches.length}` : t('无结果')) : ''}
			</span>
			<Tip label={t('上一处（⇧↩）')}>
				<button type="button" className="ai-find-button" aria-label={t('上一处（⇧↩）')} disabled={!matches?.length} onClick={() => step(-1)}>
					<ChevronUp aria-hidden />
				</button>
			</Tip>
			<Tip label={t('下一处（↩）')}>
				<button type="button" className="ai-find-button" aria-label={t('下一处（↩）')} disabled={!matches?.length} onClick={() => step(1)}>
					<ChevronDown aria-hidden />
				</button>
			</Tip>
			<Tip label={t('关闭（Esc）')}>
				<button type="button" className="ai-find-button" aria-label={t('关闭（Esc）')} onClick={onClose}>
					<X aria-hidden />
				</button>
			</Tip>
		</div>
	);
}
