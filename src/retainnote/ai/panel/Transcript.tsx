import { forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Virtuoso, type ItemProps, type VirtuosoHandle } from 'react-virtuoso';
import { motion } from 'motion/react';
import { SPRING } from '../../ui/motion';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';

import { ArrowDown, Brain, FilePen, ListChecks, MessagesSquare, MessageCircleQuestion, Search, SquareTerminal, TextQuote, Wrench, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { WIDGET_ASK, WIDGET_START, WIDGET_STATE, type WidgetAsk, type WidgetStart, type WidgetTold } from '@blog/kernel/widget-events.ts';
import { cn, uiLayer } from '@retainnote/lib/utils';
import type { AsideRecord, Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { warmInline } from '../../api/conversations';
import { Aside } from './Aside';
import { observePluginBlocks } from '../../plugins';
import { markdownOfSelection, pictureUrl } from '../ai-markdown';
import { Attachment, Item, itemProps, ItemsContext, picturesOf, relativeTo, type ToolItem } from './Items';
import { askedLists, firstLine, type Asked, type AskedLists } from './asked-list';
import { DigestCard } from './DigestCard';
import { Welcome } from './Welcome';
import { showCopied } from './copy-button';
import { exitedOnly } from './tool-words';
import { writeCopied } from '@blog/editor-kit/clipboard/copied.ts';
import { useFollowEnd } from './follow-end';
import { stepGroups } from './step-groups';
import { Shimmer } from './Shimmer';
import { useScrollEdges } from './use-scroll-edges';
import { ToolSteps } from './ToolItems';
import { useStableTitle } from './use-stable-title';
import { doneLabel, goingLabel } from './work-label';
import { laidOut, rowKey, turnOf, turnsEnded, WORK_KINDS, type Row } from './turn-layout';
import { RunningClock, SwitchRow, TurnHeadRow } from './TurnChrome';
import { keepPlace, openAt, placeOf, preserveReadingPosition, topRowOf } from './reading-place';
import { stickToEnd } from './stick-to-end';
import { FindBar } from './FindBar';
import { PictureViewer } from './PictureViewer';
import { galleryOf, PICTURES, type Gallery } from './picture-gallery';
import { copyPayload } from './selection-copy';
import { type PanelActions, type PanelState } from './panel-state';

/**
 * Whether a stretch of work is going on: nothing after it but more of the same stretch (react-virtuoso draws a row a
 * moment with the rows before a step came, and the step is after it then: going all the same, not drawn as stopped for
 * that moment).
 */
function stretchGoing(run: ConversationItem[], conversation: Conversation | null, items: ConversationItem[]): boolean {
	const last = run.at(-1)!;
	return conversation?.state === 'running' && items.slice(items.indexOf(last) + 1).every((item) => WORK_KINDS.has(item.kind) && !(item.kind === 'tool' && item.subagents));
}

/**
 * What a stretch did (改了 index.md · 读了 3 个文件: work-label.ts), or what it is doing now; how many of its steps
 * failed (a command that ran and only exited other than 0 not among them: grep finding nothing is no failure).
 */
function workSummary(run: ConversationItem[], conversation: Conversation | null, items: ConversationItem[]): { text: string; going: boolean; failed: number } {
	const tools = run.filter((item): item is ToolItem => item.kind === 'tool');
	const failed = tools.filter((tool) => tool.status === 'failed' && !exitedOnly(tool)).length;
	const going = stretchGoing(run, conversation, items);
	const relative = (path: string) => relativeTo(conversation, path);
	return { text: going ? goingLabel(run.at(-1)!, relative) : doneLabel(run, relative), going, failed };
}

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
 * with its formulas MathML (selection-copy.ts); a selection not all in its answers copied as the browser copies it.
 */
function copied(event: ClipboardEvent, root: HTMLElement | null): void {
	const selection = document.getSelection();
	if (!root || !selection || selection.isCollapsed || !selection.rangeCount || !event.clipboardData) return;
	const range = selection.getRangeAt(0);
	const answer = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.ai-message');
	const from = answer(range.startContainer);
	const to = answer(range.endContainer);
	if (!from || !to || !root.contains(from) || !root.contains(to)) return;
	const payload = copyPayload(range, root);
	if (!payload) return;
	event.preventDefault();
	event.clipboardData.setData('text/plain', payload.text);
	event.clipboardData.setData('text/html', payload.html);
	// And as the RetainNote's own (clipboard/copied.ts): pasted in an article or the input, its Markdown, blocks and all
	// (a code block's language, a molecule), not the HTML drawn of it.
	writeCopied(event.clipboardData, { from: null, markdown: payload.text });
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

/** A run of tool calls, in a box of its own height; at its end as steps come while it is going. */
function ToolRun({ tools, going }: { tools: ToolItem[]; going: boolean }) {
	const { items } = useContext(ItemsContext)!;
	const box = useRef<HTMLDivElement>(null);
	useFollowEnd(box, going);
	useScrollEdges(box);
	return (
		<div ref={box} className="ai-work-tools" role="group" aria-label={t('{count} 步操作', { count: tools.length })}>
			<ToolSteps tools={tools} render={(item) => <Item {...itemProps(item, items)} />} />
		</div>
	);
}

/**
 * What a stretch of work is shown by, as codeg's rows are by what they did (its kind, for the tests too): in the order
 * its words name what it did (work-label.ts): a change first, then commands, other steps, reading, a plan, thinking.
 */
const WORK_ICONS: Array<[string, LucideIcon, (kinds: Set<string>) => boolean]> = [
	['edit', FilePen, (kinds) => ['edit', 'delete', 'move'].some((kind) => kinds.has(kind))],
	['execute', SquareTerminal, (kinds) => kinds.has('execute')],
	['other', Wrench, (kinds) => [...kinds].some((kind) => !['read', 'search', 'fetch', 'think', 'plan', 'switch_mode'].includes(kind))],
	['read', Search, (kinds) => ['read', 'search', 'fetch'].some((kind) => kinds.has(kind))],
	['plan', ListChecks, (kinds) => kinds.has('plan')],
];
function workIcon(run: ConversationItem[]): [string, LucideIcon] {
	const kinds = new Set(run.flatMap((item) => (item.kind === 'tool' ? [item.toolKind || 'other'] : item.kind === 'plan' ? ['plan'] : [])));
	const found = WORK_ICONS.find(([, , has]) => has(kinds));
	return found ? [found[0], found[1]] : ['think', Brain];
}

/**
 * A stretch's steps, each a row (its icon, a few words, how it went at the end): a thought, a plan, runs of tool calls
 * (each run a box of a height of its own, at its end while it goes on).
 */
function StepList({ run, going }: { run: ConversationItem[]; going: boolean }) {
	const { items } = useContext(ItemsContext)!;
	return (
		<>
			{stepGroups(run).map((group, at, all) =>
				'tools' in group ? (
					<ToolRun key={group.tools[0]!.id} tools={group.tools} going={going && at === all.length - 1} />
				) : (
					<Item key={group.item.id} {...itemProps(group.item, items)} />
				),
			)}
		</>
	);
}

/**
 * A stretch of work of a turn kept (going on, or opened from its row over it): its steps as they are, a row each, as
 * codeg's activity timeline and Vibex's steps show them; no line of its own to open first.
 */
function Steps({ run }: { run: ConversationItem[] }) {
	const { conversation, items } = useContext(ItemsContext)!;
	const going = stretchGoing(run, conversation, items);
	return (
		<div className={cn('ai-steps', going && 'is-going')} role="group" aria-label={t('过程')}>
			<StepList run={run} going={going} />
		</div>
	);
}

/**
 * A stretch of work said before turns were kept (no row over its turn to fold it with), as one quiet row: what it did, the pictures it looked at small; clicked, its steps under it, where
 * it is (as ChatGPT's and Claude's apps, and AI Elements' Tool, open them), not in a dialog over the page. Opened and
 * scrolled down in, its row stays at the top (stuck there, 收起 on it); closed from there, the conversation is left at
 * the row, not wherever what came after it falls.
 */
function WorkRow({ run, open, onToggle }: { run: ConversationItem[]; open: boolean; onToggle(): void }) {
	const { conversation, items } = useContext(ItemsContext)!;
	const summary = workSummary(run, conversation, items);
	const { going, failed } = summary;
	const [kind, Icon] = workIcon(run);
	// Going on, each title a moment at least (tool calls quick one after another: not a flicker of them).
	const text = useStableTitle(summary.text, going);
	const pictures = [...new Set(run.flatMap((item) => (item.kind === 'tool' ? picturesOf(item) : [])))].slice(0, 4);
	const row = useRef<HTMLDivElement>(null);
	/** Bring the row back into view if it was closed while scrolled into it. */
	const closedFromBelow = useRef(false);
	const [stuck, setStuck] = useState(false);
	const scroller = () => row.current?.closest<HTMLElement>('.ai-transcript') ?? null;
	useEffect(() => {
		const list = scroller();
		if (!open || !list) return setStuck(false);
		let frame = 0;
		const check = () => {
			frame = 0;
			const top = list.getBoundingClientRect().top;
			const box = row.current!.getBoundingClientRect();
			setStuck(box.top < top - 1 && box.bottom > top + 40);
		};
		const later = () => {
			frame ||= requestAnimationFrame(check);
		};
		check();
		list.addEventListener('scroll', later, { passive: true });
		return () => {
			list.removeEventListener('scroll', later);
			cancelAnimationFrame(frame);
		};
	}, [open]);
	useLayoutEffect(() => {
		const list = scroller();
		const element = row.current;
		if (open || !closedFromBelow.current || !list || !element) return;
		closedFromBelow.current = false;
		const placeAtTop = () => {
			const offset = element.getBoundingClientRect().top - list.getBoundingClientRect().top;
			list.scrollTop += offset - 8;
		};
		placeAtTop();
		// The virtual list may adjust the row position after measuring its new height.
		const frame = requestAnimationFrame(placeAtTop);
		return () => cancelAnimationFrame(frame);
	}, [open]);
	function toggle(): void {
		const list = scroller();
		if (open && list && row.current) {
			const past = list.getBoundingClientRect().top - row.current.getBoundingClientRect().top;
			// A little of what came before it shown too.
			closedFromBelow.current = past > 0;
		}
		onToggle();
	}
	return (
		<div ref={row} className={cn('ai-work-row', open && 'is-open')}>
			<div className={cn('ai-work-head', stuck && 'is-stuck')}>
				<button type="button" className={cn('ai-work', going && 'is-going')} data-kind={kind} title={open ? t('收起过程') : t('展开过程')} aria-expanded={open} onClick={toggle}>
					<span className="ai-work-icon">{!going && <Icon aria-hidden />}</span>
					<Shimmer className="ai-work-text" text={text} active={going} />
					{failed > 0 && <span className="ai-work-failed">{t('{count} 步失败', { count: failed })}</span>}
					{!open &&
						pictures.map((path) => (
							<img key={path} className="ai-work-picture" src={pictureUrl(path)} alt="" />
						))}
					<span className="ai-work-more">›</span>
					{stuck && <span className="ai-work-fold">{t('收起')}</span>}
				</button>
			</div>
			{open && (
				<div className="ai-work-body ai-steps" role="group" aria-label={t('过程')}>
					<StepList run={run} going={going} />
				</div>
			)}
		</div>
	);
}

/** Within this of its end, the conversation is at its end (kept there as it grows). */
const NEAR_END = 40;
/** How long ↓ goes on putting the conversation at its end at most (ms; scrollToEnd). */
const TO_END_FOR = 3000;
/** Where a conversation is opened, unless where it was read is kept: its end (the same each time: a new one, react-virtuoso puts it there again). */
const AT_END = { index: 'LAST', align: 'end' } as const;
/** A conversation opened again: how many frames the row it was read at is waited for (not on the page by then, let be). */
const SETTLE_WAIT = 120;
/*
 * What react-virtuoso is given, the same at each render (the conversation is drawn again as it is scrolled, as each word
 * comes, as its scroller is taken): given anew as it opened a long conversation, its rows were drawn 200 ms later.
 */
const ROW_KEY = (_: number, row: Row) => rowKey(row);
const FOLLOW = (atBottom: boolean) => (atBottom ? ('auto' as const) : false);
/** Each row by its height to the fraction (react-virtuoso rounds it: over a long conversation the rows above the screen, stood for by their rounded heights, put its end a few pixels short). */
const ROW_HEIGHT = (element: HTMLElement) => element.getBoundingClientRect().height;
const BEYOND_SCREEN = { top: 800, bottom: 800 };

/**
 * ↓: the conversation scrolled to its end, and put right once that has stopped short of it (react-virtuoso may draw its
 * rows anew at once on the way: with rows of a few heights, a long conversation was left short of its end, ↓ showing);
 * not once the reader scrolls or clicks in it, nor after a while.
 */
function scrollToEnd(scroller: HTMLElement, list: React.RefObject<VirtuosoHandle | null>): void {
	const began = performance.now();
	let frame = 0;
	let settled = 0;
	let before = -1;
	list.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'smooth' });
	const step = () => {
		const moving = scroller.scrollTop !== before;
		before = scroller.scrollTop;
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 1) {
			settled = 0;
			if (!moving) list.current?.scrollToIndex({ index: 'LAST', align: 'end' });
		} else settled += 1;
		if (performance.now() - began < TO_END_FOR && settled < 30) frame = requestAnimationFrame(step);
		else stop();
	};
	const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
	function stop(): void {
		cancelAnimationFrame(frame);
		for (const name of events) scroller.removeEventListener(name, stop);
	}
	for (const name of events) scroller.addEventListener(name, stop, { passive: true });
	frame = requestAnimationFrame(step);
}

