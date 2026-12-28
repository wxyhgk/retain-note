import { forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Virtuoso, type ItemProps, type VirtuosoHandle } from 'react-virtuoso';
import { motion } from 'motion/react';
import { SPRING } from '../../ui/motion';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';

import { Check, Copy, CornerUpLeft, MessagesSquare, MessageCircleQuestion, TextQuote } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { WIDGET_ASK, WIDGET_START, WIDGET_STATE, type WidgetAsk, type WidgetStart, type WidgetTold } from '@blog/kernel/widget-events.ts';
import { cn, uiLayer } from '@retainnote/lib/utils';
import { fadeEdges, glideBehavior } from '../../common/scroll-fade';
import type { AsideRecord, Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { warmInline } from '../../api/conversations';
import { Aside } from './Aside';
import { observePluginBlocks } from '../../plugins';
import { renderedAnswerStore } from './rendered-answers';
import { markdownOfSelection, pictureUrl } from '../ai-markdown';
import { Attachment, Item, itemProps, noteOpened, picturesOf } from './Items';
import { askedLists, firstLine, type Asked, type AskedLists } from './asked-list';
import { DigestCard, DigestChip, useDigest } from './DigestCard';
import { Welcome } from './Welcome';
import { showCopied } from './copy-button';
import { writeCopied } from '@blog/editor-kit/clipboard/copied.ts';
import { Shimmer } from './Shimmer';
import { laidOut, rowKey, rowOfItem, turnOf, turnsEnded, type Row } from './turn-layout';
import { messageTimes } from './message-time';
import { RunningClock, SwitchRow } from './TurnChrome';
import { AlsoFoot, AlsoTabs } from './AlsoTabs';
import { TeamCompare } from './TeamCompare';
import { byAuthor, delegationPlaces, firstTryOf, isActive, latestTries } from './team';
import { DelegationPlacesContext, type DelegationPlaces } from './activity/activity-context';
import type { DelegationShown } from './activity/model';
import { ReplyView } from './activity/ActivityTimeline';
import { guessOf, keepGuess, keepPlace, openAt, placeOf, preserveReadingPosition, readingBlock, readingOffset, topRowOf } from './reading-place';
import { END_TOLERANCE, LEAVE_END, stickToEnd } from './stick-to-end';
import { FindBar } from './FindBar';
import { PromptNavigatorRail, ScrollToBottomButton } from './PromptNavigator';
import { annotate } from './annotations';
import { answerPassage, watchAnswerPassages } from './answer-passage';
import { PictureViewer } from './PictureViewer';
import { galleryOf, PICTURES, type Gallery } from './picture-gallery';
import { copyAs, copyPayload, saidPart } from './selection-copy';
import { useCopied } from './copy-button';
import { FormulaCopy } from './FormulaCopy';
import { type PanelActions, type PanelState } from './panel-state';

const NO_PICTURES: string[] = [];
const NO_PLACES: DelegationPlaces = { byCall: new Map(), leftover: new Map() };

/** The pictures a turn's steps looked at (a plot the agent drew, read), the first few: on its row, small. */
function turnPictures(items: ConversationItem[], begun: string): string[] {
	const pictures = new Set<string>();
	for (let at = items.findIndex((item) => item.id === begun) + 1; at > 0 && at < items.length && pictures.size < 3; at += 1) {
		const item = items[at]!;
		if (item.kind === 'user' && !item.steer) break;
		if (item.kind === 'tool') for (const path of picturesOf(item)) pictures.add(path);
	}
	return [...pictures].slice(0, 3);
}

/** A picture in what is said or in a step, clicked: large, over everything, among the others of where it is. */
function pictureClicked(event: MouseEvent, show: (gallery: Gallery) => void): void {
	const picture = (event.target as Element | null)?.closest?.<HTMLImageElement>(PICTURES);
	if (!picture) return;
	event.preventDefault();
	show(galleryOf(picture));
}

/**
 * Part of what the AI said selected and copied: as Markdown (its formulas as $TeX$, a table as a table), and as HTML
 * with its formulas MathML (selection-copy.ts); the author's words in it as they are. One with none of an answer in it
 * is copied as the browser copies it.
 */
function copied(event: ClipboardEvent, root: HTMLElement | null): void {
	const selection = document.getSelection();
	if (!root || !selection || selection.isCollapsed || !selection.rangeCount || !event.clipboardData) return;
	// Its part that is of what was said: a paragraph triple-clicked runs on past it, a selection may begin in the question.
	const range = saidPart(selection.getRangeAt(0), root);
	if (!range) return;
	const payload = copyPayload(range, root);
	if (!payload) return;
	event.preventDefault();
	event.clipboardData.setData('text/plain', payload.text);
	event.clipboardData.setData('text/html', payload.html);
	// And as the RetainNote's own (clipboard/copied.ts): pasted in an article or the input, its Markdown, blocks and all
	// (a code block's language, a molecule), not the HTML drawn of it.
	writeCopied(event.clipboardData, { from: null, markdown: payload.text });
}

/**
 * The selection bar's 复制: what is selected copied as ⌘C copies it (Markdown, HTML with formulas as MathML, the
 * RetainNote's own kind), the button a check and 已复制 a moment, no toast.
 */
function SelectionCopy({ root }: { root: React.RefObject<HTMLElement | null> }) {
	const { copied, onCopy } = useCopied(async () => {
		const selection = document.getSelection();
		const node = root.current;
		if (!node || !selection || selection.isCollapsed || !selection.rangeCount) return false;
		const range = saidPart(selection.getRangeAt(0), node);
		const payload = range ? copyPayload(range, node) : null;
		return payload ? copyAs(payload.text, payload.html) : false;
	});
	return (
		<button type="button" className={`ai-selection-copy${copied ? ' is-copied' : ''}`} aria-label={copied ? t('已复制') : t('复制')} onClick={onCopy}>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
			{copied ? t('已复制') : t('复制')}
		</button>
	);
}

/** A code block's copy button clicked (ai-markdown.ts): its code copied, the button a check a moment (no toast). */
function copyClicked(event: MouseEvent, copy: PanelActions['copy']): void {
	const button = (event.target as Element | null)?.closest?.<HTMLElement>('.ai-copy');
	if (!button) return;
	event.preventDefault();
	void copy(button.dataset.copy ?? '', null).then((done) => done && showCopied(button));
}

/** What the plugins' previews leave to be drawn (a molecule's 3D view, a widget's frame), drawn in `node` too. */
function usePluginBlocks(node: React.RefObject<HTMLElement | null>, ready = true): void {
	useEffect(() => {
		if (ready && node.current) void observePluginBlocks(node.current);
	}, [ready]);
}

/**
 * How tall the conversation is, as `--ai-log-h` on it: what has a height of its own in it (a thought, a run of steps)
 * as high as a part of it. Set only as its height changes (not its width: the right panel's edge dragged).
 */
function useLogHeight(node: React.RefObject<HTMLElement | null>): void {
	useEffect(() => {
		const element = node.current;
		if (!element) return;
		let height = -1;
		const measured = new ResizeObserver(() => {
			const now = Math.round(element.clientHeight);
			if (now === height || !now) return;
			height = now;
			element.style.setProperty('--ai-log-h', `${now}px`);
		});
		measured.observe(element);
		return () => measured.disconnect();
	}, []);
}

/**
 * The widgets in the answers, as ChatGPT's and Claude's apps in a conversation: what one asks (a button in it) is said
 * in the conversation; what it tells of itself is kept for it, and told the AI with what is said next; it may be shown
 * large. Each known by its conversation, its answer and its place in it.
 */
function useWidgets(node: React.RefObject<HTMLElement | null>, actions: PanelActions, conversation: string): void {
	useEffect(() => {
		const root = node.current;
		if (!root || !conversation) return;
		const keyOf = (target: EventTarget | null): string | null => {
			const figure = target instanceof HTMLElement ? target.closest('figure.note-widget') : null;
			const answer = figure?.closest<HTMLElement>('[data-item]');
			if (!figure || !answer) return null;
			return `${conversation}/${answer.dataset.item}/${[...answer.querySelectorAll('figure.note-widget')].indexOf(figure)}`;
		};
		const started = (event: Event) => {
			const detail = (event as CustomEvent<WidgetStart>).detail;
			const key = keyOf(event.target);
			if (!key) return;
			Object.assign(detail, { canAsk: true, expand: true, state: actions.widgetState(key) });
		};
		const told = (event: Event) => {
			const { title, state } = (event as CustomEvent<WidgetTold>).detail;
			const key = keyOf(event.target);
			if (key) actions.widgetTold(key, title, state);
		};
		const asked = (event: Event) => {
			if (keyOf(event.target) && actions.widgetAsked((event as CustomEvent<WidgetAsk>).detail.text)) event.preventDefault();
			// Taken here or not, not the article's to take.
			event.stopPropagation();
		};
		root.addEventListener(WIDGET_START, started);
		root.addEventListener(WIDGET_STATE, told);
		root.addEventListener(WIDGET_ASK, asked);
		return () => {
			root.removeEventListener(WIDGET_START, started);
			root.removeEventListener(WIDGET_STATE, told);
			root.removeEventListener(WIDGET_ASK, asked);
		};
	}, [conversation]);
}

/**
 * The answers the server has drawn (rendered-answers.ts): what the conversation says told it as it changes (which answers
 * have ended); once its words are here (opened, drawn: never waited for), its latest asked for. The rest as their rows
 * come near the screen (ServerAnswer.tsx AnswerBody).
 */
function useRenderedAnswers(conversation: PanelState['conversation'], items: ConversationItem[], opening: string | null): void {
	const id = conversation?.id;
	const state = conversation?.state;
	useEffect(() => {
		if (id) renderedAnswerStore.track(id, items, state);
	}, [id, items, state]);
	const here = Boolean(id) && items.length > 0 && opening === null;
	useEffect(() => {
		if (here && id) renderedAnswerStore.opened(id);
	}, [here, id]);
}

/** Within this of its end, the conversation is at its end (kept there as it grows). */
const NEAR_END = 40;
/** How long ↓ goes on putting the conversation at its end at most (ms; scrollToEnd). */
const TO_END_FOR = 3000;
/** Where a conversation is opened, unless where it was read is kept: its end (the same each time: a new one, react-virtuoso puts it there again). */
const AT_END = { index: 'LAST', align: 'end' } as const;
/** A conversation opened again: how many frames the row it was read at is waited for (not on the page by then, let be). */
const SETTLE_WAIT = 120;
/** A jumped-to row's highlight: waited for this long (ms, while the list settles), then kept this long (ms). */
const FLASH_DELAY = 400;
const FLASH_FOR = 2400;
/** Reading place kept this long (ms) after the last scroll: a debounce, not a reading of where it rested. */
const PLACE_SAVE_AFTER = 250;
/*
 * What react-virtuoso is given, the same at each render (the conversation is drawn again as it is scrolled, as each word
 * comes, as its scroller is taken): given anew as it opened a long conversation, its rows were drawn 200 ms later.
 */
const ROW_KEY = (_: number, row: Row) => rowKey(row);
// No followOutput: stickToEnd (below) is the one driver kept at its end. Both together pulled on every
// streamed slice — Virtuoso to its last row, stickToEnd past it to the very end — and the visible row
// jumped back and forth between the two corrections, worse the longer the conversation (and on Windows).
/** Each row by its height to the fraction (react-virtuoso rounds it: over a long conversation the rows above the screen, stood for by their rounded heights, put its end a few pixels short). */
const ROW_HEIGHT = (element: HTMLElement) => element.getBoundingClientRect().height;
const BEYOND_SCREEN = { top: 800, bottom: 800 };

/**
 * ↓: the conversation to its end (a short glide when it is near, straight there when far: a smooth slide over a
 * long conversation takes as long as the distance), and put right once that has stopped short of it (react-virtuoso
 * may draw its rows anew at once on the way: with rows of a few heights, a long conversation was left short of its
 * end, ↓ showing);
 * not once the reader scrolls or clicks in it, nor after a while.
 */
function scrollToEnd(scroller: HTMLElement, list: React.RefObject<VirtuosoHandle | null>): void {
	const began = performance.now();
	let frame = 0;
	let settled = 0;
	let before = -1;
	const remaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
	list.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: glideBehavior(remaining, scroller.clientHeight) });
	const step = () => {
		const moving = scroller.scrollTop !== before;
		before = scroller.scrollTop;
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > END_TOLERANCE) {
			settled = 0;
			if (!moving) scroller.scrollTop = scroller.scrollHeight;
		} else settled += 1;
		if (performance.now() - began < TO_END_FOR && settled < 30) frame = requestAnimationFrame(step);
		else stop();
	};
	// A navigation command can come from outside the scroller (the prompt rail or search).
	const events = ['wheel', 'touchstart', 'pointerdown', 'keydown', LEAVE_END] as const;
	function stop(): void {
		cancelAnimationFrame(frame);
		for (const name of events) scroller.removeEventListener(name, stop);
	}
	for (const name of events) scroller.addEventListener(name, stop, { passive: true });
	frame = requestAnimationFrame(step);
}

