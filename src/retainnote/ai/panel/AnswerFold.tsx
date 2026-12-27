import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type SetStateAction } from 'react';

import { AlignJustify, AlignLeft, Check, ChevronDown, List, ListCollapse, Minus, Sparkles, TextQuote, type IconType } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cutAnswer, FOLD_LEVELS, FOLDED_MARK, render, ruleLadder, worthFolding, type Folded, type FoldLevel } from '@blog/answer-text/fold.ts';
import { hashText, modelLadder } from '@blog/answer-text/fold-model.ts';
import { drawsLanguage } from '../../plugins';
import { askModelFold, levelHint, levelName, moveAnswer, onMorph, pointAt, setFoldLevel, toggleOpenPart, useAnswerLevel, useFoldLevel, useModelFold, useNoModel, useOpenParts } from './answer-fold-state';
import { useItems } from './item-base';
import { AnswerBody } from './AnswerView';
import { LEAVE_END } from './stick-to-end';
import { EASE_CSS } from '../../ui/motion-tokens';
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '../../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md; its reader's ways, textfold/web/reader.js, reader.css):
 * an answer of the AI panel read at a level of its own, folded by the rules on its own sentences (@blog/answer-text/fold.ts) or,
 * asked (AI 折得更准) or asked before, by the cheap model (@blog/answer-text/fold-model.ts); drawn as any answer is (Streamdown:
 * formulas, code, tables as ever).
 *
 * As TextFold's reader: a part of it clicked (a paragraph, an item, a block's line) opens in place, as written, and
 * closes clicked again; a heading clicked, its section (`toggleUnit`). Under it, its own bar of the five levels, a
 * segmented control whose raised thumb sits under its level and follows a drag or a gesture (`zoombar`, `.zthumb`).
 * ⌘ (Ctrl) + the wheel over it, or a pinch, moves it through the levels as one continuous position, the part under the
 * pointer kept where it is, and lets it come to rest at the nearer level (its zoom: `zoomBy`, `release`). A change
 * moves its parts: each part still there slides from where it was to its new place, a new one fades in, one gone fades
 * out where it was, and the answer's height follows (its FLIP, by blocks rather than by words).
 *
 * An answer still being written is not folded (it would jump about), nor a short one (worthFolding). What is copied of
 * it (its copy button), put in the page, and what a block's handle drags or copies, is as written, never the fold's.
 */

/** What a click on is its own, not a part's to open: links, buttons, formulas, files, code and tables shown whole. */
const NOT_A_PART = 'a, button, input, textarea, select, summary, [role="link"], [role="button"], [data-file-path], .ai-file-ref, .ai-page-link, .ai-cite, .ai-cites, .ai-math, .ai-math-display, .ai-code, .ai-table, .ai-preview, .ai-block-handle, .ai-block-anchor';
/** How long a change moves (ms): this fold's own pace (the reader's), its curve motion-tokens' EASE_CSS. */
const MOVE = 260;
/** A gesture's position at rest after this long without input (reader.js: its 160 ms). */
const REST = 160;
/** How far the wheel goes for a level (reader.js zoomBy: d / 240). */
const PER_LEVEL = 240;

const reduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const clampLevel = (n: number) => Math.max(1, Math.min(5, n));

/** The box the conversation scrolls in. */
const scrollerOf = (element: Element): HTMLElement | null => element.closest<HTMLElement>('[data-virtuoso-scroller], .ai-transcript');

/**
 * `anchor` (a part by its key, or an element) kept at its place on the screen for a moment: the conversation scrolled
 * each frame by however far it is off (at once, not smoothly). Not once the reader scrolls or presses in it meanwhile:
 * they were taken back to it, a menu just opened there out of sight with its block.
 */
