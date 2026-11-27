import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';
import { reducedMotion } from '../glide.ts';
import { ANNOTATION, annotationType, bringsAnnotations, hasAnnotations } from './annotation-mark.ts';
import { annotationBox, drawLook, lineBoxes, lookOf, seedOf, type Rect } from './looks.ts';
import { animate } from 'motion';
import '../../ui/motion-tokens';

/**
 * 手绘标注 drawn: an SVG over each marked stretch of text, in a layer of its own in the box that scrolls the editor
 * (it scrolls with the text: nothing is moved as the page is). After ArcMD's paintAnnotations and revealProgress
 * (internal/editor/annotate.go; MIT, Copyright (c) 2026 ArcMD contributors): a new mark draws itself in (550 ms, a
 * cubic ease-out); as an article opens, the marks in view one after another, 120 ms apart, all of them within 1.5 s;
 * a mark over pieces drawn apart (its words in bold and not) is one mark. None of it with reduced motion.
 *
 * Kept cheap in a long article: nothing is done for one without marks; the marks near the screen are known from an
 * IntersectionObserver (no reading of the page to find them); where they are is read in one pass at a frame, then
 * written in another, and an SVG is made again only when its mark moved or changed.
 */

/** How long a mark takes to draw itself; the delay between one and the next as an article opens, and at most. */
export const DRAW_IN = 550;

/** How a mark is drawn in: a cubic ease-out, as a pen slows at the end of a stroke. */
const DRAW_EASE = [0.33, 1, 0.68, 1] as const;

/**
 * A mark drawn in after `delay` ms (one after another as the article opens), with motion: its strokes drawn along
 * their length, its fills swept across from the left; then left as any other mark (nothing of it to start again).
 */
function drawIn(svg: SVGSVGElement, delay: number): void {
	const timing = { duration: DRAW_IN / 1000, delay: delay / 1000, ease: DRAW_EASE };
	for (const stroke of svg.querySelectorAll<SVGElement>('.is-stroke')) {
		Object.assign(stroke.style, { strokeDasharray: '1', strokeDashoffset: '1' });
		void animate(stroke, { strokeDashoffset: [1, 0] }, timing).finished.then(() => Object.assign(stroke.style, { strokeDasharray: '', strokeDashoffset: '' }));
	}
	for (const swept of svg.querySelectorAll<SVGElement>('.is-swept')) {
		swept.style.clipPath = 'inset(-4px 100% -4px -4px)';
		void animate(swept, { clipPath: ['inset(-4px 100% -4px -4px)', 'inset(-4px 0% -4px -4px)'] }, timing).finished.then(() => {
			swept.style.clipPath = '';
		});
	}
}
export const STAGGER = 120;
export const STAGGER_MAX = 1500;

const SVG = 'http://www.w3.org/2000/svg';
const born = new PluginKey<{ born: object; seq: number; fresh: { from: number; to: number } | null }>('retainnote-annotation-layer');

/** One mark drawn: the spans it is in, where it was drawn, its SVG. */
type Drawn = { spans: HTMLElement[]; sign: string; svg: SVGSVGElement };

/** The box that scrolls `element` (the editor's), or the page. */
function scrollerOf(element: HTMLElement): HTMLElement {
	for (let at = element.parentElement; at; at = at.parentElement) {
		const { overflowY } = getComputedStyle(at);
		if (overflowY === 'auto' || overflowY === 'scroll') return at;
	}
	return document.scrollingElement as HTMLElement;
}

const rectOf = (rect: DOMRect): Rect => ({ x: rect.left, y: rect.top, w: rect.width, h: rect.height });

