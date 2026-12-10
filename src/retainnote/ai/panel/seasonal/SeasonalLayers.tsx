import { useEffect, useRef, useState, type RefObject } from 'react';

import { t } from '@blog/i18n/index.mjs';

import {
	DARK_FROST, DARK_SNOW, LIGHT_FROST, LIGHT_SNOW,
	createSnowEngine, drawFrost, frostGrowForLength, setupCanvas,
	type SeasonalThemeId, type SnowEngine,
} from './seasonal-engines';
import { drawFrostDecorations, drawSnowDecorations } from './seasonal-themes';

/**
 * The seasonal layers on the composer's two-layer card (Composer.tsx, docs/plans/ai-input-seasonal.md):
 * `SnowLayer` hangs on the outer card, its canvas sticking 101px above it (the conversation's dark
 * ground there) with the snow ridge on the card's top edge; `FrostLayer` is the inner box's
 * underlay, behind its words. Both are decorative (`aria-hidden`, pointer-transparent): the only
 * interactive bit is the snow's "hide" button, which writes the same seasonal switch in 设置 › 外观.
 * Drawn only while `enabled` (the switch on and inside the winter window); off screen, hidden or
 * reduced-motion, they stop or draw one still frame, never a permanent animation loop.
 */

const isDark = (): boolean => document.documentElement.dataset.theme === 'dark';
const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Redraws when the document's theme flips (the palettes differ light/dark). */
function useThemeTick(): number {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const observer = new MutationObserver(() => setTick((value) => value + 1));
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => observer.disconnect();
	}, []);
	return tick;
}

/**
 * The snow over the outer card: the ridge along its top edge, flakes falling in the 101px above it.
 * `fraction` is how full the conversation's context is (0 when unknown); `textLength` is the draft's
 * length (typing puffs a little snow up, clearing it drops the ridge a little, a context dropped by
 * a fifteenth or more — a compaction — collapses it and puffs hard).
 */