/** The conversation's rows, as react-virtuoso lays them out (its list and each row, our classes; the space above them). */
const RowList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function RowList(props, ref) {
	// Keep the previous height during a row swap without constraining the list
	// Virtuoso measures. stickToEnd updates the outer box before paint.
	return (
		<div className="ai-items-space">
			<div {...props} ref={ref} className="ai-items" />
		</div>
	);
});
/**
 * When each row came while the conversation was looked at, by its key (noteArrivals): a row come just now (a step, an
 * answer, a card) rises into place as it is first drawn (motion); one drawn again (scrolled back to, the conversation
 * opened again) is where it is at once.
 */
const arrivals = new Map<string, number>();
/** How long after it came a row first drawn still rises in. */
const ARRIVING_FOR = 700;

/** The rows of a conversation known so far, and when those new since came (only while it is looked at). */
function noteArrivals(known: { current: { id: string | undefined; keys: Set<string> } | null }, id: string | undefined, rows: Row[]): void {
	const seen = known.current;
	if (seen?.id !== id || !seen) {
		known.current = { id, keys: new Set(rows.map(rowKey)) };
		return;
	}
	const now = performance.now();
	for (const [key, at] of arrivals) if (now - at > ARRIVING_FOR) arrivals.delete(key);
	for (const row of rows) {
		const key = rowKey(row);
		if (seen.keys.has(key)) continue;
		seen.keys.add(key);
		arrivals.set(key, now);
	}
}

/** A row: one come just now rising in, from a little below and clear (the same element either way: drawn again, kept). */
function RowItem({ item, context: _context, children, ...props }: ItemProps<Row> & { context?: unknown }) {
	const at = arrivals.get(rowKey(item));
	const fresh = at !== undefined && performance.now() - at < ARRIVING_FOR;
	return (
		// Fade only, no rise: a transform on virtualization rows being drawn and drawn again while an
		// answer streams in reads as the column shaking, especially in a long conversation.
		<motion.div {...props} className="ai-row" initial={fresh ? { opacity: 0 } : false} animate={{ opacity: 1, transition: SPRING }}>
			{children}
		</motion.div>
	);
}

const ROW_PARTS = {
	List: RowList,
	Item: RowItem,
	// The conversation's start: its 要点 (DigestCard.tsx), scrolled away with it.
	Header: ({ context }: { context?: { head?: ReactNode } }) => <div className="ai-items-start">{context?.head}</div>,
	// While a turn goes on, how long so far; its place kept after (TurnChrome.tsx).
	Footer: ({ context }: { context?: { since: number | null; agent?: { id: string; name: string } } }) => <RunningClock since={context?.since ?? null} agent={context?.agent} />,
};