function hold(box: HTMLElement, anchor: { element: Element | null; key: string | null; top: number }): void {
	const scroller = scrollerOf(box);
	if (!scroller) return;
	// Read here: the conversation not taken to its end as the answer grows or shrinks.
	scroller.dispatchEvent(new Event(LEAVE_END));
	const find = () => (anchor.key ? box.querySelector(`[data-fold-key="${CSS.escape(anchor.key)}"]`) : anchor.element?.isConnected ? anchor.element : null);
	const until = performance.now() + MOVE + 240;
	// (⌘ or Ctrl + the wheel: the gesture through the levels, held as it goes.)
	const taken = new AbortController();
	const wheel = (event: WheelEvent) => {
		if (!event.ctrlKey && !event.metaKey) taken.abort();
	};
	scroller.addEventListener('wheel', wheel, { passive: true, signal: taken.signal });
	scroller.addEventListener('pointerdown', () => taken.abort(), { passive: true, signal: taken.signal });
	const step = () => {
		if (taken.signal.aborted) return;
		const element = find();
		if (!element) return taken.abort();
		const off = element.getBoundingClientRect().top - anchor.top;
		if (Math.abs(off) > 0.5) scroller.scrollTo({ top: scroller.scrollTop + off, behavior: 'instant' });
		if (performance.now() < until) requestAnimationFrame(step);
		else taken.abort();
	};
	step();
}

type Before = { rects: Map<string, DOMRect>; ghosts: Map<string, HTMLElement>; height: number; anchor: { element: Element | null; key: string | null; top: number } | null };

/**
 * An answer's fold, as its body (FoldedAnswer) and the row under it (FoldPicker) both read it: its level, the parts
 * opened, the fold drawn (null: not folded at all: written still, short, or `off`, a note on a turn's timeline); whether
 * a model wrote it, asking one; a gesture's position between the levels while it goes on.
 */
export type AnswerFold = {
	id: string;
	level: FoldLevel;
	folded: Folded | null;
	byModel: boolean;
	model: ReturnType<typeof useModelFold>;
	noModel: ReturnType<typeof useNoModel>;
	conversation: string | null;
	position: number | null;
	setPosition: Dispatch<SetStateAction<number | null>>;
};

export function useAnswerFold(id: string, text: string, live: boolean, off = false): AnswerFold {
	const { conversation } = useItems();
	const level = useAnswerLevel(id);
	const open = useOpenParts(id);
	const noModel = useNoModel();
	const cut = useMemo(() => (live || off ? null : cutAnswer(text, { picture: drawsLanguage })), [live, off, text]);
	const rule = useMemo(() => (cut ? ruleLadder(cut) : null), [cut]);
	// Worth folding at all: long enough, and its 简述 hides enough of it.
	const worthy = useMemo(() => Boolean(cut && rule && worthFolding(text, render(cut, rule, 3).text)), [cut, rule, text]);
	const model = useModelFold(conversation?.id, id, worthy && level > 1);
	const hash = useMemo(() => (model.fold ? hashText(text) : ''), [model.fold, text]);
	const byModel = Boolean(cut && model.fold && model.fold.hash === hash);
	// What it cut short marked so (FOLDED_MARK), drawn as a chip (ai-streamdown.tsx), not as a … read as the AI trailing off.
	const folded = useMemo(() => (cut && rule && worthy ? render(cut, byModel ? modelLadder(cut, model.fold!) : rule, level, open, { marker: FOLDED_MARK }) : null), [cut, rule, worthy, byModel, model.fold, level, open]);
	const [position, setPosition] = useState<number | null>(null);
	return { id, level, folded, byModel, model, noModel, conversation: conversation?.id ?? null, position, setPosition };
}

