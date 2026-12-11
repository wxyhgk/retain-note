import { useEffect, useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';

/**
 * The welcome's little pixel companion: a small ochre creature typing at a tiny laptop, drawn here as
 * pixel maps (its own drawing, in MascotMaps) and animated by swapping two typing frames. Left alone a
 * minute it falls asleep (closed eyes, rising Zs); pressed, it stretches for a moment, as Claude Code's
 * start-card mascot does. Redrawn shapes only — no one's mascot assets are copied.
 */
type MascotState = 'typing' | 'sleep' | 'stretch';

// One pixel = one cell. X body, D dark, L laptop frame, C screen, p cheek.
const BODY_HEAD = [
	'....XX........XX....',
	'...XXXX......XXXX...',
	'...XXXXXXXXXXXXXX...',
	'..XXXXXXXXXXXXXXXX..',
	'..XXXXXXXXXXXXXXXX..',
	'..XXXDDXXXXXXDDXXX..',
	'..XXXDDXXXXXXDDXXX..',
	'..XXppXXXXXXppXXX...',
	'..XXXXXXXDDXXXXX....',
];
const SCREEN_TOP = '..XXLLLLLLLLLLLLXXX.';
const SCREEN_WITH_ARMS = '.XXXXCCCCCCCCCCXXXX.';
const SCREEN_WITHOUT_ARMS = '..XXXCCCCCCCCCCXXX..';
const SCREEN_ARMS_BESIDE = '.XXXLLLLLLLLLLLLXXX.';
const BASE = '.XXLLLLLLLLLLLLLLXX.';
const FEET = '.XXXLLLLLLLLLLLLXXX.';
// Typing: the arms alternate between the keys (up) and down by its sides, frame by frame.
const TYPING_A = [...BODY_HEAD, SCREEN_TOP, SCREEN_WITH_ARMS, SCREEN_WITH_ARMS, SCREEN_WITHOUT_ARMS, SCREEN_TOP, BASE, FEET];
const TYPING_B = [...BODY_HEAD, SCREEN_TOP, SCREEN_WITHOUT_ARMS, SCREEN_WITH_ARMS, SCREEN_WITH_ARMS, SCREEN_TOP, BASE, FEET];
// Asleep: eyes shut to lines, head drooped by the stylesheet.
const SLEEPING = [
	...BODY_HEAD.slice(0, 5),
	'..XXXXXXXXXXXXXXXX..',
	'..XXXDDXXXXXXDDXXX..',
	...BODY_HEAD.slice(7),
	SCREEN_TOP,
	SCREEN_WITHOUT_ARMS,
	SCREEN_WITHOUT_ARMS,
	SCREEN_WITHOUT_ARMS,
	SCREEN_TOP,
	BASE,
	FEET,
];
// Stretching: arms raised beside its head and its laptop, eyes wide.
const STRETCHING = [
	...BODY_HEAD.slice(0, 2),
	'.XX.XXXXXXXXXXXX.XX.',
	'.XX.XXXXXXXXXXXX.XX.',
	'.XXXXXXXXXXXXXXXXXX.',
	'..XXDDXXXXXXDDXXXX..',
	'..XXDDXXXXXXDDXXXX..',
	...BODY_HEAD.slice(7),
	SCREEN_ARMS_BESIDE,
	SCREEN_WITHOUT_ARMS,
	SCREEN_WITHOUT_ARMS,
	SCREEN_WITHOUT_ARMS,
	SCREEN_TOP,
	BASE,
	FEET,
];

const FRAMES: Record<MascotState, string[]> = { typing: TYPING_A, sleep: SLEEPING, stretch: STRETCHING };
const CLASS_OF: Record<string, string> = { X: 'px-body', D: 'px-dark', L: 'px-frame', C: 'px-screen', p: 'px-cheek' };

/** One frame as merged pixel runs (one rect per run, not per pixel). */
function Frame({ map }: { map: string[] }) {
	const rects: Array<{ x: number; y: number; w: number; cls: string }> = [];
	map.forEach((row, y) => {
		let run = '';
		let start = 0;
		const flush = (end: number) => {
			if (run && CLASS_OF[run]) rects.push({ x: start * 4, y: y * 4, w: (end - start) * 4, cls: CLASS_OF[run] });
			run = '';
		};
		[...row].forEach((ch, x) => {
			if (ch === run) return;
			flush(x);
			run = ch;
			start = x;
		});
		flush(row.length);
	});
	return (
		<g>
			{rects.map((r, i) => (
				<rect key={i} x={r.x} y={r.y} width={r.w} height={4} className={r.cls} />
			))}
		</g>
	);
}

const IDLE_MS = 60_000;

export function Mascot() {
	const [state, setState] = useState<MascotState>('typing');
	// Typing alternates its arms; under reduced motion it just sits (the stylesheet also stills it).
	const [frameB, setFrameB] = useState(false);
	const idleTimer = useRef(0);
	const stretchTimer = useRef(0);

	useEffect(() => {
		if (state !== 'typing') return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const timer = window.setInterval(() => setFrameB((v) => !v), 260);
		return () => window.clearInterval(timer);
	}, [state]);

	useEffect(() => {
		const wake = () => {
			window.clearTimeout(idleTimer.current);
			setState((now) => (now === 'sleep' ? 'typing' : now));
			idleTimer.current = window.setTimeout(() => setState('sleep'), IDLE_MS);
		};
		wake();
		window.addEventListener('pointerdown', wake, { capture: true });
		window.addEventListener('keydown', wake, { capture: true });
		return () => {
			window.clearTimeout(idleTimer.current);
			window.removeEventListener('pointerdown', wake, { capture: true });
			window.removeEventListener('keydown', wake, { capture: true });
		};
	}, []);

	const stretch = () => {
		setState('stretch');
		window.clearTimeout(stretchTimer.current);
		window.clearTimeout(idleTimer.current);
		stretchTimer.current = window.setTimeout(() => {
			setState('typing');
			idleTimer.current = window.setTimeout(() => setState('sleep'), IDLE_MS);
		}, 1200);
	};

	const map = state === 'typing' && frameB ? TYPING_B : FRAMES[state];
	return (
		<button type="button" className="ai-mascot" data-state={state} onClick={stretch} aria-label={t('摸摸它')} title={t('摸摸它')}>
			<svg viewBox="0 0 80 64" aria-hidden="true">
				<Frame map={map} />
				{/* The screen's cursor, blinking in turn. */}
				<rect x={28} y={44} width={8} height={3} className="px-dark ai-mascot-blink-a" />
				<rect x={44} y={44} width={8} height={3} className="px-dark ai-mascot-blink-b" />
				{state === 'sleep' && (
					<g className="ai-mascot-zzz">
						<text x={60} y={22} fontSize={9}>Z</text>
						<text x={68} y={13} fontSize={11}>Z</text>
						<text x={74} y={3} fontSize={13}>Z</text>
					</g>
				)}
			</svg>
		</button>
	);
}