/** The navigator is shown from so many things said on (OpenChamber's: three). */
const RAIL_LEAST = 3;

type AskedTab = keyof AskedLists;
const ASKED_TABS: Array<{ id: AskedTab; label: string; none: string }> = [
	{ id: 'said', label: t('我问的'), none: t('还没问过什么') },
	{ id: 'asides', label: t('问问'), none: t('还没有问问：选中 AI 回答里的一段文字，点「问问」') },
	{ id: 'questions', label: t('AI 问我的'), none: t('AI 还没问过你') },
];

/**
 * What was asked in the conversation, in one place (its button at the bottom right): what the author said, the 问问
 * asked beside it, what the AI asked them and how they answered. One clicked is gone to, shown a moment; a 问问 opened
 * again. Shut by Esc or a click elsewhere.
 */
function AskedList({ lists, onGo, onAside }: { lists: AskedLists; onGo: (tab: AskedTab, asked: Asked) => void; onAside: (aside: AskedLists['asides'][number], rect: DOMRect) => void }) {
	const [tab, setTab] = useState<AskedTab>(() => (lists.said.length ? 'said' : lists.asides.length ? 'asides' : 'questions'));
	const shown: Asked[] = lists[tab];
	return (
		<TabsPrimitive.Root className="ai-asked-body" value={tab} onValueChange={(value) => setTab(value as AskedTab)}>
			<TabsPrimitive.List className="ai-asked-tabs" aria-label={t('这段对话里的提问')}>
				{ASKED_TABS.map(({ id, label }) => (
					<TabsPrimitive.Trigger key={id} value={id} className={cn('ai-asked-tab', tab === id && 'is-on')}>
						{label}
						<span className="ai-asked-count">{lists[id].length}</span>
					</TabsPrimitive.Trigger>
				))}
			</TabsPrimitive.List>
			<TabsPrimitive.Content value={tab} className="ai-asked-panel">
			{shown.length ? (
				<ol className="ai-asked-rows">
					{shown.map((asked) => (
						<li key={asked.id}>
							<button
								type="button"
								className="ai-asked-row"
								title={asked.text}
								onClick={(event) => (tab === 'asides' ? onAside(asked as AskedLists['asides'][number], event.currentTarget.getBoundingClientRect()) : onGo(tab, asked))}
							>
								<span className="ai-asked-text">{firstLine(asked.text)}</span>
								{asked.detail && <span className="ai-asked-detail">{asked.detail}</span>}
							</button>
						</li>
					))}
				</ol>
			) : (
				<p className="ai-asked-none">{ASKED_TABS.find(({ id }) => id === tab)!.none}</p>
			)}
			</TabsPrimitive.Content>
		</TabsPrimitive.Root>
	);
}

/** How long a conversation being opened is shown as grey lines before it also says so, small and grey. */
const OPENING_SAID_AFTER = 1500;
/**
 * A row's height before it is drawn (an answer is taller, what was asked and a turn's line shorter): rows are drawn at
 * once from it, not one first to be measured (react-virtuoso's probe, a frame).
 */
// The first guess at an unmeasured row's height (react-virtuoso): a turn here runs 50–900px (median
// ~120, mean ~220 in a long technical conversation), so any single number is off for most rows and the
// list's total keeps being revised as rows are measured — dragging to the bottom then visibly churns.
// 240 is near that mean; measureRow below corrects it per conversation once enough rows are measured.
const ROW_GUESS = 240;
/** How many frames a conversation opened is looked at for its rows at their place at most, before it is shown anyway. */
const SHOWN_AFTER = 90;
/** Rows drawn around the screen while a conversation is first drawn: only those on it (the rest a moment after). */
const FIRST_SCREEN = { top: 0, bottom: 0 };

/**
 * A conversation of before being opened, its words on their way (`opening`), or its rows not yet laid out at their
 * place (react-virtuoso puts them at its end a few frames after it is made): grey lines as a conversation's (what was
 * asked, at the right; answers), at once. Not the welcome of one nothing was said in (it flashed at each switch,
 * 0.2–0.5 s), nor nothing (a blank 0.2–0.4 s, then the words, 2026-12-01); 正在打开对话… once it takes long. `over`:
 * laid over the list being drawn under it.
 */
function OpeningLines({ over = false }: { over?: boolean }) {
	const [long, setLong] = useState(false);
	useEffect(() => {
		const timer = window.setTimeout(() => setLong(true), OPENING_SAID_AFTER);
		return () => window.clearTimeout(timer);
	}, []);
	return (
		<div className={cn('ai-skeleton', over && 'is-over')} aria-busy="true" aria-label={t('正在打开对话…')}>
			<div className="ai-skeleton-lines">
				{[0, 1].map((turn) => (
					<div key={turn} className="ai-skeleton-turn">
						<span className="ai-skeleton-said" />
						<span className="ai-skeleton-line" style={{ width: '92%' }} />
						<span className="ai-skeleton-line" style={{ width: '84%' }} />
						<span className="ai-skeleton-line" style={{ width: '60%' }} />
					</div>
				))}
				{long && <Shimmer text={t('正在打开对话…')} active />}
			</div>
		</div>
	);
}

/**
 * What was said in the AI panel's conversation (AiPanel.tsx): its items in a virtual list (each drawn by Items.tsx), a
 * turn's work a reply (its capsule over a timeline of its steps, activity/), the rail of what the author asked, the list of questions, pictures shown large.
 */