/** The conversation's rows, as react-virtuoso lays them out (its list and each row, our classes; the space above them). */
const RowList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function RowList(props, ref) {
	return <div {...props} ref={ref} className="ai-items" />;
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
		<motion.div {...props} className="ai-row" initial={fresh ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0, transition: SPRING }}>
			{children}
		</motion.div>
	);
}

const ROW_PARTS = {
	List: RowList,
	Item: RowItem,
	Header: () => <div className="ai-items-start" />,
	// While a turn goes on, how long so far; its place kept after (TurnChrome.tsx).
	Footer: ({ context }: { context?: { since: number | null } }) => <RunningClock since={context?.since ?? null} />,
};

/** The rail is shown from so many things said on. */
const RAIL_LEAST = 3;
/** Its marks a fixed way apart (DeepSeek Harness's turn rail); more than fit, the rail scrolls in itself. */
const RAIL_PITCH = 10;
/** Room above its first mark and below its last. */
const RAIL_INSET = 6;
/** The fade at an end it can scroll toward. */
const RAIL_FADE = 24;

type RailMark = { index: number; id: string; text: string };

/**
 * A long conversation's rail (SiYuan's; spaced and scrolled as DeepSeek Harness's, MIT, THIRD_PARTY_NOTICES.md): a
 * mark for each thing the author said, down its side in order, each 10px from the next, the rail scrolling in itself
 * (faded at the ends it can scroll to) when they do not fit, the one marked as where one is kept in sight; the text it
 * is, as the pointer rests on one (or focus); clicked, the conversation there.
 */