/** An answer read at its level (its fold: useAnswerFold); `shown`, as written (so far). */
export function FoldedAnswer({ fold, text, shown, live }: { fold: AnswerFold; text: string; shown: string; live: boolean }) {
	const { id, level, folded, setPosition } = fold;
	const worthy = folded !== null;
	const drawn = folded ? folded.text : shown;
	const holder = useRef<HTMLDivElement>(null);

	// ——— Moving its parts (FLIP): where they were, measured just before a change; they slide from there. ———
	const before = useRef<Before | null>(null);
	const measure = (anchor?: Element | null) => {
		const box = holder.current;
		if (!box || reduced()) return;
		const rects = new Map<string, DOMRect>();
		const ghosts = new Map<string, HTMLElement>();
		const screen = window.innerHeight;
		for (const part of box.querySelectorAll<HTMLElement>('[data-fold-key]')) {
			const key = part.dataset.foldKey!;
			const rect = part.getBoundingClientRect();
			rects.set(key, rect);
			// Only those on the screen have a ghost to fade out (in a long answer, the rest is not seen go).
			if (rect.bottom > 0 && rect.top < screen) ghosts.set(key, part.cloneNode(true) as HTMLElement);
		}
		const part = anchor?.closest<HTMLElement>('[data-fold-key]');
		before.current = { rects, ghosts, height: box.getBoundingClientRect().height, anchor: anchor ? { element: anchor, key: part && box.contains(part) ? part.dataset.foldKey! : null, top: anchor.getBoundingClientRect().top } : null };
	};
	useEffect(() => onMorph(id, measure), [id]);

	// After each change drawn: the parts opened marked; those measured before moved from where they were.
	useLayoutEffect(() => {
		const box = holder.current;
		if (!box) return;
		const opened = new Set(folded?.originals?.filter((each) => each.open).map((each) => each.key));
		for (const part of box.querySelectorAll<HTMLElement>('[data-fold-key]')) part.toggleAttribute('data-fold-open', opened.has(part.dataset.foldKey!));
		const was = before.current;
		before.current = null;
		if (!was || live) return;
		// The part held (under the pointer, clicked) or the bar: where it was on the screen, kept there while the change
		// settles (the list measures the answer again and moves itself a while after: reader.js settle, again and again).
		if (was.anchor) hold(box, was.anchor);
		const height = box.getBoundingClientRect().height;
		const here = new Set<string>();
		for (const part of box.querySelectorAll<HTMLElement>('[data-fold-key]')) {
			const key = part.dataset.foldKey!;
			here.add(key);
			const old = was.rects.get(key);
			const now = part.getBoundingClientRect();
			if (now.bottom < -200 || now.top > window.innerHeight + 200) continue;
			if (!old) {
				part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE, easing: EASE_CSS });
				continue;
			}
			const dy = old.top - now.top;
			const grew = Math.abs(old.height - now.height) > 1;
			if (Math.abs(dy) < 0.5 && !grew) continue;
			part.animate(grew ? [{ transform: `translateY(${dy}px)`, opacity: 0.45 }, { transform: 'none', opacity: 1 }] : [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MOVE, easing: EASE_CSS });
		}
		// Those gone: faded out where they were.
		const frame = box.getBoundingClientRect();
		for (const [key, ghost] of was.ghosts) {
			if (here.has(key)) continue;
			const old = was.rects.get(key)!;
			Object.assign(ghost.style, { position: 'absolute', top: `${old.top - frame.top}px`, left: `${old.left - frame.left}px`, width: `${old.width}px`, margin: '0', pointerEvents: 'none' });
			ghost.setAttribute('aria-hidden', 'true');
			ghost.removeAttribute('data-fold-key');
			ghost.classList.add('ai-fold-ghost');
			box.append(ghost);
			ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOVE * 0.7, easing: EASE_CSS }).finished.then(
				() => ghost.remove(),
				() => ghost.remove(),
			);
		}
		// Its height follows (what is under it slides, rather than jumps).
		if (Math.abs(was.height - height) > 1) {
			box.style.overflow = 'hidden';
			const done = () => {
				box.style.overflow = '';
			};
			box.animate([{ height: `${was.height}px` }, { height: `${height}px` }], { duration: MOVE, easing: EASE_CSS }).finished.then(done, done);
		}
	}, [drawn, folded?.originals]);

	// ——— A part clicked: opened in place, or closed (a click that selected words, or on a link, a formula, a file: theirs). ———
	const clickTimer = useRef(0);
	const onClick = (event: ReactMouseEvent<HTMLDivElement>) => {
		window.clearTimeout(clickTimer.current);
		if (!folded || level === 1 || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		// A second click (a word selected by a double click): not a part's.
		if (event.detail > 1) return;
		const target = event.target as Element;
		if (target.closest(NOT_A_PART)) return;
		const part = target.closest<HTMLElement>('[data-fold-key]');
		if (!part || !holder.current?.contains(part)) return;
		const key = part.dataset.foldKey!;
		// After a moment: a double click is a word selected, not this.
		clickTimer.current = window.setTimeout(() => {
			const selection = document.getSelection();
			if (selection && !selection.isCollapsed && holder.current?.contains(selection.anchorNode)) return;
			// The answer in a line: back to 简述 around it (reader.js: a topic clicked opens its paragraph at Key).
			if (key === 'gist' || key === 'topics') moveAnswer(id, 3, part);
			else toggleOpenPart(id, key, part);
		}, 200);
	};
	useEffect(() => () => window.clearTimeout(clickTimer.current), []);

	// ——— ⌘ (Ctrl) + the wheel, a pinch: one continuous position (its picker's thumb follows it), at rest at the nearer level. ———
	const gesture = useRef<{ pos: number; start: number; point: { x: number; y: number }; timer: number } | null>(null);
	const levelNow = useRef(level);
	levelNow.current = level;
	const outer = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const box = outer.current;
		if (!box || !worthy) return;
		const partAt = (point: { x: number; y: number }): Element | null => {
			const under = document.elementFromPoint(point.x, point.y)?.closest('[data-fold-key]');
			if (under && holder.current?.contains(under)) return under;
			let best: Element | null = null;
			let distance = Infinity;
			for (const part of holder.current?.querySelectorAll('[data-fold-key]') ?? []) {
				const rect = part.getBoundingClientRect();
				const away = Math.abs((rect.top + rect.bottom) / 2 - point.y);
				if (away < distance) [best, distance] = [part, away];
			}
			return best;
		};
		/** Where the gesture is: the answer at the level nearest it, the part under the pointer held. */
		const go = (pos: number) => {
			const g = gesture.current!;
			g.pos = clampLevel(pos);
			setPosition(g.pos);
			const near = Math.round(g.pos) as FoldLevel;
			if (near !== levelNow.current) moveAnswer(id, near, partAt(g.point));
			window.clearTimeout(g.timer);
			g.timer = window.setTimeout(() => {
				gesture.current = null;
				setPosition(null);
			}, REST);
		};
		const wheel = (event: WheelEvent) => {
			if (!event.ctrlKey && !event.metaKey) return;
			event.preventDefault();
			const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
			const delta = (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * unit;
			const point = { x: event.clientX, y: event.clientY };
			gesture.current ??= { pos: levelNow.current, start: levelNow.current, point, timer: 0 };
			gesture.current.point = point;
			go(gesture.current.pos + delta / PER_LEVEL);
		};
		// Safari's pinch (reader.js: its gesture events): a scale, from where it began.
		type Gesture = UIEvent & { scale: number; clientX: number; clientY: number };
		const gestureStart = (event: Event) => {
			event.preventDefault();
			const e = event as Gesture;
			gesture.current = { pos: levelNow.current, start: levelNow.current, point: { x: e.clientX, y: e.clientY }, timer: 0 };
		};
		const gestureChange = (event: Event) => {
			event.preventDefault();
			const g = gesture.current;
			if (g) go(g.start - Math.log((event as Gesture).scale) * 2.4);
		};
		box.addEventListener('wheel', wheel, { passive: false });
		box.addEventListener('gesturestart', gestureStart);
		box.addEventListener('gesturechange', gestureChange);
		return () => {
			box.removeEventListener('wheel', wheel);
			box.removeEventListener('gesturestart', gestureStart);
			box.removeEventListener('gesturechange', gestureChange);
		};
	}, [id, worthy]);

	return (
		<div ref={outer} className="ai-fold-answer" onPointerEnter={() => pointAt(id)}>
			<div ref={holder} className="ai-fold-body" data-fold={folded && level > 1 ? level : undefined} onClick={onClick}>
				{/* The whole answer, finished: as the server drew it, once it has (ServerAnswer.tsx). */}
				<AnswerBody id={id} text={text} drawn={drawn} live={live} whole={!folded || level === 1} originals={folded?.originals} />
			</div>
		</div>
	);
}