export function Transcript({ state, actions, digestHost = null, startTray }: { state: PanelState; actions: PanelActions; digestHost?: HTMLElement | null; startTray?: HTMLElement | null }) {
	const { conversation, items } = state;
	/** Its 要点 (DigestCard.tsx): at its start; scrolled past (`pastDigest`), a chip by its title (in `digestHost`). */
	const digest = useDigest(conversation, items);
	const [pastDigest, setPastDigest] = useState(false);
	/** What holds the conversation (its rows come and go as they are scrolled to; this stays): clicks, selections, blocks. */
	const root = useRef<HTMLDivElement>(null);
	const virtuoso = useRef<VirtuosoHandle>(null);
	/** The guess at an unmeasured row's height, learned from the rows measured so far in this
	 * conversation (ROW_GUESS to start; corrected at 8 and 24 samples when the mean has moved). */
	const [rowGuess, setRowGuess] = useState(() => guessOf(conversation?.id) ?? ROW_GUESS);
	const rowGuessNow = useRef(guessOf(conversation?.id) ?? ROW_GUESS);
	const rowSamples = useRef<number[]>([]);
	const guessFor = useRef<string | null>(conversation?.id ?? null);
	useEffect(() => {
		rowSamples.current = [];
		guessFor.current = conversation?.id ?? null;
		const initial = guessOf(conversation?.id) ?? ROW_GUESS;
		rowGuessNow.current = initial;
		setRowGuess(initial);
	}, [conversation?.id]);
	const measureRow = useCallback((element: HTMLElement) => {
		const height = ROW_HEIGHT(element);
		const samples = rowSamples.current;
		if (height > 0 && samples.length < 60) {
			samples.push(height);
			if (samples.length === 8 || samples.length === 24) {
				const mean = Math.round(samples.reduce((total, value) => total + value, 0) / samples.length);
				if (Math.abs(mean - rowGuessNow.current) > 24) {
					rowGuessNow.current = mean;
					setRowGuess(mean);
					keepGuess(guessFor.current, mean);
				}
			}
		}
		return height;
	}, []);
	/** Away from the end by more than a screen: ↓ to it; `fresh`, something came meanwhile. */
	const [far, setFar] = useState<{ at: number } | null>(null);
	const fresh = far !== null && items.length > far.at;
	/**
	 * Turns the author folded or opened (by what began each); the others folded, but the one that went on while it was
	 * looked at (`armed`, below). Each thing said anew folds all above it again, whatever was opened (codeg's fold epoch).
	 */
	const [turnsOpen, setTurnsOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
	const [gallery, setGallery] = useState<Gallery | null>(null);
	/** ⌘F's bar open (FindBar.tsx). */
	const [finding, setFinding] = useState(false);
	/**
	 * Something of what the AI said selected: buttons over it, to quote it in what is said next, or to ask of it beside
	 * the conversation (the card of asking aside: item, the answer it is in, when it is all in one).
	 */
	const [quoting, setQuoting] = useState<{ top: number; left: number; bottom: number; start: number; markdown: string; item: string | null } | null>(null);
	const bar = useRef<HTMLDivElement>(null);
	// The bar over the words selected kept inside the conversation (a narrow panel, words selected near its edge).
	useLayoutEffect(() => {
		const shown = bar.current;
		const box = root.current?.getBoundingClientRect();
		if (!shown || !box || !quoting) return;
		const half = shown.offsetWidth / 2;
		shown.style.left = `${Math.min(Math.max(quoting.left, box.left + half + 4), box.right - half - 4)}px`;
	}, [quoting]);
	/**
	 * The turn that went on while the conversation was looked at (codeg's armed round): open while it goes on, folded
	 * to its capsule and answer as it ends (the author's call, 2026-12-01: not left open till something more is said, as
	 * codeg's is); opened again from its capsule. Turns of a conversation opened again: folded.
	 */
	const [armed, setArmed] = useState<string | null>(null);
	const latestBegun = useMemo(() => items.findLast((item) => item.kind === 'user' && !item.steer)?.id ?? null, [items]);
	/**
	 * The turns with 子 AI: those the author asked other AIs too (tabs over the answer, AlsoTabs.tsx; the tab chosen in
	 * each, the main AI's unless another's is), and those whose AI gave tasks out (steps of its timeline, open while one
	 * of them is at work or waits for the author: what is to be seen or done is not folded away; one that failed is said
	 * by its capsule, 「1 次失败」).
	 */
	const [alsoTabs, setAlsoTabs] = useState<ReadonlyMap<string, string>>(new Map());
	const teams = useMemo(() => {
		const also = new Set<string>();
		const delegated = new Set<string>();
		const busy = new Set<string>();
		for (const record of state.delegations) {
			if (!record.parentItemId) continue;
			(byAuthor(record) ? also : delegated).add(record.parentItemId);
		}
		for (const { record } of latestTries(state.delegations.filter((record) => !byAuthor(record)))) if (record.parentItemId && isActive(record)) busy.add(record.parentItemId);
		return { also, delegated, busy };
	}, [state.delegations]);
	const rows = useMemo(() => laidOut(items, (id, _otherwise, live) => turnsOpen.get(id) ?? ((live && id === armed) || teams.busy.has(id)), { also: teams.also, delegated: teams.delegated, tabOf: (turn) => alsoTabs.get(turn) ?? 'main' }), [items, turnsOpen, armed, teams, alsoTabs]);
	// A turn whose 子 AI were at work as it was looked at stays open once they are over (stopped from there, 全部停止:
	// not folded away under the author's hand); something said anew folds it as it folds all.
	const wasBusy = useRef<{ id: string | undefined; busy: ReadonlySet<string> }>({ id: conversation?.id, busy: new Set() });
	useEffect(() => {
		const before = wasBusy.current;
		const over = before.id === conversation?.id ? [...before.busy].filter((id) => !teams.busy.has(id)) : [];
		wasBusy.current = { id: conversation?.id, busy: teams.busy };
		if (over.length) setTurnsOpen((now) => (over.every((id) => now.has(id)) ? now : new Map([...now, ...over.filter((id) => !now.has(id)).map((id) => [id, true] as const)])));
	}, [teams.busy, conversation?.id]);
	const chooseTab = useCallback((turn: string, tab: string) => setAlsoTabs((now) => new Map(now).set(turn, tab)), []);
	/** Where the tasks the AI gave out are on the timelines: each its call's step (the latest try of it). */
	const places = useMemo<DelegationPlaces>(() => {
		const given = state.delegations.filter((record) => !byAuthor(record));
		if (!given.length) return NO_PLACES;
		const { byCall, leftover } = delegationPlaces(items, given);
		const shown = new Map<string, DelegationShown>();
		for (const { record, tries } of latestTries(given)) {
			const first = firstTryOf(record, given);
			shown.set(first, { record, tries, first });
		}
		const at = (first: string) => shown.get(first);
		return {
			byCall: new Map([...byCall].flatMap(([call, first]) => (at(first) ? [[call, at(first)!] as const] : []))),
			leftover: new Map([...leftover].map(([turn, firsts]) => [turn, firsts.flatMap((first) => (at(first) ? [at(first)!] : []))] as const)),
		};
	}, [items, state.delegations]);
	const knownRows = useRef<{ id: string | undefined; keys: Set<string> } | null>(null);
	useMemo(() => noteArrivals(knownRows, conversation?.id, rows), [rows, conversation?.id]);
	// What was in it as it was opened: its latest answer of those drawn whole, not let out as if just come (Items.tsx).
	noteOpened(conversation?.id, items);
	/** The answers that end turns: who answered, how long, what it used, under each. */
	const ended = useMemo(() => turnsEnded(items), [items]);
	// When each was said (message-time.ts), by Copy as the pointer is on it.
	const times = useMemo(() => messageTimes(items), [items]);
	/** While a turn goes on: when it began (the clock at the end). */
	const since = conversation?.state === 'running' ? (items.findLast((item): item is Extract<ConversationItem, { kind: 'user' }> => item.kind === 'user' && !item.steer)?.turn ?? null) : null;
	// Its steps' capsule says how long once there is one (进行中 · 4 步 · 48 秒, ActivityTimeline.tsx): the clock at the end
	// only before (the turn begun, nothing of it shown yet), not a second time.
	const capsuled = rows.some((row) => 'reply' in row && Boolean(row.reply.head?.live));
	const clock = useMemo(() => ({ since: since && !since.endedAt && !capsuled ? since.startedAt - Math.max(0, since.worked ?? 0) : null }), [since, capsuled]);
	/** 问问 kept, by the answer each was asked of (the same lists while none changes: its rows not drawn again). */
	const asidesBy = useMemo(() => {
		const by = new Map<string, AsideRecord[]>();
		for (const aside of state.asides) by.set(aside.item, [...(by.get(aside.item) ?? []), aside]);
		return by;
	}, [state.asides]);
	const said = useMemo(() => items.filter((item) => item.kind === 'user').length, [items]);
	const begun = useMemo(() => items.filter((item) => item.kind === 'user' && !item.steer).length, [items]);
	// (Something said anew in this conversation, not another conversation opened: that has a fold of its own, below.)
	const begunBefore = useRef({ id: conversation?.id, begun });
	useLayoutEffect(() => {
		const before = begunBefore.current;
		if (before.id === conversation?.id && begun > before.begun) setTurnsOpen((now) => (now.size ? new Map() : now));
		begunBefore.current = { id: conversation?.id, begun };
	}, [begun, conversation?.id]);
	/** What the author said, each by the row it is: the rail's marks (RAIL_LEAST of them or more). */
	const marks = useMemo(
		() => rows.flatMap((row, index) => ('item' in row && row.item.kind === 'user' && !row.item.steer ? [{ index, id: row.item.id, text: row.item.text, started: row.item.turn?.startedAt }] : [])),
		[rows],
	);
	/**
	 * The first row on the screen (⌘F finds from there), and the mark of what was said last above it, marked as where
	 * one is: drawn again only as that changes, not with each row scrolled past.
	 */
	const topRow = useRef(0);
	const [markedRow, setMarkedRow] = useState(0);
	const markOf = (row: number) => marks.findLast((mark) => mark.index <= row + 1)?.id ?? marks[0]?.id ?? '';
	const here = markOf(markedRow);
	/** What was asked in it, three ways (the list at the bottom right), and whether that list is open. */
	const asked = useMemo(() => askedLists(rows, state.asides), [rows, state.asides]);
	const [askedOpen, setAskedOpen] = useState(false);
	useEffect(() => setAskedOpen(false), [conversation?.id]);

	/**
	 * Opened again where it was being read (reading-place.ts), when nothing came since; else at its end. Where it is read
	 * kept as it is scrolled (a while after), forgotten at its end; the line read kept in place as the width changes.
	 */
	const [scroller, setScroller] = useState<HTMLElement | null>(null);
	// Stop both the ordinary follow and any pending correction from a click on ↓.
	const leaveEnd = useCallback(() => { scroller?.dispatchEvent(new Event(LEAVE_END)); }, [scroller]);
	const takeScroller = useCallback((node: HTMLElement | Window | null) => setScroller(node instanceof HTMLElement ? node : null), []);
	// On a move from the sidebar into the page the first row can stay at scrollTop 0 while
	// the rows below it are measured anew. There may be no scroll event to update the ↓ button.
	const markFade = useCallback((node: HTMLElement) => {
		const log = root.current;
		if (!log || !node.clientHeight) return;
		const edges = fadeEdges(node.scrollTop, node.scrollHeight, node.clientHeight);
		log.toggleAttribute('data-fade-top', edges.top);
		log.toggleAttribute('data-fade-bottom', edges.bottom);
		if (node.scrollHeight - node.scrollTop - node.clientHeight > node.clientHeight) setFar((now) => now ?? { at: items.length });
		else setFar(null);
	}, [items.length]);
	useEffect(() => {
		if (!scroller) return;
		markFade(scroller);
		const observer = new ResizeObserver(() => markFade(scroller));
		observer.observe(scroller);
		const rows = scroller.querySelector('.ai-items');
		if (rows) observer.observe(rows);
		return () => observer.disconnect();
	}, [scroller, markFade]);
	// Read once, as the list is made for a conversation (its key; once its items are there): not again as it grows.
	// The place it was left at, looked for in its rows as they come (the first drawn after another is opened may still be
	// the other's); not found within a few seconds, at its end as before.
	const placing = useRef<{ id: string; place: ReturnType<typeof placeOf>; since: number; done: boolean } | null>(null);
	const restoring = useRef(false);
	/** The conversation put back where it was read, the reader not having moved in it since. */
	const putBackIn = useRef<string | null>(null);
	if (conversation && placing.current?.id !== conversation.id) {
		const place = placeOf(conversation.id);
		placing.current = { id: conversation.id, place, since: Date.now(), done: !place };
	}
	let openIndex = -1;
	const placingNow = placing.current;
	if (placingNow && !placingNow.done && placingNow.place && items.length) {
		const at = openAt(placingNow.place, rows.map(rowKey), items.length);
		if (at) openIndex = at.index;
		else if (Date.now() - placingNow.since > 3000) placingNow.done = true;
	}
	const offsetInto = placingNow?.place?.offset ?? 0;
	const opening = useMemo(() => (openIndex >= 0 ? { index: openIndex, align: 'start' as const } : AT_END), [openIndex]);
	// Found: that row brought to the top, then scrolled into as far as it was read, once it is on the page and measured
	// (the list's own offset is applied to rows it has only guessed the heights of: off by as much again in a long answer).
	useLayoutEffect(() => {
		const at = placing.current;
		if (!scroller || !at || at.done || openIndex < 0) return;
		restoring.current = true;
		// Read there: not kept at its end (it may have been, its rows found a moment after it was opened).
		leaveEnd();
		putBackIn.current = at.id;
		virtuoso.current?.scrollToIndex({ index: openIndex, align: 'start' });
		let frame = 0;
		// Put right in each of a few frames with the row on the page. The first ones may not have it yet, the list still
		// measuring: those counted apart, in frames, not time (a busy computer's frame can take a second or more: given
		// up after so long, the row came after and the conversation was left at its start).
		let tries = 0;
		let waited = 0;
		const block = at.place?.block;
		let observer: ResizeObserver | undefined;
		let timeout: number | undefined;
		const cleanup = () => {
			cancelAnimationFrame(frame);
			clearTimeout(timeout);
			observer?.disconnect();
			scroller.removeEventListener('wheel', finish);
			scroller.removeEventListener('touchmove', finish);
			window.removeEventListener('pointerdown', finish, true);
			window.removeEventListener('keydown', finish, true);
			restoring.current = false;
		};
		const finish = () => {
			at.done = true;
			cleanup();
		};
		const align = (element: HTMLElement) => {
			const into = scroller.getBoundingClientRect().top - element.getBoundingClientRect().top;
			const target = readingOffset(element, block) ?? offsetInto;
			if (Math.abs(into - target) > 1) scroller.scrollTop += target - into;
		};
		const settle = () => {
			const element = scroller.querySelector<HTMLElement>(`[data-index="${openIndex}"]`);
			if (element) {
				align(element);
				tries += 1;
			} else {
				virtuoso.current?.scrollToIndex({ index: openIndex, align: 'start' });
				waited += 1;
			}
			if (tries < 8 && waited < SETTLE_WAIT) frame = requestAnimationFrame(settle);
			else if (element && block && element.querySelector('img, video, iframe')) {
				// A preview above the saved block may get its height after the first few frames.
				observer = new ResizeObserver(() => {
					if (element.isConnected && element.dataset.index === String(openIndex)) align(element);
					else finish();
				});
				observer.observe(element);
				timeout = window.setTimeout(finish, 2000);
			} else finish();
		};
		// Scrolled by the reader meanwhile: where they go.
		scroller.addEventListener('wheel', finish, { passive: true });
		scroller.addEventListener('touchmove', finish, { passive: true });
		window.addEventListener('pointerdown', finish, true);
		window.addEventListener('keydown', finish, true);
		frame = requestAnimationFrame(settle);
		return cleanup;
	}, [scroller, openIndex, conversation?.id]);
	// Kept at its end while it is read there (stick-to-end.ts): from the start when opened at its end, not when put back
	// where it was read (once there, the place let go, it is not then taken to its end).
	const opensAt = useRef(openIndex);
	opensAt.current = openIndex;
	/** Whether a turn is going on (stickToEnd follows only then and while first drawing: stick-to-end.ts). */
	const runningNow = useRef(false);
	runningNow.current = conversation?.state === 'running';
	const rowCount = useRef(rows.length);
	rowCount.current = rows.length;
	const stick = useRef<ReturnType<typeof stickToEnd> | null>(null);
	useLayoutEffect(() => {
		const content = scroller?.querySelector<HTMLElement>('.ai-items') ?? (scroller?.firstElementChild as HTMLElement | null | undefined);
		if (!scroller || !content) return;
		const head = scroller.querySelector<HTMLElement>('.ai-items-start');
		// To its last row (react-virtuoso's: the rows there drawn), and past it what is under the rows (the clock's place):
		// the last row aligned to the bottom left the list that much short of its very end.
		// Already there (an answer streaming in below): straight to the scroller's own bottom instead of
		// re-aiming by Virtuoso's estimated heights at every slice, which landed in bursts a hundred
		// pixels apart (the sidebar visibly stepping). The last row is drawn then, so the scroller's
		// height is the list's; a far jump (opened at its end) still goes by scrollToIndex.
		const toEnd = () => {
			const last = rowCount.current - 1;
			if (last >= 0 && scroller.querySelector(`[data-index="${last}"]`)) {
				scroller.scrollTop = scroller.scrollHeight;
				return;
			}
			virtuoso.current?.scrollToIndex({ index: 'LAST', align: 'end', offset: scroller.querySelector<HTMLElement>('.ai-running-clock')?.offsetHeight ?? 0 });
		};
		const sticking = stickToEnd(scroller, content, {
			atEnd: opensAt.current < 0,
			settle: rowCount.current > 2,
			over: head,
			follow: () => runningNow.current,
			lastIndex: () => rowCount.current - 1,
		}, toEnd, NEAR_END);
		stick.current = sticking;
		// Scrolled, clicked in or taken elsewhere (LEAVE_END) from where it was put back: read there now, by the reader.
		const moved = () => { putBackIn.current = null; };
		const moves = ['wheel', 'touchmove', 'pointerdown', 'keydown', LEAVE_END] as const;
		for (const name of moves) scroller.addEventListener(name, moved, { passive: true });
		return () => {
			for (const name of moves) scroller.removeEventListener(name, moved);
			stick.current = null;
			sticking.stop();
			scroller.dispatchEvent(new Event(LEAVE_END));
		};
	}, [scroller, conversation?.id]);
	// Something said anew: a place it was only put back at is given up, as when something came before it was opened
	// (openAt), and what is said and its answer followed. One the reader scrolled to is kept (↓ shown).
	const lastSaid = useMemo(() => items.findLast((item) => item.kind === 'user')?.id ?? null, [items]);
	const saidBefore = useRef({ id: conversation?.id, lastSaid });
	useLayoutEffect(() => {
		const before = saidBefore.current;
		saidBefore.current = { id: conversation?.id, lastSaid };
		if (before.id !== conversation?.id || !before.lastSaid || !lastSaid || before.lastSaid === lastSaid || putBackIn.current !== conversation?.id) return;
		putBackIn.current = null;
		stick.current?.toEndAgain();
	}, [lastSaid, conversation?.id]);
	const placeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	function keepReadingPlace(node: HTMLElement): void {
		if (placeTimer.current) clearTimeout(placeTimer.current);
		const id = conversation?.id;
		// Not while it is being put back where it was (nor before: the place would be lost).
		if (!id || restoring.current || (placing.current?.id === id && !placing.current.done)) return;
		placeTimer.current = setTimeout(() => {
			// A conversation switch or a hidden sidebar must not erase the previous place.
			if (!node.isConnected || !node.clientWidth || !node.clientHeight || placing.current?.id !== id) return;
			const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight <= NEAR_END;
			const top = atEnd ? null : topRowOf(node);
			const row = top ? rows[top.index] : undefined;
			const element = top && node.querySelector<HTMLElement>(`.ai-row[data-index="${top.index}"]`);
			const block = element ? readingBlock(element, node.getBoundingClientRect().top) : undefined;
			keepPlace(id, row && top ? { row: rowKey(row), offset: top.offset, count: items.length, block } : null);
		}, PLACE_SAVE_AFTER);
	}
	useEffect(() => (scroller ? preserveReadingPosition(scroller, () => !restoring.current && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > NEAR_END) : undefined), [scroller]);

	const stopFlash = useRef<(() => void) | null>(null);
	useLayoutEffect(() => () => stopFlash.current?.(), [conversation?.id]);

	/** Scroll to the row and highlight it even if the virtual list remounts it while measuring. A row already drawn
	    (near) is glided to; one not yet drawn is jumped straight to (a smooth slide over a long conversation takes
	    as long as its length). */
	function goTo(index: number, selector: string, behavior: 'auto' | 'smooth' = 'smooth'): void {
		const log = root.current;
		if (!log) return;
		stopFlash.current?.();
		for (const before of log.querySelectorAll('.is-flashed')) before.classList.remove('is-flashed');
		leaveEnd();
		const row = log.querySelector<HTMLElement>(`[data-index="${index}"]`);
		const frame = log.querySelector<HTMLElement>('.ai-transcript');
		const distance = row && frame ? Math.abs(row.getBoundingClientRect().top - frame.getBoundingClientRect().top) : null;
		virtuoso.current?.scrollToIndex({ index, align: 'start', behavior: behavior === 'smooth' ? glideBehavior(distance, frame?.clientHeight ?? 0) : 'auto' });
		const flash = () => {
			const target = log.querySelector(selector);
			if (target && !target.classList.contains('is-flashed')) target.classList.add('is-flashed');
		};
		const observer = new MutationObserver(flash);
		const start = setTimeout(() => {
			observer.observe(log, { childList: true, subtree: true, attributeFilter: ['class'] });
			flash();
		}, FLASH_DELAY);
		const stop = setTimeout(() => stopFlash.current?.(), FLASH_FOR);
		stopFlash.current = () => {
			clearTimeout(start);
			clearTimeout(stop);
			observer.disconnect();
			stopFlash.current = null;
		};
	}
	/** A line of the 要点 clicked: the item it is from scrolled to and shown (a step of work: its row). */
	/** What is to be gone to once its turn, folded, is open. */
	const goingTo = useRef<string | null>(null);
	useEffect(() => {
		const id = goingTo.current;
		goingTo.current = null;
		if (id) goToItem(id);
	}, [rows]);
	function goToItem(id: string): void {
		const { index, folded } = rowOfItem(rows, id);
		if (index < 0 || folded) {
			// Of a turn folded: the turn opened, then gone to (once it is laid out again, below).
			const turn = folded ?? turnOf(items, id);
			if (turn && turnsOpen.get(turn) !== true) {
				goingTo.current = id;
				setTurnsOpen((now) => new Map(now).set(turn, true));
			}
			return;
		}
		const row = rows[index]!;
		const item = 'item' in row && row.item.id === id ? row.item : null;
		const inReply = 'reply' in row ? row.reply.items.find((entry) => entry.id === id) : undefined;
		goTo(index, item?.kind === 'user' ? `.ai-user[data-said="${CSS.escape(id)}"]` : item?.kind === 'message' || inReply?.kind === 'message' ? `.ai-answer[data-item="${CSS.escape(id)}"]` : inReply ? `.ai-row[data-index="${index}"] [data-step-key="${CSS.escape(id)}"]` : `.ai-row[data-index="${index}"] > *`);
	}
	useEffect(() => {
		if (scroller && root.current?.contains(scroller) && state.jumpToItem) goToItem(state.jumpToItem);
	}, [scroller, state.jumpToItem]);
	// ⌘⌥[ and ⌘⌥] (opencode's): to what the author said before, and after, where one is; with focus in the panel.
	useEffect(() => {
		const panel = root.current?.parentElement;
		if (!panel) return;
		const key = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || !event.altKey || event.shiftKey) return;
			// By the key, not what it types (⌥ makes [ another character).
			if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') return;
			event.preventDefault();
			const at = marks.findIndex((mark) => mark.id === here);
			const to = marks[Math.min(marks.length - 1, Math.max(0, at + (event.code === 'BracketLeft' ? -1 : 1)))];
			if (to) goTo(to.index, `.ai-user[data-said="${CSS.escape(to.id)}"]`, 'auto');
		};
		panel.addEventListener('keydown', key);
		return () => panel.removeEventListener('keydown', key);
	}, [marks, here]);
	// ⌘F (with focus in the panel, before the article's ⌘F): found in this conversation; again, its words selected.
	useEffect(() => {
		const panel = root.current?.parentElement;
		if (!panel) return;
		const key = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return;
			if (!items.length) return;
			event.preventDefault();
			if (finding) panel.dispatchEvent(new Event('ai-find-again'));
			else setFinding(true);
		};
		panel.addEventListener('keydown', key);
		return () => panel.removeEventListener('keydown', key);
	}, [finding, items.length]);
	usePluginBlocks(root);
	useWidgets(root, actions, conversation?.id ?? '');
	useLogHeight(root);
	useRenderedAnswers(conversation, items, state.opening);
	useEffect(() => {
		const changed = () => {
			const selection = document.getSelection();
			if (!selection || selection.isCollapsed) setQuoting(null);
		};
		document.addEventListener('selectionchange', changed);
		return () => document.removeEventListener('selectionchange', changed);
	}, []);
	// The selection bar sits at the selection's coordinates when it was made: as the list moves under it
	// (scrolled by the reader, or kept at its end as an answer streams in below), it would float over
	// whatever text moved there and flicker against it. Virtuoso's onScroll clears it for its own
	// scrolls; the follows are ours, so listen on the scroller itself.
	useEffect(() => {
		if (!scroller) return;
		const clear = () => setQuoting(null);
		scroller.addEventListener('scroll', clear, { passive: true });
		return () => scroller.removeEventListener('scroll', clear);
	}, [scroller]);

	/** What is selected, if it is of what the AI said: offered to be quoted. */
	function offerQuote(): void {
		const selection = document.getSelection();
		const node = root.current;
		if (!selection || selection.isCollapsed || !selection.rangeCount || !node) return setQuoting(null);
		const range = selection.getRangeAt(0);
		const answer = (part: Node) => (part instanceof Element ? part : part.parentElement)?.closest('.ai-message');
		const from = answer(range.startContainer);
		const to = answer(range.endContainer);
		if (!from || !to || !node.contains(from) || !node.contains(to)) return setQuoting(null);
		const markdown = markdownOfSelection(range, node);
		const rect = range.getBoundingClientRect();
		const holder = from.closest<HTMLElement>('.ai-answer[data-item]');
		const item = holder && holder === to.closest('.ai-answer[data-item]') ? (holder.dataset.item ?? null) : null;
		setQuoting(markdown ? { top: rect.top, left: rect.left + rect.width / 2, bottom: rect.bottom, start: rect.left, markdown, item } : null);
		// Asked aside perhaps, next: a session of its AI made ready meanwhile.
		if (markdown && item && conversation) void warmInline(conversation.agent.id).catch(() => {});
	}

	// Another conversation shown (one of before, opened): none open, at its end (the list made anew for it, below).
	useLayoutEffect(() => {
		setFar(null);
		setTurnsOpen(new Map());
		setArmed(null);
		setFinding(false);
	}, [conversation?.id]);
	useLayoutEffect(() => {
		if (conversation?.state === 'running' && latestBegun) setArmed(latestBegun);
	}, [conversation?.state, latestBegun]);

	/*
	 * Another conversation opened: grey lines as a conversation's over its list till its rows are on the screen at its
	 * end (react-virtuoso makes them a few frames after the list is made, hidden till then), not a blank between. Not the
	 * conversation left held meanwhile: its rows and this one's both on the page, the same words found twice.
	 */
	const listKey = items.length > 0 ? (conversation?.id ?? '') : null;
	/** The conversation last being opened (one of before): only its list is covered so; one begun here grows in sight. */
	const lastOpened = useRef<string | null>(null);
	if (state.opening) lastOpened.current = state.opening;
	/** The list whose rows are on the screen. */
	const [shownList, setShownList] = useState<string | null>(null);
	const ready = listKey !== null && (shownList === listKey || lastOpened.current !== listKey);
	/** Being opened at its end: its first rows drawn (from its start), the list taken to its end at once, not a frame after. */
	const toEnd = useRef(false);
	toEnd.current = !ready && openIndex < 0;
	const firstDrawn = useCallback(() => {
		if (toEnd.current) virtuoso.current?.scrollTo({ top: Number.MAX_SAFE_INTEGER });
	}, []);
	useEffect(() => {
		if (!scroller || listKey === null || ready) return;
		let frame = 0;
		let looked = 0;
		let height = -1;
		const look = () => {
			looked += 1;
			const list = scroller.querySelector<HTMLElement>('[data-testid="virtuoso-item-list"]');
			// Opened at its end: its last row there, the list no longer growing under it (its rows measured); where it was
			// read: react-virtuoso shows the list once it is there. Not found in so long: shown as it is.
			const placed = opensAt.current >= 0
				? list?.style.visibility !== 'hidden'
				: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= END_TOLERANCE && scroller.scrollHeight === height && Boolean(scroller.querySelector(`[data-index="${rowCount.current - 1}"]`));
			height = scroller.scrollHeight;
			if ((list && list.childElementCount > 0 && placed) || looked > SHOWN_AFTER) setShownList(listKey);
			else frame = requestAnimationFrame(look);
		};
		frame = requestAnimationFrame(look);
		return () => cancelAnimationFrame(frame);
	}, [scroller, listKey, ready]);

	const copyDigest = useCallback((markdown: string) => void actions.copy(markdown, t('已复制要点')), [actions]);
	// (Gone to by the rows as they are now; the list's head and foot drawn again only as the 要点 or the clock change.)
	const goNow = useRef(goToItem);
	goNow.current = goToItem;
	const goDigest = useCallback((id: string) => goNow.current(id), []);
	useEffect(() => watchAnswerPassages(conversation?.id, root.current, goDigest), [conversation?.id, goDigest]);
	const listContext = useMemo(() => ({ ...clock, agent: conversation?.agent, head: conversation ? <DigestCard view={digest} onGo={goDigest} onCopy={copyDigest} /> : null }), [clock, conversation?.id, conversation?.agent, digest, goDigest, copyDigest]);
	/** Whether the 要点 at the start is scrolled past (out of sight above): its chip by the title then. */
	const lookPast = () => {
		const card = scroller?.querySelector('.ai-items-start .ai-digest');
		setPastDigest(Boolean(scroller && card && card.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top + 8));
	};
	useEffect(() => {
		const frame = requestAnimationFrame(lookPast);
		return () => cancelAnimationFrame(frame);
	}, [scroller, digest.digest, conversation?.id, rows.length]);

	/*
	 * Only the rows near the screen are on the page (react-virtuoso, as LobeChat's and Zed's conversations): a long
	 * conversation is thousands of elements of words, formulas and code, laid out again whole at each step of the
	 * right panel's edge dragged (0.1–0.5 s a step), and as each word came. At the end as words come (and as what
	 * is drawn after them grows), unless scrolled up; another conversation, a list of its own, at its end.
	 */
	const list = items.length > 0 ? (
		<Virtuoso
			key={conversation?.id ?? ''}
			ref={virtuoso}
			className="ai-transcript"
			role="log"
			aria-live="polite"
			data={rows}
			computeItemKey={ROW_KEY}
			// Where it was read: react-virtuoso puts it there (hidden till then, some frames). At its end: drawn from its
			// start, then taken to its end at the next frame (stickToEnd, below), grey lines over it meanwhile: react-virtuoso's
			// own way there (initialTopMostItemIndex at LAST) waits 4 frames after its first row is measured, and shows it
			// once all is settled: 0.2 s or so after the words were here.
			initialTopMostItemIndex={openIndex >= 0 ? opening : undefined}
			scrollerRef={takeScroller}
			followOutput={false}
			atBottomThreshold={NEAR_END}
			itemSize={measureRow}
			increaseViewportBy={ready ? BEYOND_SCREEN : FIRST_SCREEN}
			defaultItemHeight={rowGuess}
			itemsRendered={firstDrawn}
			components={ROW_PARTS}
			context={listContext}
			itemContent={(_, row) =>
				'reply' in row ? (
					<ReplyView reply={row.reply} pictures={row.reply.head ? turnPictures(items, row.reply.head.id) : NO_PICTURES} onToggle={(open) => setTurnsOpen((now) => new Map(now).set((row.reply.head ?? row.reply.of)!.id, open))} />
				) : 'switched' in row ? (
					<SwitchRow line={row.switched} />
				) : 'also' in row ? (
					row.also.part === 'tabs' ? <AlsoTabs turn={row.also.id} tab={alsoTabs.get(row.also.id) ?? 'main'} onTab={chooseTab} /> : <AlsoFoot turn={row.also.id} />
				) : (
					<>
						<Item {...itemProps(row.item, state.items, asidesBy, ended, times)} {...(row.changes ? { changes: row.changes } : {})} />
						{row.attachments && (
							<div className="ai-answer-files" role="group" aria-label={t('本轮产物')}>
								{row.attachments.map((item) => <Attachment key={item.id} item={item} />)}
							</div>
						)}
					</>
				)
			}
			rangeChanged={(range) => {
				topRow.current = range.startIndex;
				if (markOf(range.startIndex) !== here) setMarkedRow(range.startIndex);
			}}
			onScroll={(event) => {
				const node = event.currentTarget as HTMLElement;
				markFade(node);
				keepReadingPlace(node);
				lookPast();
				setQuoting(null);
			}}
		/>
	) : null;

	return (
		<div
			ref={root}
			className="ai-log"
			// How many times the author has spoken: their rows are not all on the page (only those near the screen).
			data-said={said}
			onClick={(event) => {
				pictureClicked(event, setGallery);
				copyClicked(event, actions.copy);
			}}
			onCopy={(event) => copied(event.nativeEvent, root.current)}
			onMouseUp={() => requestAnimationFrame(offerQuote)}
			onKeyUp={(event) => event.shiftKey && offerQuote()}
		>
			{conversation?.forkOrigin && (
				<div className="ai-fork-origin">
					<button type="button" className="ai-digest-link" onClick={actions.openForkOrigin}>{t('查看另开对话的原消息')}</button>
				</div>
			)}
			{/* 并排比较 (TeamCompare.tsx): over the conversation, the input left free. */}
			{state.comparing && <TeamCompare key={state.comparing} turn={state.comparing} />}
			{/* A 子 AI's conversation: where it was delegated from, the way back (to talk to it, say it here). */}
			{conversation?.delegatedFrom && (
				<div className="ai-delegated-from">
					<CornerUpLeft aria-hidden />
					<span className="ai-delegated-from-words">{conversation.delegatedFrom.title ? t('委派自「{title}」', { title: conversation.delegatedFrom.title }) : t('委派自另一个对话')}</span>
					<button type="button" className="ai-digest-link" onClick={actions.openDelegatedFrom}>
						{t('回到原对话')}
					</button>
				</div>
			)}
			{items.length === 0 ? (
				<div className="ai-transcript" role="log" aria-live="polite">
					<div className="ai-empty">
						{state.opening ? (
							// One of before on its way: not a new one's welcome meanwhile.
							<OpeningLines key={state.opening} />
						) : (
							/* A greeting, the ways to connect an AI or what to ask (Welcome.tsx, after codeg's). */
							<Welcome agent={state.agent} agents={state.agents} page={state.note?.article.slug ?? ''} ask={actions.ask} choose={actions.chooseAgent} takeUp={actions.takeUpAgent}
								tray={startTray} current={conversation?.id} resume={actions.openConversation} />
						)}
					</div>
				</div>
			) : null}
			{pastDigest && digestHost && digest.digest && createPortal(<DigestChip view={digest} onGo={goDigest} onCopy={copyDigest} />, digestHost)}
			<DelegationPlacesContext value={places}>{list}</DelegationPlacesContext>
			{list && !ready && <OpeningLines over />}
			{/* Away from the end: back to it, over the column's foot (OpenChamber's pill). */}
			{far && <ScrollToBottomButton fresh={fresh} working={conversation?.state === 'running' ? t('正在做') : null} onClick={() => scroller && scrollToEnd(scroller, virtuoso)} />}
			<div className="ai-corner">
				{(asked.said.length > 0 || asked.asides.length > 0 || asked.questions.length > 0) && (
					// Above its button, to its left edge; shut by Esc or a press elsewhere (Radix Popover).
					<Popover open={askedOpen} onOpenChange={setAskedOpen}>
						<PopoverTrigger asChild>
							<button type="button" className={cn('ai-asked-button', askedOpen && 'is-open')} aria-label={t('这段对话里的提问')} title={t('这段对话里的提问')}>
								<MessagesSquare aria-hidden />
							</button>
						</PopoverTrigger>
						<PopoverContent bare className="ai-asked" side="top" align="end" sideOffset={8} collisionPadding={12} aria-label={t('这段对话里的提问')}>
								<AskedList
									lists={asked}
									onGo={(tab, entry) => {
										setAskedOpen(false);
										goTo(entry.index, tab === 'said' ? `.ai-user[data-said="${CSS.escape(entry.id)}"]` : `[data-asked="${CSS.escape(entry.id)}"]`);
									}}
									onAside={(entry, rect) => {
										setAskedOpen(false);
										actions.openAside({ item: entry.aside.item, selected: entry.aside.selected, rect: { top: rect.top, bottom: rect.bottom, left: rect.left }, kept: entry.aside });
									}}
								/>
						</PopoverContent>
					</Popover>
				)}
			</div>
			{marks.length >= RAIL_LEAST && (
				<PromptNavigatorRail
					key={conversation?.id}
					marks={marks}
					at={here}
					items={items}
					onGo={goToItem}
					onCopy={text => actions.copy(text, t('已复制提问'))}
				/>
			)}
			{finding && items.length > 0 && (
				<FindBar
					key={conversation?.id}
					host={{
						root,
						virtuoso,
						items,
						rows,
						topRow: () => topRow.current,
						leaveEnd: () => { leaveEnd(); stick.current?.away(); },
						back: () => stick.current?.back(),
						openTurn: (id) => setTurnsOpen((now) => new Map(now).set(id, true)),
					}}
					onClose={() => setFinding(false)}
				/>
			)}
			{gallery && <PictureViewer gallery={gallery} onClose={() => setGallery(null)} />}
			{/* A formula of an answer pointed at: its copy button. */}
			<FormulaCopy root={root} />
			{quoting &&
				createPortal(
					<div
						className="ai-selection-bar"
						ref={bar}
						style={{ top: Math.max(8, quoting.top - 38), left: quoting.left }}
						// The selection kept as it is clicked.
						onMouseDown={(event) => event.preventDefault()}
					>
						<SelectionCopy root={root} />
						{quoting.item && conversation && <button type="button" className="ai-annotation-button" onClick={() => {
							const selection = document.getSelection();
							if (!selection?.rangeCount) return;
							const range = selection.getRangeAt(0);
							const message = root.current?.querySelector(`.ai-answer[data-item="${CSS.escape(quoting.item!)}"] .ai-message`);
							if (!message?.contains(range.commonAncestorContainer)) return;
							annotate(conversation.id, { kind: 'answer', item: quoting.item!, text: quoting.markdown, passage: answerPassage(message, range) });
							selection.removeAllRanges();
							setQuoting(null);
						}}>{t('批注')}</button>}
						<button
							type="button"
							className="ai-quote-button"
							onClick={() => {
								actions.quote(quoting.markdown);
								document.getSelection()?.removeAllRanges();
								setQuoting(null);
							}}
						>
							<TextQuote aria-hidden />
							{t('引用')}
						</button>
						{quoting.item && conversation && (
							<button
								type="button"
								className="ai-ask-button"
								title={t('在小窗里问它，不进这段对话（AI 知道整段对话）')}
								onClick={() => {
									actions.openAside({ item: quoting.item!, selected: quoting.markdown, rect: { top: quoting.top, bottom: quoting.bottom, left: quoting.start } });
									document.getSelection()?.removeAllRanges();
									setQuoting(null);
								}}
							>
								<MessageCircleQuestion aria-hidden />
								{t('问问')}
							</button>
						)}
					</div>,
					uiLayer() ?? document.body,
				)}
			{state.aside &&
				conversation &&
				createPortal(<Aside key={state.aside.kept?.id ?? `${state.aside.item}-${state.aside.selected}`} conversation={conversation} ask={state.aside} onClose={actions.closeAside} />, uiLayer() ?? document.body)}
		</div>
	);
}