function SaidRail({ marks, at, onGo }: { marks: RailMark[]; at: string; onGo: (mark: RailMark) => void }) {
	const rail = useRef<HTMLElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const [fade, setFade] = useState({ top: false, bottom: false });
	const [tip, setTip] = useState<{ text: string; top: number } | null>(null);
	const edges = () => {
		const node = scroller.current;
		if (!node) return;
		const top = node.scrollTop > 1;
		const bottom = node.scrollTop + node.clientHeight < node.scrollHeight - 1;
		setFade((now) => (now.top === top && now.bottom === bottom ? now : { top, bottom }));
	};
	useEffect(() => {
		const node = scroller.current;
		if (!node) return;
		const observer = new ResizeObserver(edges);
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	// The mark of where one is, in sight (clear of the fades).
	const here = marks.findIndex((mark) => mark.id === at);
	useLayoutEffect(() => {
		const node = scroller.current;
		if (!node || here < 0) return;
		const top = RAIL_INSET + here * RAIL_PITCH;
		if (top < node.scrollTop + RAIL_FADE) node.scrollTop = top - RAIL_FADE;
		else if (top + RAIL_PITCH > node.scrollTop + node.clientHeight - RAIL_FADE) node.scrollTop = top + RAIL_PITCH - node.clientHeight + RAIL_FADE;
		edges();
	}, [here, marks.length]);
	const show = (button: HTMLElement, text: string) => {
		const box = rail.current?.getBoundingClientRect();
		const mark = button.getBoundingClientRect();
		if (box) setTip({ text, top: mark.top + mark.height / 2 - box.top });
	};
	const go = useRef(onGo);
	go.current = onGo;
	// Made once for the marks there are (hundreds in a long conversation), not again as where one is changes with each
	// scroll (nor as a tip shows): where one is marked on them as it changes (below).
	const buttons = useMemo(
		() =>
			marks.map((mark, place) => {
				const line = mark.text.trim().split('\n')[0] ?? '';
				const shown = [...line].length > 40 ? `${[...line].slice(0, 40).join('')}…` : line;
				return (
					<button
						key={mark.id}
						type="button"
						className="ai-rail-mark"
						style={{ top: RAIL_INSET + place * RAIL_PITCH }}
						aria-label={shown}
						data-mark={mark.id}
						data-text={shown}
						onPointerEnter={(event) => show(event.currentTarget, shown)}
						onPointerLeave={() => setTip(null)}
						onFocus={(event) => show(event.currentTarget, shown)}
						onBlur={() => setTip(null)}
						onClick={() => go.current(mark)}
					/>
				);
			}),
		[marks],
	);
	useLayoutEffect(() => {
		for (const button of scroller.current?.querySelectorAll<HTMLElement>('.ai-rail-mark') ?? []) {
			const current = button.dataset.mark === at;
			button.classList.toggle('is-here', current);
			if (current) button.setAttribute('aria-current', 'true');
			else button.removeAttribute('aria-current');
		}
	}, [at, buttons]);
	return (
		<nav ref={rail} className="ai-rail" aria-label={t('跳到说过的话')}>
			<div ref={scroller} className={cn('ai-rail-scroll', fade.top && 'is-fade-top', fade.bottom && 'is-fade-bottom')} onScroll={() => {
				edges();
				// The marks moved (scrolled, or by itself to keep where one is in sight as the conversation settles): the
				// words of the one the pointer (or focus) is on now, where it is now; none, none. The browser tells of
				// entering that mark before the scroll, so clearing the tip here took away the one just shown.
				const on = scroller.current?.querySelector<HTMLElement>('.ai-rail-mark:hover, .ai-rail-mark:focus-visible');
				if (on) show(on, on.dataset.text ?? '');
				else setTip(null);
			}}>
				<div className="ai-rail-marks" style={{ height: marks.length * RAIL_PITCH + RAIL_INSET * 2 }}>
					{buttons}
				</div>
			</div>
			{/* Out of the scrolling part, so that it is not cut off by it. */}
			{tip && (
				<span className="ai-rail-tip" style={{ top: tip.top }} aria-hidden>
					{tip.text}
				</span>
			)}
		</nav>
	);
}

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

/** How long a conversation being opened shows nothing before it says so: most come sooner, and a word flashing is a flash. */
const OPENING_SAID_AFTER = 400;

/**
 * A conversation of before being opened, its words on their way (`opening`): not the welcome of one nothing was said
 * in (it flashed at each switch, 0.2–0.5 s), nor the one before (another conversation under this one's title, its
 * buttons acting on this one): nothing, and 正在打开对话… once it takes long, small and grey.
 */
function Opening() {
	const [long, setLong] = useState(false);
	useEffect(() => {
		const timer = window.setTimeout(() => setLong(true), OPENING_SAID_AFTER);
		return () => window.clearTimeout(timer);
	}, []);
	return (
		<div className="ai-opening" aria-busy="true" style={{ alignSelf: 'center', color: 'rgb(var(--gray))', fontSize: 13 }}>
			{long && <Shimmer text={t('正在打开对话…')} active />}
		</div>
	);
}

/**
 * What was said in the AI panel's conversation (AiPanel.tsx): its items in a virtual list (each drawn by Items.tsx), a
 * stretch of work folded into a row, the rail of what the author asked, the list of questions, pictures shown large.
 */
export function Transcript({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, items } = state;
	/** What holds the conversation (its rows come and go as they are scrolled to; this stays): clicks, selections, blocks. */
	const root = useRef<HTMLDivElement>(null);
	const virtuoso = useRef<VirtuosoHandle>(null);
	/** Away from the end by more than a screen: ↓ to it; `fresh`, something came meanwhile. */
	const [far, setFar] = useState<{ at: number } | null>(null);
	const fresh = far !== null && items.length > far.at;
	/** The stretches of work opened (by their first step). */
	const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
	/** Finished turns the author folded or opened (by what began each); the others: done ones folded, the rest open. */
	const [turnsOpen, setTurnsOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
	const [gallery, setGallery] = useState<Gallery | null>(null);
	/** ⌘F's bar open (FindBar.tsx). */
	const [finding, setFinding] = useState(false);
	/**
	 * Something of what the AI said selected: buttons over it, to quote it in what is said next, or to ask of it beside
	 * the conversation (the card of asking aside: item, the answer it is in, when it is all in one).
	 */
	const [quoting, setQuoting] = useState<{ top: number; left: number; bottom: number; start: number; markdown: string; item: string | null } | null>(null);
	const rows = useMemo(() => laidOut(items, (id, otherwise) => turnsOpen.get(id) ?? otherwise), [items, turnsOpen]);
	const knownRows = useRef<{ id: string | undefined; keys: Set<string> } | null>(null);
	useMemo(() => noteArrivals(knownRows, conversation?.id, rows), [rows, conversation?.id]);
	/** The answers that end turns: who answered, how long, what it used, under each. */
	const ended = useMemo(() => turnsEnded(items), [items]);
	/** While a turn goes on: when it began (the clock at the end). */
	const since = conversation?.state === 'running' ? (items.findLast((item): item is Extract<ConversationItem, { kind: 'user' }> => item.kind === 'user' && !item.steer)?.turn ?? null) : null;
	const clock = useMemo(() => ({ since: since && !since.endedAt ? since.startedAt : null }), [since]);
	/** 问问 kept, by the answer each was asked of (the same lists while none changes: its rows not drawn again). */
	const asidesBy = useMemo(() => {
		const by = new Map<string, AsideRecord[]>();
		for (const aside of state.asides) by.set(aside.item, [...(by.get(aside.item) ?? []), aside]);
		return by;
	}, [state.asides]);
	const said = useMemo(() => items.filter((item) => item.kind === 'user').length, [items]);
	/** What the author said, each by the row it is: the rail's marks (RAIL_LEAST of them or more). */
	const marks = useMemo(
		() => rows.flatMap((row, index) => ('item' in row && row.item.kind === 'user' && !row.item.steer ? [{ index, id: row.item.id, text: row.item.text }] : [])),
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
	/** Kept at its end while it is read there (stick-to-end.ts; made below, once its list is). */
	const sticking = useRef<ReturnType<typeof stickToEnd> | null>(null);
	const takeScroller = useCallback((node: HTMLElement | Window | null) => setScroller(node instanceof HTMLElement ? node : null), []);
	// Read once, as the list is made for a conversation (its key; once its items are there): not again as it grows.
	// The place it was left at, looked for in its rows as they come (the first drawn after another is opened may still be
	// the other's); not found within a few seconds, at its end as before.
	const placing = useRef<{ id: string; place: ReturnType<typeof placeOf>; since: number; done: boolean } | null>(null);
	const restoring = useRef(false);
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
		sticking.current?.leave();
		virtuoso.current?.scrollToIndex({ index: openIndex, align: 'start' });
		let frame = 0;
		// Put right in each of a few frames with the row on the page. The first ones may not have it yet, the list still
		// measuring: those counted apart, in frames, not time (a busy computer's frame can take a second or more: given
		// up after so long, the row came after and the conversation was left at its start).
		let tries = 0;
		let waited = 0;
		const finish = () => {
			cancelAnimationFrame(frame);
			scroller.removeEventListener('wheel', finish);
			scroller.removeEventListener('touchmove', finish);
			at.done = true;
			restoring.current = false;
		};
		const settle = () => {
			const element = scroller.querySelector<HTMLElement>(`[data-index="${openIndex}"]`);
			if (element) {
				const into = scroller.getBoundingClientRect().top - element.getBoundingClientRect().top;
				if (Math.abs(into - offsetInto) > 1) scroller.scrollTop += offsetInto - into;
				tries += 1;
			} else {
				virtuoso.current?.scrollToIndex({ index: openIndex, align: 'start' });
				waited += 1;
			}
			if (tries < 8 && waited < SETTLE_WAIT) frame = requestAnimationFrame(settle);
			else finish();
		};
		// Scrolled by the reader meanwhile: where they go.
		scroller.addEventListener('wheel', finish, { passive: true });
		scroller.addEventListener('touchmove', finish, { passive: true });
		frame = requestAnimationFrame(settle);
		return () => {
			cancelAnimationFrame(frame);
			scroller.removeEventListener('wheel', finish);
			scroller.removeEventListener('touchmove', finish);
			restoring.current = false;
		};
	}, [scroller, openIndex, conversation?.id]);
	// Kept at its end while it is read there (stick-to-end.ts): from the start when opened at its end, not when put back
	// where it was read (once there, the place let go, it is not then taken to its end).
	const opensAt = useRef(openIndex);
	opensAt.current = openIndex;
	const rowCount = useRef(rows.length);
	rowCount.current = rows.length;
	useLayoutEffect(() => {
		const content = scroller?.querySelector<HTMLElement>('.ai-items') ?? (scroller?.firstElementChild as HTMLElement | null | undefined);
		if (!scroller || !content) return;
		const stick = stickToEnd(scroller, content, { atEnd: opensAt.current < 0, settle: rowCount.current > 2 }, () => virtuoso.current?.scrollToIndex({ index: 'LAST', align: 'end' }), NEAR_END);
		sticking.current = stick;
		return () => {
			stick.stop();
			sticking.current = null;
		};
	}, [scroller, conversation?.id]);
	const placeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	function keepReadingPlace(node: HTMLElement): void {
		if (placeTimer.current) clearTimeout(placeTimer.current);
		const id = conversation?.id;
		// Not while it is being put back where it was (nor before: the place would be lost).
		if (!id || restoring.current || (placing.current?.id === id && !placing.current.done)) return;
		placeTimer.current = setTimeout(() => {
			const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight <= NEAR_END;
			const top = atEnd ? null : topRowOf(node);
			const row = top ? rows[top.index] : undefined;
			keepPlace(id, row && top ? { row: rowKey(row), offset: top.offset, count: items.length } : null);
		}, 250);
	}
	useEffect(() => (scroller ? preserveReadingPosition(scroller, () => !restoring.current && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > NEAR_END) : undefined), [scroller]);

	const stopFlash = useRef<(() => void) | null>(null);
	useLayoutEffect(() => () => stopFlash.current?.(), [conversation?.id]);

	/** Scroll to the row and highlight it even if the virtual list remounts it while measuring. */
	function goTo(index: number, selector: string, behavior: 'auto' | 'smooth' = 'smooth'): void {
		const log = root.current;
		if (!log) return;
		stopFlash.current?.();
		for (const before of log.querySelectorAll('.is-flashed')) before.classList.remove('is-flashed');
		sticking.current?.leave();
		virtuoso.current?.scrollToIndex({ index, align: 'start', behavior });
		const flash = () => {
			const target = log.querySelector(selector);
			if (target && !target.classList.contains('is-flashed')) target.classList.add('is-flashed');
		};
		const observer = new MutationObserver(flash);
		const start = setTimeout(() => {
			observer.observe(log, { childList: true, subtree: true, attributeFilter: ['class'] });
			flash();
		}, 400);
		const stop = setTimeout(() => stopFlash.current?.(), 2400);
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
		const index = rows.findIndex((row) => ('item' in row ? row.item.id === id || row.attachments?.some((file) => file.id === id) : 'work' in row && row.work.some((item) => item.id === id)));
		if (index < 0) {
			// Of a turn folded: the turn opened, then gone to (once it is laid out again, below).
			const turn = turnOf(items, id);
			if (turn && turnsOpen.get(turn) !== true) {
				goingTo.current = id;
				setTurnsOpen((now) => new Map(now).set(turn, true));
			}
			return;
		}
		const row = rows[index]!;
		const item = 'item' in row && row.item.id === id ? row.item : null;
		goTo(index, item?.kind === 'user' ? `.ai-user[data-said="${CSS.escape(id)}"]` : item?.kind === 'message' ? `.ai-answer[data-item="${CSS.escape(id)}"]` : `.ai-row[data-index="${index}"] > *`);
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
	useEffect(() => {
		const changed = () => {
			const selection = document.getSelection();
			if (!selection || selection.isCollapsed) setQuoting(null);
		};
		document.addEventListener('selectionchange', changed);
		return () => document.removeEventListener('selectionchange', changed);
	}, []);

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
		setOpened(new Set());
		setTurnsOpen(new Map());
		setFinding(false);
	}, [conversation?.id]);

	/** A stretch opened or closed. */
	function toggle(id: string): void {
		setOpened((now) => {
			const next = new Set(now);
			if (now.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}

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
			{items.length === 0 ? (
				<div className="ai-transcript" role="log" aria-live="polite">
					<div className="ai-empty">
						{state.opening ? (
							// One of before on its way: not a new one's welcome meanwhile.
							<Opening key={state.opening} />
						) : (
							/* A greeting, the ways to connect an AI or what to ask (Welcome.tsx, after codeg's). */
							<Welcome agent={state.agent} agents={state.agents} page={state.note?.article.slug ?? ''} ask={actions.ask} choose={actions.chooseAgent} takeUp={actions.takeUpAgent} />
						)}
					</div>
				</div>
			) : (
				conversation && <DigestCard conversation={conversation} items={items} onGo={goToItem} onCopy={(markdown) => void actions.copy(markdown, t('已复制要点'))} />
			)}
			{items.length > 0 && (
				/*
				 * Only the rows near the screen are on the page (react-virtuoso, as LobeChat's and Zed's conversations): a long
				 * conversation is thousands of elements of words, formulas and code, laid out again whole at each step of the
				 * right panel's edge dragged (0.1–0.5 s a step), and as each word came. At the end as words come (and as what
				 * is drawn after them grows), unless scrolled up; another conversation, a list of its own, at its end.
				 */
				<Virtuoso
					key={conversation?.id ?? ''}
					ref={virtuoso}
					className="ai-transcript"
					role="log"
					aria-live="polite"
					data={rows}
					computeItemKey={ROW_KEY}
					initialTopMostItemIndex={opening}
					scrollerRef={takeScroller}
					followOutput={FOLLOW}
					atBottomThreshold={NEAR_END}
					itemSize={ROW_HEIGHT}
					increaseViewportBy={BEYOND_SCREEN}
					components={ROW_PARTS}
					context={clock}
					itemContent={(_, row) =>
						'work' in row ? (
							row.loose ? <WorkRow run={row.work} open={opened.has(row.work[0]!.id)} onToggle={() => toggle(row.work[0]!.id)} /> : <Steps run={row.work} />
						) : 'head' in row ? (
							<TurnHeadRow head={row.head} pictures={turnPictures(items, row.head.id)} onToggle={() => setTurnsOpen((now) => new Map(now).set(row.head.id, !row.head.open))} />
						) : 'switched' in row ? (
							<SwitchRow line={row.switched} />
						) : (
							<>
								<Item {...itemProps(row.item, state.items, asidesBy, ended)} />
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
						keepReadingPlace(node);
						if (node.scrollHeight - node.scrollTop - node.clientHeight > node.clientHeight) setFar((now) => now ?? { at: items.length });
						else setFar(null);
						setQuoting(null);
					}}
				/>
			)}
			<div className="ai-corner">
				{far && (
					<button
						type="button"
						className={cn('ai-latest', fresh && 'is-fresh')}
						aria-label={fresh ? t('回到最新（有新内容）') : t('回到最新')}
						title={fresh ? t('回到最新（有新内容）') : t('回到最新')}
						onClick={() => scroller && scrollToEnd(scroller, virtuoso)}
					>
						<ArrowDown aria-hidden />
					</button>
				)}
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
				<SaidRail
					marks={marks}
					at={here}
					onGo={(mark) => goTo(mark.index, `.ai-user[data-said="${CSS.escape(mark.id)}"]`)}
				/>
			)}
			{finding && items.length > 0 && (
				<FindBar
					host={{
						root,
						virtuoso,
						items,
						rows,
						topRow: () => topRow.current,
						leaveEnd: () => sticking.current?.leave(),
						workOpen: (id) => opened.has(id) || rows.some((row) => 'work' in row && row.work[0]!.id === id && !row.loose),
						openWork: (id) => setOpened((now) => new Set(now).add(id)),
						openTurn: (id) => setTurnsOpen((now) => new Map(now).set(id, true)),
					}}
					onClose={() => setFinding(false)}
				/>
			)}
			{gallery && <PictureViewer gallery={gallery} onClose={() => setGallery(null)} />}
			{quoting &&
				createPortal(
					<div
						className="ai-selection-bar"
						style={{ top: Math.max(8, quoting.top - 38), left: quoting.left }}
						// The selection kept as it is clicked.
						onMouseDown={(event) => event.preventDefault()}
					>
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