export function SnowLayer({ targetRef, enabled, theme, fraction, textLength, onHide }: {
	targetRef: RefObject<HTMLElement | null>;
	enabled: boolean;
	/** The costume to wear this frame (原版雪/冬至/圣诞); its extras are drawn over the ridge. */
	theme: SeasonalThemeId;
	fraction: number;
	textLength: number;
	onHide(): void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const engineRef = useRef<SnowEngine | null>(null);
	if (!engineRef.current) engineRef.current = createSnowEngine();
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
	const sizeRef = useRef({ w: 0, h: 0 });
	const [showHide, setShowHide] = useState(false);
	const [intersecting, setIntersecting] = useState(true);
	const themeTick = useThemeTick();
	const still = reducedMotion();
	/** The costume as the loop last saw it (drawFrame runs outside React's render). */
	const costume = useRef(theme);
	costume.current = theme;

	const resize = (): void => {
		const card = targetRef.current;
		const canvas = canvasRef.current;
		if (!card || !canvas) return;
		const w = card.clientWidth;
		// The canvas spans the card's own width (the ridge tapers 16px at both ends inside it);
		// sticking 16px out each side, as the reference does, would widen the pane's scroll width.
		const canvasW = w;
		const canvasH = 124;
		canvas.style.left = '0px';
		canvas.style.top = '-101px';
		ctxRef.current = setupCanvas(canvas, canvasW, canvasH);
		sizeRef.current = { w: canvasW, h: canvasH };
		engineRef.current?.resize(canvasW, canvasH, { x: 0, y: 96, w });
		engineRef.current?.setContextFraction(fraction, { snap: true });
	};

	const drawFrame = (ts: number, dt: number): void => {
		const ctx = ctxRef.current;
		const dark = isDark();
		if (ctx) engineRef.current?.stepAndDraw(ctx, ts / 1000, dt, dark ? DARK_SNOW : LIGHT_SNOW,
			(c, geom) => drawSnowDecorations(c, geom, costume.current, !dark));
	};

	// Size from the card, and notice when it leaves the screen.
	useEffect(() => {
		const card = targetRef.current;
		if (!card || !enabled) return;
		resize();
		drawFrame(0, 0);
		const observer = new ResizeObserver(() => { resize(); drawFrame(0, 0); });
		observer.observe(card);
		const seen = new IntersectionObserver((entries) => {
			setIntersecting(entries[entries.length - 1]?.isIntersecting ?? false);
		}, { rootMargin: '120px' });
		seen.observe(card);
		return () => { observer.disconnect(); seen.disconnect(); };
		// resize reads the newest fraction through its closure only at mount; fraction changes snap via the effect below.
	}, [targetRef, enabled]);

	// The context fills: ease the ridge toward it; a sharp drop (a compaction) collapses it with a puff.
	// A costume change redraws the still snow in the new one.
	useEffect(() => {
		if (!enabled) return;
		engineRef.current?.setContextFraction(fraction, {});
		if (still) drawFrame(0, 0);
	}, [enabled, fraction, still, theme]);

	// Typing: a little snow puffed up (throttled); clearing the input, a bigger one.
	const prevLength = useRef(textLength);
	const lastPuffAt = useRef(0);
	useEffect(() => {
		const prev = prevLength.current;
		prevLength.current = textLength;
		if (!enabled || still) return;
		const engine = engineRef.current;
		if (!engine) return;
		if (textLength === 0 && prev >= 2) {
			engine.puff(22, 0.04);
		} else if (textLength > 0 && textLength !== prev) {
			const now = performance.now();
			if (now - lastPuffAt.current > 90) { engine.puff(5, 0.74); lastPuffAt.current = now; }
		}
	}, [enabled, textLength, still]);

	// The loop: continuous while puffs fly, an idle 70ms poll otherwise; paused off screen or hidden.
	useEffect(() => {
		const engine = engineRef.current;
		if (!enabled || !engine || still || !intersecting) return;
		let raf = 0;
		let idle: ReturnType<typeof setTimeout> | null = null;
		let last = 0;
		let stopped = false;
		const frame = (ts: number): void => {
			if (stopped) return;
			raf = 0;
			const dt = last > 0 ? Math.min(0.1, (ts - last) / 1000) : 0.016;
			last = ts;
			drawFrame(ts, dt);
			if (engine.hasActivePuffs()) {
				raf = requestAnimationFrame(frame);
			} else if (!idle) {
				idle = setTimeout(() => {
					idle = null;
					if (!stopped && !document.hidden) raf = requestAnimationFrame(frame);
				}, 70);
			}
		};
		const start = (): void => { last = 0; if (!raf && !idle) raf = requestAnimationFrame(frame); };
		const onVisibility = (): void => { if (document.hidden) { stopped = true; } else { stopped = false; start(); } };
		document.addEventListener('visibilitychange', onVisibility);
		start();
		return () => {
			stopped = true;
			document.removeEventListener('visibilitychange', onVisibility);
			if (raf) cancelAnimationFrame(raf);
			if (idle) clearTimeout(idle);
		};
	}, [enabled, still, intersecting]);

	// The hide button shows while the pointer rests over the snow field above the card.
	useEffect(() => {
		if (!enabled) { setShowHide(false); return; }
		const onMove = (event: PointerEvent): void => {
			const card = targetRef.current;
			if (!card || event.buttons !== 0) { setShowHide(false); return; }
			const r = card.getBoundingClientRect();
			const inZone = event.clientX >= r.left - 16 && event.clientX <= r.right + 16 &&
				event.clientY >= r.top - 101 && event.clientY <= r.top + 8;
			setShowHide(inZone && !document.hidden);
		};
		const hide = (): void => setShowHide(false);
		window.addEventListener('pointermove', onMove, { passive: true });
		window.addEventListener('blur', hide);
		document.documentElement.addEventListener('pointerleave', hide);
		return () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('blur', hide);
			document.documentElement.removeEventListener('pointerleave', hide);
		};
	}, [targetRef, enabled]);

	// A theme flip redraws the still snow in the new palette.
	useEffect(() => { if (enabled && still) drawFrame(0, 0); }, [enabled, still, themeTick]);

	if (!enabled) return null;
	return (
		<div className="ai-seasonal-snow" data-testid="ai-seasonal-snow" data-seasonal-theme={theme} aria-hidden={false}>
			<canvas ref={canvasRef} className="ai-seasonal-snow-canvas" aria-hidden="true" />
			<div
				className="ai-seasonal-ridge-hit"
				title={t('隐藏季节动效')}
				onContextMenu={(event) => { event.preventDefault(); onHide(); }}
			/>
			<button
				type="button"
				className={showHide ? 'ai-seasonal-hide is-show' : 'ai-seasonal-hide'}
				aria-label={t('隐藏季节动效')}
				onClick={onHide}
			>
				<span>{t('藏起雪景')}</span>
				<svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
					<path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
				</svg>
			</button>
		</div>
	);
}