class AnnotationLayer {
	readonly #view: EditorView;
	#layer: HTMLElement | null = null;
	#scroller: HTMLElement | null = null;
	#observer: IntersectionObserver | null = null;
	#resize: ResizeObserver | null = null;
	/** The spans of marks in the article, and those near the screen. */
	#spans = new Set<HTMLElement>();
	#near = new Set<HTMLElement>();
	/** The marks drawn, by their first span. */
	#drawn = new Map<HTMLElement, Drawn>();
	#frame = 0;
	#scan = 0;
	/** Whether the article has marks: none, nothing to do. */
	#any = false;
	/** When the article was opened (its marks in view drawn in one after another till STAGGER_MAX), and their order. */
	#openedAt = 0;
	#order = new Map<HTMLElement, number>();
	/** The stretch just marked, drawn in when it is drawn. */
	#fresh: { from: number; to: number } | null = null;

	constructor(view: EditorView) {
		this.#view = view;
		this.opened();
	}

	#setUp(): boolean {
		if (this.#layer?.isConnected) return true;
		if (!this.#view.dom.isConnected) return false;
		this.#scroller = scrollerOf(this.#view.dom);
		if (getComputedStyle(this.#scroller).position === 'static') this.#scroller.style.position = 'relative';
		this.#layer = document.createElement('div');
		this.#layer.className = 'annotation-layer';
		this.#layer.setAttribute('aria-hidden', 'true');
		this.#scroller.append(this.#layer);
		this.#observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const span = entry.target as HTMLElement;
					if (entry.isIntersecting) this.#near.add(span);
					else this.#near.delete(span);
				}
				this.#soon();
			},
			{ root: this.#scroller, rootMargin: '600px 0px' },
		);
		// The editor's size changed (the window, a formula drawn as it came near, a picture loaded): all moved.
		this.#resize = new ResizeObserver(() => this.#soon());
		this.#resize.observe(this.#view.dom);
		return true;
	}

	/** A new article in the editor: its marks looked for, those in view drawn in one after another. */
	opened(): void {
		const type = annotationType(this.#view.state);
		this.#any = Boolean(type && hasAnnotations(this.#view.state.doc, type));
		this.#openedAt = reducedMotion() ? 0 : performance.now();
		this.#order.clear();
		this.#fresh = null;
		this.#rescan();
	}

	/** The text changed: marks looked for again (once a frame) if there may be some. */
	changed(fresh: { from: number; to: number } | null, brought: boolean): void {
		if (brought) this.#any = true;
		if (fresh && !reducedMotion()) this.#fresh = fresh;
		if (this.#any) this.#rescan();
	}

	#rescan(): void {
		this.#scan ||= requestAnimationFrame(() => {
			this.#scan = 0;
			if (!this.#any && !this.#spans.size) return;
			if (!this.#setUp()) return;
			const now = new Set(this.#view.dom.querySelectorAll<HTMLElement>('span[data-mark]'));
			for (const span of this.#spans) {
				if (now.has(span)) continue;
				this.#observer!.unobserve(span);
				this.#near.delete(span);
			}
			for (const span of now) if (!this.#spans.has(span)) this.#observer!.observe(span);
			this.#spans = now;
			this.#soon();
		});
	}

	#soon(): void {
		this.#frame ||= requestAnimationFrame(() => {
			this.#frame = 0;
			this.#draw();
		});
	}

	/** The spans near the screen, in the order of the article, as marks: spans next to each other with the same look one. */
	#marks(): HTMLElement[][] {
		const spans = [...this.#near].filter((span) => span.isConnected).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
		const marks: HTMLElement[][] = [];
		let end = -1;
		for (const span of spans) {
			let from: number;
			let to: number;
			try {
				from = this.#view.posAtDOM(span, 0);
				to = this.#view.posAtDOM(span, span.childNodes.length);
			} catch {
				continue;
			}
			const last = marks.at(-1)?.at(-1);
			if (last && from === end && last.dataset.mark === span.dataset.mark && last.dataset.markColor === span.dataset.markColor) marks.at(-1)!.push(span);
			else marks.push([span]);
			end = to;
		}
		return marks;
	}

	#draw(): void {
		const layer = this.#layer;
		if (!layer) return;
		// Read: where every mark near the screen is (one layout for all of them).
		const origin = layer.getBoundingClientRect();
		const marks = this.#marks().map((spans) => {
			const first = spans[0]!;
			const lines = lineBoxes(spans.flatMap((span) => [...span.getClientRects()].map(rectOf))).map((line) => ({ ...line, x: line.x - origin.left, y: line.y - origin.top }));
			const size = parseFloat(getComputedStyle(first).fontSize) || 16;
			let range: { from: number; to: number } | null = null;
			try {
				range = { from: this.#view.posAtDOM(first, 0), to: this.#view.posAtDOM(spans.at(-1)!, spans.at(-1)!.childNodes.length) };
			} catch {
				range = null;
			}
			return { spans, first, lines, size, range, text: spans.map((span) => span.textContent).join('') };
		});
		// Write: each mark's SVG, made again only when it moved or changed.
		const kept = new Set<HTMLElement>();
		const now = performance.now();
		const opening = this.#openedAt && now - this.#openedAt < STAGGER_MAX + DRAW_IN;
		for (const mark of marks) {
			const look = lookOf(mark.first.dataset.mark ?? '');
			if (!look || !mark.lines.length) continue;
			const tone = mark.first.dataset.markColor ?? 'gray';
			const sign = `${look.name}|${tone}|${mark.size}|${mark.text}|${mark.lines.map((line) => `${line.x.toFixed(1)},${line.y.toFixed(1)},${line.w.toFixed(1)},${line.h.toFixed(1)}`).join(';')}`;
			kept.add(mark.first);
			const drawn = this.#drawn.get(mark.first);
			if (drawn && drawn.sign === sign) continue;
			// Drawn in: the stretch just marked; or, as the article opens, those in view one after another.
			let delay: number | null = null;
			const fresh = this.#fresh;
			if (fresh && mark.range && mark.range.from < fresh.to && mark.range.to > fresh.from) {
				delay = 0;
				this.#fresh = null;
			} else if (opening && !drawn) {
				if (!this.#order.has(mark.first)) this.#order.set(mark.first, this.#order.size);
				const wait = Math.min(STAGGER_MAX, this.#order.get(mark.first)! * STAGGER) - (now - this.#openedAt);
				if (wait > -DRAW_IN) delay = Math.max(0, wait);
			}
			const svg = this.#svg(look.name, tone, mark.lines, mark.size, seedOf(`${look.name}${mark.text}`), delay);
			if (drawn) drawn.svg.replaceWith(svg);
			else layer.append(svg);
			this.#drawn.set(mark.first, { spans: mark.spans, sign, svg });
		}
		for (const [first, drawn] of this.#drawn) {
			if (kept.has(first)) continue;
			drawn.svg.remove();
			this.#drawn.delete(first);
		}
		this.lit();
	}

	/**
	 * 专注模式 (focus-mode.ts): the marks of the caret's block as bright as it, the others faded with theirs. No reading
	 * of the page: which block each mark's words are in.
	 */
	lit(): void {
		if (!this.#drawn.size) return;
		const focusing = Boolean(this.#view.dom.closest('.is-focus-mode'));
		const { $from } = this.#view.state.selection;
		const block = focusing && $from.depth ? this.#view.nodeDOM($from.before(1)) : null;
		for (const [first, drawn] of this.#drawn) drawn.svg.classList.toggle('is-lit', Boolean(block?.contains(first)));
	}

	/** One mark's SVG: a group per line, each its look's strokes in its box; `delay` drawing it in after that long. */
	#svg(name: string, tone: string, lines: Rect[], size: number, seed: number, delay: number | null): SVGSVGElement {
		const look = lookOf(name)!;
		const boxes = lines.map((line) => annotationBox(look, line, size));
		const left = Math.floor(Math.min(...boxes.map((box) => box.x)) - 4);
		const top = Math.floor(Math.min(...boxes.map((box) => box.y)) - 4);
		const right = Math.ceil(Math.max(...boxes.map((box) => box.x + box.w)) + 4);
		const bottom = Math.ceil(Math.max(...boxes.map((box) => box.y + box.h)) + 4);
		const svg = document.createElementNS(SVG, 'svg');
		svg.setAttribute('class', `annotation-mark is-${name}${look.under ? ' is-under' : ''}`);
		svg.dataset.mark = name;
		svg.dataset.tone = tone;
		svg.setAttribute('width', String(right - left));
		svg.setAttribute('height', String(bottom - top));
		svg.style.transform = `translate(${left}px, ${top}px)`;

		boxes.forEach((box, index) => {
			const group = document.createElementNS(SVG, 'g');
			group.setAttribute('transform', `translate(${(box.x - left).toFixed(1)} ${(box.y - top).toFixed(1)})`);
			for (const part of drawLook(look, box, size, seed + index * 40503)) {
				let shape: SVGElement;
				if (part.kind === 'bar') {
					shape = document.createElementNS(SVG, 'rect');
					for (const [key, value] of Object.entries({ x: part.x, y: part.y, width: part.w, height: part.h, rx: 1 })) shape.setAttribute(key, String(value));
					shape.setAttribute('class', 'is-swept');
				} else if (part.kind === 'dots') {
					shape = document.createElementNS(SVG, 'g');
					shape.setAttribute('class', 'is-swept');
					for (const cx of part.cx) {
						const dot = document.createElementNS(SVG, 'circle');
						dot.setAttribute('cx', String(cx));
						dot.setAttribute('cy', String(part.cy));
						dot.setAttribute('r', String(part.r));
						shape.append(dot);
					}
				} else {
					shape = document.createElementNS(SVG, 'path');
					shape.setAttribute('d', part.d);
					if (part.kind === 'stroke') {
						shape.setAttribute('class', 'is-stroke');
						shape.setAttribute('stroke-width', String(part.width));
						shape.setAttribute('pathLength', '1');
					} else {
						shape.setAttribute('class', 'is-swept is-fill');
					}
					if (part.alpha < 1) shape.setAttribute('opacity', String(part.alpha));
				}
				group.append(shape);
			}
			svg.append(group);
		});
		if (delay !== null) drawIn(svg, delay);
		return svg;
	}

	destroy(): void {
		cancelAnimationFrame(this.#frame);
		cancelAnimationFrame(this.#scan);
		this.#observer?.disconnect();
		this.#resize?.disconnect();
		this.#layer?.remove();
		this.#drawn.clear();
	}
}

/**
 * The layer each editor draws its marks in, as a plugin of the editor. Its state: an object made anew with each state
 * made anew (another article shown), and a count of the changes that brought marks in (a stretch marked, marks pasted
 * in) with the last stretch marked: counted, not cleared at the next change, as a change and those plugins append to it
 * come to the view as one.
 */
type Noted = { born: object; seq: number; fresh: { from: number; to: number } | null };

export const annotationLayer = $prose(
	() =>
		new Plugin<Noted>({
			key: born,
			state: {
				init: () => ({ born: {}, seq: 0, fresh: null }),
				apply(tr, value, _old, state) {
					const fresh = (tr.getMeta(ANNOTATION) as { from: number; to: number } | null | undefined) ?? null;
					const type = annotationType(state);
					if (!fresh && !(type && tr.docChanged && bringsAnnotations(tr, type))) return value;
					return { born: value.born, seq: value.seq + 1, fresh };
				},
			},
			view(view) {
				const layer = new AnnotationLayer(view);
				return {
					update(next, before) {
						const now = born.getState(next.state);
						const was = born.getState(before);
						if (!now) return;
						if (now.born !== was?.born) layer.opened();
						else if (now.seq !== was?.seq) layer.changed(now.fresh, true);
						else if (next.state.doc !== before.doc) layer.changed(null, false);
						// Focus mode turned on or off, the caret moved: which marks are bright (a few near the screen).
						layer.lit();
					},
					destroy: () => layer.destroy(),
				};
			},
		}),
);