/**
 * In the row under an answer that folds (Items.tsx, `ai.answer.fold`): its level, said (关键句 ⌄); opened, a small panel
 * of the rest: the bar of the five levels (dragged, clicked, ← →), what each shows, how much of it is shown, AI 概括 when a
 * model wrote it, else AI 折得更准. Shut by Esc or a click elsewhere (Radix Popover). A change keeps the picker where it
 * is on the screen (the answer above it grows or shrinks).
 */
export function FoldPicker({ fold, onOpenChange, ...attrs }: { fold: AnswerFold; onOpenChange?(open: boolean): void; 'data-ui-id'?: string }) {
	const { id, level, folded, byModel, model, noModel, conversation, position } = fold;
	const trigger = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	if (!folded) return null;
	const written = byModel && level >= 3;
	const Icon = ICONS[level];
	const better = noModel === 'no-model' ? t('设好便宜的模型，就能让 AI 折这条回答') : t('让便宜的模型折这条回答（只问一次，存在对话里）');
	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				onOpenChange?.(next);
			}}
		>
			<PopoverTrigger asChild>
				<button
					{...attrs}
					ref={trigger}
					type="button"
					className={`ai-fold-pick${level > 1 ? ' is-folded' : ''}`}
					data-level={level}
					aria-label={t('这条回答的折叠层级：{level}', { level: levelName(level) })}
					title={written ? t('{level}（由 {model} 概括，不是 AI 的原话）', { level: levelName(level), model: folded.model ?? '' }) : t('{level}：{hint}（⌥1–⌥5）', { level: levelName(level), hint: levelHint(level) })}
				>
					<Icon aria-hidden />
					<span className="ai-fold-pick-name">{levelName(level)}</span>
					{written && <Sparkles aria-hidden className="ai-fold-pick-ai" />}
					<ChevronDown aria-hidden className="ai-fold-pick-chevron" />
				</button>
			</PopoverTrigger>
			<PopoverContent bare className="ai-fold-panel" side="top" align="start" sideOffset={6} collisionPadding={8} onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="ai-fold-line">
					<FoldBar id={id} level={level} position={position} anchor={trigger} />
					{level > 1 && <span className="ai-fold-count">{t('{shown} / {total} 字', { shown: folded.shown, total: folded.total })}</span>}
				</div>
				<p className="ai-fold-what">
					<span className="ai-fold-what-name">{levelName(level)}</span>
					{levelHint(level)}
				</p>
				{(written || model.asking || (level > 1 && !byModel && noModel !== 'off' && conversation)) && (
					<div className="ai-fold-line ai-fold-extra">
						{written && (
							<span className="ai-fold-tag" title={t('由 {model} 概括，不是 AI 的原话', { model: folded.model ?? '' })}>
								{t('AI 概括')}
							</span>
						)}
						{model.asking && <span className="ai-fold-wait">{t('正在折…')}</span>}
						{level > 1 && !byModel && !model.asking && noModel !== 'off' && conversation && (
							<button type="button" className="ai-unfold ai-fold-better" title={model.why === 'failed' ? t('上次没折成：{error}', { error: model.error ?? '' }) : better} onClick={() => {
									// Shut: the answer folds anew under it (or, no cheap model, where one is chosen opens: 设置).
									setOpen(false);
									onOpenChange?.(false);
									askModelFold(conversation, id);
								}}>
								<Sparkles aria-hidden />
								{model.why === 'failed' ? t('再让 AI 折') : t('AI 折得更准')}
							</button>
						)}
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}

const ICONS: Record<FoldLevel, IconType> = { 1: AlignJustify, 2: TextQuote, 3: AlignLeft, 4: List, 5: Minus };

/**
 * An answer's own bar of the five levels (reader.js's zoom bar, reader.css .zoombar, .zthumb): a segmented control, a
 * raised thumb under its level that follows a drag (the answer moving through the levels as it goes) or a gesture over
 * the answer; let go, at the nearer level. A click jumps; ← → step. Its own place on the screen kept through a change.
 */
function FoldBar({ id, level, position, anchor }: { id: string; level: FoldLevel; position: number | null; anchor: { current: Element | null } }) {
	const bar = useRef<HTMLDivElement>(null);
	const [dragged, setDragged] = useState<number | null>(null);
	const drag = useRef<{ x: number; moved: boolean } | null>(null);
	const pos = dragged ?? position ?? level;
	/** The position under a point of the bar: its five stops equal, each level at its stop's middle. */
	const posAt = (x: number) => {
		const box = bar.current!.getBoundingClientRect();
		const each = (box.width - 4) / 5;
		return clampLevel(1 + (x - box.left - 2 - each / 2) / each);
	};
	// Held where it is on the screen through the change: the picker in the row (the bar is over it, apart).
	const to = (n: FoldLevel) => moveAnswer(id, n, anchor.current ?? bar.current);
	const down = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		bar.current!.setPointerCapture(event.pointerId);
		drag.current = { x: event.clientX, moved: false };
	};
	const move = (event: ReactPointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d) return;
		if (!d.moved && Math.abs(event.clientX - d.x) > 3) d.moved = true;
		if (!d.moved) return;
		const p = posAt(event.clientX);
		setDragged(p);
		const near = Math.round(p) as FoldLevel;
		if (near !== level) to(near);
	};
	const up = (event: ReactPointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		drag.current = null;
		if (!d) return;
		setDragged(null);
		if (!d.moved) to(Math.round(posAt(event.clientX)) as FoldLevel);
	};
	return (
		<div
			ref={bar}
			className={`ai-fold-bar${dragged !== null || position !== null ? ' is-moving' : ''}`}
			role="slider"
			aria-label={t('这条回答的折叠层级')}
			aria-valuemin={1}
			aria-valuemax={5}
			aria-valuenow={level}
			aria-valuetext={levelName(level)}
			tabIndex={0}
			style={{ '--fold-pos': pos } as CSSProperties}
			onPointerDown={down}
			onPointerMove={move}
			onPointerUp={up}
			onPointerCancel={up}
			onKeyDown={(event) => {
				const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
				if (!by) return;
				event.preventDefault();
				to(clampLevel(level + by) as FoldLevel);
			}}
		>
			<span className="ai-fold-thumb" aria-hidden />
			{FOLD_LEVELS.map((n) => {
				const Icon = ICONS[n];
				return (
					<span key={n} className={`ai-fold-stop${n === Math.round(pos) ? ' is-on' : ''}`} data-level={n} title={`${levelName(n)}：${levelHint(n)}（⌥${n}）`}>
						<Icon aria-hidden />
					</span>
				);
			})}
		</div>
	);
}

/**
 * 新回答默认层级, in the panel's ⋯ menu: the level an answer is read at till the author moves it itself (its bar, ⌥1–⌥5,
 * a gesture), the five, the one set ticked.
 */
export function FoldMenu(attrs: { 'data-ui-id'?: string }) {
	const level = useFoldLevel();
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger {...attrs} className="ai-fold-menu" title={t('新回答默认层级：{level}', { level: levelName(level) })}>
				<ListCollapse aria-hidden />
				{t('新回答默认层级')}
				<span className={`ai-fold-menu-now${level > 1 ? ' is-folded' : ''}`}>{levelName(level)}</span>
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="ai-menu ai-fold-levels">
				{FOLD_LEVELS.map((n) => {
					const Icon = ICONS[n];
					return (
						<DropdownMenuItem key={n} className="ai-menu-item" data-level={n} onSelect={() => setFoldLevel(n)}>
							<Icon aria-hidden />
							<span className="ai-fold-choice">
								<span className="ai-fold-choice-name">{levelName(n)}</span>
								<span className="ai-fold-choice-hint">{levelHint(n)}</span>
							</span>
							{n === level && <Check aria-hidden className="ai-fold-current" />}
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}