/**
 * The frost in the inner box's corners: full on an empty input, gone by 24 characters,
 * easing back as the words are cleared. Drawn behind the editor and footer (the canvas is
 * the inner box's first child, under its rounded corners).
 */
export function FrostLayer({ targetRef, enabled, theme, textLength }: {
	targetRef: RefObject<HTMLElement | null>;
	enabled: boolean;
	/** The costume whose extras grow on the frost's corners (冬至梅枝/圣诞冬青). */
	theme: SeasonalThemeId;
	textLength: number;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
	const sizeRef = useRef({ w: 0, h: 0 });
	const growRef = useRef(frostGrowForLength(textLength));
	const targetRef2 = useRef(growRef.current);
	const themeTick = useThemeTick();
	const still = reducedMotion();

	const drawNow = (): void => {
		const ctx = ctxRef.current;
		const box = targetRef.current;
		if (!ctx || !box) return;
		const cs = getComputedStyle(box);
		const rTR = parseFloat(cs.borderTopRightRadius) || 22;
		const rBL = parseFloat(cs.borderBottomLeftRadius) || 22;
		const dark = isDark();
		drawFrost(ctx, sizeRef.current.w, sizeRef.current.h, growRef.current, rTR, rBL, dark ? DARK_FROST : LIGHT_FROST);
		drawFrostDecorations(ctx, sizeRef.current.w, sizeRef.current.h, growRef.current, theme, !dark);
	};

	const resize = (): void => {
		const box = targetRef.current;
		const canvas = canvasRef.current;
		if (!box || !canvas) return;
		sizeRef.current = { w: box.clientWidth, h: box.clientHeight };
		ctxRef.current = setupCanvas(canvas, sizeRef.current.w, sizeRef.current.h);
		drawNow();
	};

	useEffect(() => {
		const box = targetRef.current;
		if (!box || !enabled) return;
		resize();
		let timer: ReturnType<typeof setTimeout> | null = null;
		const observer = new ResizeObserver(() => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(resize, 30);
		});
		observer.observe(box);
		return () => { observer.disconnect(); if (timer) clearTimeout(timer); };
	}, [targetRef, enabled]);

	// The words change: ease the frost toward its new amount (grow slowly, melt fast).
	useEffect(() => {
		targetRef2.current = frostGrowForLength(textLength);
		if (!enabled) return;
		if (still) {
			growRef.current = targetRef2.current;
			drawNow();
			return;
		}
		let raf = 0;
		let last = 0;
		const step = (ts: number): void => {
			raf = 0;
			const dt = last > 0 ? Math.min(0.05, (ts - last) / 1000) : 0.016;
			last = ts;
			const diff = targetRef2.current - growRef.current;
			if (Math.abs(diff) > 0.003) {
				growRef.current += diff * Math.min(1, dt * (diff > 0 ? 1.1 : 3.4));
				drawNow();
				raf = requestAnimationFrame(step);
			} else if (growRef.current !== targetRef2.current) {
				growRef.current = targetRef2.current;
				drawNow();
			}
		};
		raf = requestAnimationFrame(step);
		return () => { if (raf) cancelAnimationFrame(raf); };
	}, [enabled, textLength, still]);

	useEffect(() => { if (enabled) drawNow(); }, [enabled, themeTick, theme]);

	if (!enabled) return null;
	return <canvas ref={canvasRef} className="ai-seasonal-frost-canvas" data-testid="ai-seasonal-frost" data-seasonal-theme={theme} aria-hidden="true" />;
}

